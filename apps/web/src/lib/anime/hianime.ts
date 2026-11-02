const AGENT =
  "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36";
const BASE = process.env.ANIME_SOURCE_BASE || "https://hianime.at";
/** XOR key used by ZokoAnime embed (`otaku-embed-v1`), same as ani-cli. */
const EMBED_XOR_KEY = Buffer.from("otaku-embed-v1", "utf8");

export type AnimeSearchHit = {
  id: string;
  title: string;
};

export type AnimeEpisode = {
  id: string;
  number: string;
};

export type FetchedSubtitle = {
  label: string;
  lang: string;
  content: string;
  sourceUrl: string;
};

function decodeHtml(s: string): string {
  return s
    .replace(/&#039;/g, "'")
    .replace(/&quot;/g, '"')
    .replace(/&amp;/g, "&")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">");
}

async function fetchText(
  url: string,
  opts?: { referer?: string },
): Promise<string> {
  const res = await fetch(url, {
    headers: {
      "User-Agent": AGENT,
      Accept: "text/html,application/json,*/*",
      ...(opts?.referer ? { Referer: opts.referer } : {}),
    },
    signal: AbortSignal.timeout(20_000),
  });
  if (!res.ok) {
    throw new Error(`HiAnime request failed: HTTP ${res.status}`);
  }
  const text = await res.text();
  if (/Just a moment/i.test(text) && /cloudflare/i.test(text)) {
    throw new Error(
      "Blocked by Cloudflare. Try again later or install curl-impersonate for ani-cli.",
    );
  }
  return text;
}

function deobfuscateEmbedBlob(b64: string): string {
  const data = Buffer.from(b64, "base64");
  const out = Buffer.alloc(data.length);
  for (let i = 0; i < data.length; i++) {
    out[i] = data[i]! ^ EMBED_XOR_KEY[i % EMBED_XOR_KEY.length]!;
  }
  return out.toString("utf8");
}

function pickEnglishTrack(
  tracks: Array<{
    src?: string;
    label?: string;
    lang?: string;
    default?: boolean;
  }>,
): { src: string; label: string; lang: string } | null {
  const scored = tracks
    .filter((t) => typeof t.src === "string" && t.src.length > 0)
    .map((t) => {
      const label = (t.label || "").trim();
      const lang = (t.lang || "").toLowerCase();
      let score = 0;
      if (/^english$/i.test(label)) score += 100;
      if (/english/i.test(label)) score += 40;
      if (lang === "en" || lang.startsWith("en-")) score += 20;
      if (t.default) score += 5;
      // prefer dialogue softsubs over sparse sign tracks (heuristic later by size)
      return { src: t.src!, label: label || "English", lang: lang || "en", score };
    })
    .sort((a, b) => b.score - a.score);
  return scored[0]
    ? { src: scored[0].src, label: scored[0].label, lang: scored[0].lang }
    : null;
}

export async function searchAnime(query: string): Promise<AnimeSearchHit[]> {
  const q = query.trim();
  if (!q) return [];
  const url = `${BASE}/search?keyword=${encodeURIComponent(q)}`;
  const page = await fetchText(url);
  const beforeSidebar = page.split('id="main-sidebar"')[0] ?? page;
  const flat = beforeSidebar.replace(/\n/g, " ");
  const chunks = flat.split(/<div class="film-detail">/);
  const hits: AnimeSearchHit[] = [];
  const seen = new Set<string>();
  for (const chunk of chunks) {
    const m = chunk.match(
      /<h3 class="film-name">\s*<a href="[^"]*\/([^"/]+)"\s*title="([^"]*)"/,
    );
    if (!m) continue;
    const id = m[1];
    const title = decodeHtml(m[2]);
    if (seen.has(id)) continue;
    seen.add(id);
    hits.push({ id, title });
  }
  return hits;
}

export async function listEpisodes(sourceId: string): Promise<AnimeEpisode[]> {
  const numeric = sourceId.includes("-")
    ? sourceId.slice(sourceId.lastIndexOf("-") + 1)
    : sourceId;
  const url = `${BASE}/api/theme/episode/list/${numeric}`;
  const page = await fetchText(url);
  const unescaped = page.replace(/\\/g, "");
  const parts = unescaped.split("ep-item");
  const out: AnimeEpisode[] = [];
  const seen = new Set<string>();
  const escapedId = sourceId.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const watchHint = new RegExp(`/watch/${escapedId}\\?ep=`);

  for (const part of parts) {
    const num = part.match(/data-number="([^"]*)"/)?.[1];
    const id = part.match(/data-id="(\d+)"/)?.[1];
    if (!num || !id) continue;
    if (!watchHint.test(part) && parts.length > 2) {
      // prefer items that reference this show; skip unrelated leftovers
      if (!part.includes(sourceId) && part.includes("/watch/")) continue;
    }
    if (seen.has(num)) continue;
    seen.add(num);
    out.push({ id, number: num });
  }
  return out;
}

/**
 * Softsubs from the **sub** ZokoAnime embed (full English dialogue, JP timing).
 * Only use with sub-mode video. For dub audio use `fetchDubDialogueSubtitles`
 * (OpenSubtitles/SDH) — dub embeds ship signs/songs only.
 */
export async function fetchEnglishSubtitles(input: {
  sourceId: string;
  episode: string;
}): Promise<FetchedSubtitle> {
  const episodes = await listEpisodes(input.sourceId);
  const ep = episodes.find((e) => e.number === String(input.episode));
  if (!ep) {
    throw new Error(`Episode ${input.episode} not found for ${input.sourceId}`);
  }

  const serversUrl = `${BASE}/api/theme/episode/servers?episodeId=${ep.id}`;
  const serversRaw = (await fetchText(serversUrl)).replace(/\\"/g, '"');
  const parts = serversRaw.split("server-item");

  let embedUrl: string | null = null;
  for (const part of parts) {
    const type = part.match(/data-type="([^"]*)"/)?.[1];
    const name = part.match(/data-server-name="([^"]*)"/)?.[1];
    const hash = part.match(/data-hash="([^"]*)"/)?.[1];
    if (type === "sub" && name === "ZokoAnime" && hash) {
      embedUrl = Buffer.from(hash, "base64").toString("utf8");
      break;
    }
  }
  if (!embedUrl) {
    throw new Error("No sub-mode ZokoAnime embed for this episode");
  }

  const referer = `${new URL(embedUrl).origin}/`;
  const embedHtml = await fetchText(embedUrl);
  const blob = embedHtml.match(/window\.__P="([^"]*)"/)?.[1];
  if (!blob) {
    throw new Error("Embed config missing (window.__P)");
  }

  const jsonText = deobfuscateEmbedBlob(blob);
  const subsMatch = jsonText.match(/"subtitles"\s*:\s*(\[.*?\])\s*,\s*"/);
  if (!subsMatch?.[1]) {
    throw new Error("No subtitles array in embed config");
  }

  let tracks: Array<{
    src?: string;
    label?: string;
    lang?: string;
    default?: boolean;
  }>;
  try {
    tracks = JSON.parse(subsMatch[1]) as typeof tracks;
  } catch {
    throw new Error("Failed to parse subtitle tracks");
  }

  const pick = pickEnglishTrack(tracks);
  if (!pick) {
    throw new Error("No English subtitle track on sub stream");
  }

  const content = await fetchText(pick.src, { referer });
  if (content.trim().length < 80 || !content.includes("-->")) {
    throw new Error("Downloaded subtitle file looks empty");
  }

  return {
    label: "English (sub)",
    lang: "en",
    content,
    sourceUrl: pick.src,
  };
}
