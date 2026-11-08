import { HIANIME_BASE, AGENT } from "../config.mjs";
import { extractMegaPlayDetails } from "./megaplay.mjs";
import { pickEnglishTrack, fetchSubtitleText } from "./subs.mjs";
import { scoreHit, queryCandidates } from "./titles.mjs";

const ZOKO_XOR_KEY = Buffer.from("otaku-embed-v1", "utf8");

async function fetchText(url, opts = {}) {
  const res = await fetch(url, {
    headers: {
      "User-Agent": AGENT,
      Accept: "text/html,application/json,*/*",
      ...(opts.referer ? { Referer: opts.referer } : {}),
    },
    signal: AbortSignal.timeout(opts.timeoutMs || 25_000),
  });
  if (!res.ok) throw new Error(`HTTP ${res.status} ${url}`);
  const text = await res.text();
  if (/Just a moment/i.test(text) && /cloudflare/i.test(text)) {
    throw new Error(`Cloudflare challenge: ${url}`);
  }
  return text;
}

export async function hianimeSearch(keyword) {
  const url = `${HIANIME_BASE}/search?keyword=${encodeURIComponent(keyword)}`;
  const html = await fetchText(url);
  const cut = html.split(/id="main-sidebar"/i)[0] || html;
  const flat = cut.replace(/\n/g, " ");
  const parts = flat.split(/<div class="film-detail">/i).slice(1);
  const hits = [];
  for (const part of parts) {
    const m = part.match(
      /<h3 class="film-name">\s*<a href="[^"]*\/([^"/]+)"[^>]*title="([^"]*)"/i,
    );
    if (!m) continue;
    hits.push({
      id: m[1],
      title: m[2]
        .replace(/&#039;/g, "'")
        .replace(/&quot;/g, '"')
        .replace(/&amp;/g, "&"),
    });
  }
  return hits;
}

export async function matchHianime(media, { minScore = 0.72 } = {}) {
  const queries = queryCandidates(media);
  const bestById = new Map();

  for (const q of queries) {
    const hits = await hianimeSearch(q);
    hits.forEach((hit, i) => {
      const scored = scoreHit(media, hit, q);
      const prev = bestById.get(hit.id);
      const row = {
        ...hit,
        score: scored.score,
        against: scored.against,
        exact: scored.exact,
        query: q,
        index: i + 1,
      };
      if (!prev || row.score > prev.score) bestById.set(hit.id, row);
    });
  }

  const ranked = [...bestById.values()].sort((a, b) => b.score - a.score);
  const top = ranked[0] || null;
  const second = ranked[1] || null;
  if (!top) return { ok: false, reason: "no hianime hits", candidates: [] };
  if (top.score < minScore) {
    return {
      ok: false,
      reason: `best score ${top.score.toFixed(3)} < ${minScore}`,
      candidates: ranked.slice(0, 5),
      pick: top,
    };
  }
  // Only treat as ambiguous when two non-movie/movie-aligned hits are close
  if (
    second &&
    top.score - second.score < 0.05 &&
    second.score >= minScore - 0.05 &&
    Math.abs(top.score - second.score) < 0.05
  ) {
    return {
      ok: false,
      reason: `ambiguous: ${top.title} (${top.score.toFixed(3)}) vs ${second.title} (${second.score.toFixed(3)})`,
      candidates: ranked.slice(0, 5),
      pick: top,
    };
  }
  return { ok: true, pick: top, candidates: ranked.slice(0, 5) };
}

export async function listEpisodes(sourceId) {
  const numeric = sourceId.includes("-")
    ? sourceId.slice(sourceId.lastIndexOf("-") + 1)
    : sourceId;
  const page = await fetchText(`${HIANIME_BASE}/api/theme/episode/list/${numeric}`);
  const unescaped = page.replace(/\\/g, "");
  const parts = unescaped.split("ep-item");
  const out = [];
  const seen = new Set();
  for (const part of parts) {
    const num = part.match(/data-number="([^"]*)"/)?.[1];
    const id = part.match(/data-id="(\d+)"/)?.[1];
    if (!num || !id || seen.has(num)) continue;
    seen.add(num);
    out.push({ id, number: num });
  }
  return out;
}

export async function listServers(episodeInternalId) {
  const raw = (
    await fetchText(
      `${HIANIME_BASE}/api/theme/episode/servers?episodeId=${episodeInternalId}`,
    )
  ).replace(/\\"/g, '"');
  const servers = [];
  for (const part of raw.split("server-item")) {
    const type = part.match(/data-type="([^"]*)"/)?.[1];
    const name = part.match(/data-server-name="([^"]*)"/)?.[1];
    const hash = part.match(/data-hash="([^"]*)"/)?.[1];
    if (!type || !name || !hash) continue;
    let embedUrl;
    try {
      embedUrl = Buffer.from(hash, "base64").toString("utf8");
    } catch {
      continue;
    }
    if (!/^https?:\/\//i.test(embedUrl)) continue;
    servers.push({ type, name, embedUrl });
  }
  return servers;
}

function deobfuscateZoko(b64) {
  const data = Buffer.from(b64, "base64");
  const out = Buffer.alloc(data.length);
  for (let i = 0; i < data.length; i++) {
    out[i] = data[i] ^ ZOKO_XOR_KEY[i % ZOKO_XOR_KEY.length];
  }
  return out.toString("utf8");
}

async function resolveZoko(embedUrl) {
  const referer = `${new URL(embedUrl).origin}/`;
  const html = await fetchText(embedUrl, { referer });
  const blob = html.match(/window\.__P="([^"]*)"/)?.[1];
  if (!blob) throw new Error("ZokoAnime missing window.__P");
  let parsed;
  try {
    parsed = JSON.parse(deobfuscateZoko(blob));
  } catch {
    const m = deobfuscateZoko(blob).match(/\{[\s\S]*\}/);
    if (!m) throw new Error("ZokoAnime bad JSON");
    parsed = JSON.parse(m[0]);
  }
  const src = typeof parsed.src === "string" ? parsed.src.trim() : "";
  if (!src) throw new Error("ZokoAnime empty src");
  return {
    url: src,
    referer,
    server: "ZokoAnime",
    tracks: Array.isArray(parsed.subtitles) ? parsed.subtitles : [],
  };
}

async function resolveMegaPlay(embedUrl) {
  const details = await extractMegaPlayDetails(embedUrl, {
    userAgent: AGENT,
    referer: `${new URL(embedUrl).origin}/`,
  });
  const src = details.sources[0]?.url;
  if (!src) throw new Error("MegaPlay empty sources");
  return {
    url: src,
    referer: `${details.origin}/`,
    server: "HD-1/MegaPlay",
    tracks: Array.isArray(details.tracks) ? details.tracks : [],
  };
}

async function resolveServer(server) {
  const host = new URL(server.embedUrl).hostname;
  if (/megaplay/i.test(host) || /hd-?1/i.test(server.name)) {
    return resolveMegaPlay(server.embedUrl);
  }
  if (/zoko/i.test(host) || /zoko/i.test(server.name)) {
    return resolveZoko(server.embedUrl);
  }
  try {
    return await resolveMegaPlay(server.embedUrl);
  } catch {
    return resolveZoko(server.embedUrl);
  }
}

async function probe(url, referer) {
  try {
    const res = await fetch(url, {
      headers: { "User-Agent": AGENT, Referer: referer, Range: "bytes=0-64" },
      signal: AbortSignal.timeout(12_000),
    });
    return res.ok || res.status === 206;
  } catch {
    return false;
  }
}

/**
 * Resolve a playable stream + English softsub text for one episode.
 * Prefers MegaPlay/HD-1 (reachable CDN), then ZokoAnime.
 */
export async function resolveEpisodeStream(sourceId, episodeNumber, { modes = ["sub", "dub"] } = {}) {
  const episodes = await listEpisodes(sourceId);
  const ep = episodes.find((e) => String(e.number) === String(episodeNumber));
  if (!ep) throw new Error(`Episode ${episodeNumber} not found for ${sourceId}`);

  const servers = await listServers(ep.id);
  const attempts = [];

  for (const mode of modes) {
    const modeServers = servers.filter((s) => s.type === mode);
    const ordered = [...modeServers].sort((a, b) => {
      const rank = (s) =>
        /megaplay|hd-?1/i.test(`${s.name} ${s.embedUrl}`)
          ? 0
          : /zoko/i.test(`${s.name} ${s.embedUrl}`)
            ? 2
            : 1;
      return rank(a) - rank(b);
    });

    for (const server of ordered) {
      const label = `${mode}/${server.name}`;
      try {
        const stream = await resolveServer(server);
        if (!(await probe(stream.url, stream.referer))) {
          attempts.push(`${label}: unreachable ${new URL(stream.url).hostname}`);
          continue;
        }

        let subtitle = null;
        const pick = pickEnglishTrack(stream.tracks);
        if (pick) {
          try {
            const content = await fetchSubtitleText(pick.src, stream.referer);
            subtitle = {
              lang: "en",
              label: pick.label || "English",
              content,
              source: stream.server,
            };
          } catch (err) {
            attempts.push(
              `${label} subs: ${err instanceof Error ? err.message : String(err)}`,
            );
          }
        }

        return {
          episode: String(episodeNumber),
          mode,
          server: label,
          host: new URL(stream.url).hostname,
          url: stream.url,
          referer: stream.referer,
          subtitle,
          attempts,
        };
      } catch (err) {
        attempts.push(`${label}: ${err instanceof Error ? err.message : String(err)}`);
      }
    }
  }

  throw new Error(
    `No reachable stream for ep ${episodeNumber}. ${attempts.join(" | ")}`,
  );
}

export function expandEpisodeSpec(spec, availableNumbers) {
  const nums = availableNumbers.map(String);
  const sorted = [...nums].sort((a, b) => Number(a) - Number(b));
  const first = sorted[0];
  const last = sorted[sorted.length - 1];
  const raw = String(spec ?? "1").trim();

  if (raw === "all" || raw === "0--1" || /^0\s*-\s*-1$/.test(raw)) return sorted;

  const out = new Set();
  for (const chunk of raw.split(/[,\s]+/).filter(Boolean)) {
    if (chunk.includes("-")) {
      const [aRaw, bRaw] = chunk.split("-");
      const a = aRaw === "0" ? first : aRaw === "-1" ? last : aRaw;
      const b = bRaw === "0" ? first : bRaw === "-1" ? last : bRaw;
      const start = Math.min(Number(a), Number(b));
      const end = Math.max(Number(a), Number(b));
      for (const n of sorted) {
        const v = Number(n);
        if (v >= start && v <= end) out.add(n);
      }
    } else {
      const n = chunk === "0" ? first : chunk === "-1" ? last : chunk;
      if (nums.includes(String(n))) out.add(String(n));
    }
  }
  return [...out].sort((a, b) => Number(a) - Number(b));
}
