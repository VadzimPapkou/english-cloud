#!/usr/bin/env node
/**
 * AniList → HiAnime match → download.
 *
 * ani-cli v5 only scrapes hianime and only understands the ZokoAnime server.
 * This script:
 *   1. installs/uses curl-impersonate (ani-cli CF bypass)
 *   2. tries ani-cli (ZokoAnime path)
 *   3. on failure, walks ALL hianime episode servers (ZokoAnime, HD-1/MegaPlay, …)
 *      and downloads the first reachable stream via yt-dlp
 *
 * Usage:
 *   node download-anilist.mjs --from-json output/pipeline-2026-targets.json --download
 *   node download-anilist.mjs --anilist-id 182255 --ep 1 --download
 *   node download-anilist.mjs --year 2026 --limit 10 --ep 1 --download
 *   node download-anilist.mjs --from-json ... --dry-run
 *   node download-anilist.mjs --ensure-curl
 */
import { spawn, spawnSync } from "child_process";
import fs from "fs";
import os from "os";
import path from "path";
import { fileURLToPath, pathToFileURL } from "url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const OUT_DIR = path.join(__dirname, "output");
const DOWNLOAD_DIR = path.join(OUT_DIR, "ani-cli-downloads");
const TOOLS_DIR = path.join(__dirname, ".tools");
const CURL_DIR = path.join(TOOLS_DIR, "curl-impersonate");
const ANILIST_URL = "https://graphql.anilist.co";
const HIANIME = process.env.ANIME_SOURCE_BASE || "https://hianime.at";
const AGENT =
  "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/136.0.0.0 Safari/537.36";

/** Wrappers ani-cli looks for via dep_ch_failover */
const ANI_CLI_CURL_NAMES = [
  "curl_firefox135",
  "curl_chrome136",
  "curl_chrome116",
  "curl_ff117",
];

const CURL_IMPERSONATE_VERSION = "v2.3.2";
const CURL_IMPERSONATE_BASE =
  "https://github.com/lexiforest/curl-impersonate/releases/download";

const ZOKO_XOR_KEY = Buffer.from("otaku-embed-v1", "utf8");

function parseArgs(argv) {
  const args = {
    fromJson: null,
    anilistId: null,
    year: null,
    status: "FINISHED",
    limit: 10,
    ep: "1",
    quality: "720",
    dryRun: false,
    download: false,
    dub: false,
    tryAllModes: true,
    minScore: 0.72,
    ensureCurl: false,
    skipAniCli: false,
  };
  const rest = [...argv];
  while (rest.length) {
    const a = rest.shift();
    if (a === "--from-json") args.fromJson = rest.shift();
    else if (a === "--anilist-id") args.anilistId = Number(rest.shift());
    else if (a === "--year") args.year = Number(rest.shift());
    else if (a === "--status") args.status = rest.shift();
    else if (a === "--limit") args.limit = Number(rest.shift());
    else if (a === "--ep") args.ep = String(rest.shift());
    else if (a === "--quality") args.quality = String(rest.shift());
    else if (a === "--dry-run") args.dryRun = true;
    else if (a === "--download") args.download = true;
    else if (a === "--dub") args.dub = true;
    else if (a === "--no-try-all-modes") args.tryAllModes = false;
    else if (a === "--min-score") args.minScore = Number(rest.shift());
    else if (a === "--ensure-curl") args.ensureCurl = true;
    else if (a === "--skip-ani-cli") args.skipAniCli = true;
    else if (a === "--help" || a === "-h") args.help = true;
    else throw new Error(`Unknown arg: ${a}`);
  }
  if (!args.download && !args.dryRun && !args.ensureCurl) args.dryRun = true;
  return args;
}

function norm(s) {
  return String(s || "")
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/['’ʻ]/g, "'")
    .replace(/[^a-z0-9]+/g, " ")
    .replace(/\b(the|a|an|season|cour|part|tv|ona|ova|movie|special)\b/g, " ")
    .replace(/\b(1st|2nd|3rd|4th|first|second|third|fourth)\b/g, (m) => {
      const map = {
        "1st": "1",
        first: "1",
        "2nd": "2",
        second: "2",
        "3rd": "3",
        third: "3",
        "4th": "4",
        fourth: "4",
      };
      return map[m] || m;
    })
    .replace(/\s+/g, " ")
    .trim();
}

function tokens(s) {
  return new Set(norm(s).split(" ").filter(Boolean));
}

function jaccard(a, b) {
  const A = tokens(a);
  const B = tokens(b);
  if (!A.size || !B.size) return 0;
  let inter = 0;
  for (const t of A) if (B.has(t)) inter++;
  return inter / (A.size + B.size - inter);
}

function asciiQuery(s) {
  return String(s || "")
    .replace(/[’‘ʻʼ]/g, "'")
    .replace(/[“”]/g, '"')
    .replace(/[–—]/g, "-")
    .trim();
}

function pickTitle(media) {
  return (
    media.title?.english?.trim() ||
    media.title?.romaji?.trim() ||
    media.title?.native?.trim() ||
    `AniList ${media.id}`
  );
}

function queryCandidates(media) {
  const out = [];
  const push = (q) => {
    const t = asciiQuery(q);
    if (!t) return;
    if (out.some((x) => norm(x) === norm(t))) return;
    out.push(t);
  };
  push(media.title?.english);
  push(media.title?.romaji);
  for (const s of media.synonyms || []) {
    if (/[а-яА-Яぁ-んァ-ン一-龯ก-๙]/.test(s) && !/[A-Za-z]{3,}/.test(s)) continue;
    push(s);
  }
  return out;
}

function curlImpersonateArchiveUrl() {
  const arch = process.arch === "arm64" ? "arm64" : "x86_64";
  const platform = process.platform; // darwin | linux
  if (platform === "darwin") {
    return `${CURL_IMPERSONATE_BASE}/${CURL_IMPERSONATE_VERSION}/curl-impersonate-${CURL_IMPERSONATE_VERSION}.${arch}-macos.tar.gz`;
  }
  if (platform === "linux") {
    const linuxArch = process.arch === "arm64" ? "aarch64" : "x86_64";
    return `${CURL_IMPERSONATE_BASE}/${CURL_IMPERSONATE_VERSION}/curl-impersonate-${CURL_IMPERSONATE_VERSION}.${linuxArch}-linux-gnu.tar.gz`;
  }
  throw new Error(`curl-impersonate auto-install unsupported on ${platform}/${process.arch}`);
}

function hasAniCliCurl() {
  return ANI_CLI_CURL_NAMES.some((name) => {
    const local = path.join(CURL_DIR, name);
    if (fs.existsSync(local)) return true;
    const which = spawnSync("which", [name], { encoding: "utf8" });
    return which.status === 0;
  });
}

async function ensureCurlImpersonate({ force = false } = {}) {
  if (!force && hasAniCliCurl()) {
    const found = ANI_CLI_CURL_NAMES.find((n) => fs.existsSync(path.join(CURL_DIR, n))) || "PATH";
    console.log(`curl-impersonate ok (${found})`);
    return CURL_DIR;
  }

  fs.mkdirSync(TOOLS_DIR, { recursive: true });
  const url = curlImpersonateArchiveUrl();
  const tmpTar = path.join(os.tmpdir(), `curl-impersonate-${CURL_IMPERSONATE_VERSION}.tar.gz`);
  console.log(`Downloading curl-impersonate ${CURL_IMPERSONATE_VERSION}…`);
  console.log(`  ${url}`);
  const res = await fetch(url, { signal: AbortSignal.timeout(120_000) });
  if (!res.ok) throw new Error(`Failed to download curl-impersonate: HTTP ${res.status}`);
  const buf = Buffer.from(await res.arrayBuffer());
  fs.writeFileSync(tmpTar, buf);

  fs.rmSync(CURL_DIR, { recursive: true, force: true });
  fs.mkdirSync(CURL_DIR, { recursive: true });
  const tar = spawnSync("tar", ["-xzf", tmpTar, "-C", CURL_DIR], { encoding: "utf8" });
  if (tar.status !== 0) {
    throw new Error(`tar extract failed: ${tar.stderr || tar.stdout}`);
  }
  // some archives nest one directory
  const entries = fs.readdirSync(CURL_DIR);
  if (entries.length === 1) {
    const nested = path.join(CURL_DIR, entries[0]);
    if (fs.statSync(nested).isDirectory()) {
      for (const f of fs.readdirSync(nested)) {
        fs.renameSync(path.join(nested, f), path.join(CURL_DIR, f));
      }
      fs.rmSync(nested, { recursive: true, force: true });
    }
  }

  // ani-cli also checks curl_ff117 — alias to firefox135 if missing
  const ff117 = path.join(CURL_DIR, "curl_ff117");
  const ff135 = path.join(CURL_DIR, "curl_firefox135");
  if (!fs.existsSync(ff117) && fs.existsSync(ff135)) {
    fs.symlinkSync("curl_firefox135", ff117);
  }

  if (!hasAniCliCurl()) {
    throw new Error("curl-impersonate installed but ani-cli wrappers still missing");
  }
  console.log(`curl-impersonate installed → ${CURL_DIR}`);
  return CURL_DIR;
}

function withCurlPath(env = process.env) {
  const parts = [CURL_DIR, env.PATH || ""].filter(Boolean);
  return { ...env, PATH: parts.join(path.delimiter) };
}

async function anilistGraphql(query, variables) {
  const res = await fetch(ANILIST_URL, {
    method: "POST",
    headers: { "Content-Type": "application/json", Accept: "application/json" },
    body: JSON.stringify({ query, variables }),
    signal: AbortSignal.timeout(20_000),
  });
  if (!res.ok) throw new Error(`AniList HTTP ${res.status}`);
  const json = await res.json();
  if (json.errors?.length) throw new Error(json.errors[0]?.message || "AniList error");
  return json.data;
}

async function fetchFinishedYear(year, limit) {
  const query = `
    query ($page: Int, $perPage: Int, $seasonYear: Int, $status: MediaStatus) {
      Page(page: $page, perPage: $perPage) {
        media(
          type: ANIME
          seasonYear: $seasonYear
          status: $status
          sort: POPULARITY_DESC
          isAdult: false
        ) {
          id idMal
          title { romaji english native }
          synonyms episodes format status season seasonYear averageScore
        }
      }
    }
  `;
  const data = await anilistGraphql(query, {
    page: 1,
    perPage: Math.max(limit, 20),
    seasonYear: year,
    status: "FINISHED",
  });
  return (data.Page.media || [])
    .filter((m) => m.episodes && ["TV", "ONA", "MOVIE", "OVA"].includes(m.format))
    .slice(0, limit);
}

async function fetchMedia(id) {
  const query = `
    query ($id: Int) {
      Media(id: $id, type: ANIME) {
        id idMal
        title { romaji english native }
        synonyms episodes format status season seasonYear averageScore
      }
    }
  `;
  const data = await anilistGraphql(query, { id: Number(id) });
  return data.Media;
}

async function fetchText(url, opts = {}) {
  const res = await fetch(url, {
    headers: {
      "User-Agent": AGENT,
      Accept: "text/html,application/json,*/*",
      ...(opts.referer ? { Referer: opts.referer } : {}),
      ...(opts.headers || {}),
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

async function hianimeSearch(keyword) {
  const url = `${HIANIME}/search?keyword=${encodeURIComponent(keyword)}`;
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

function scoreHit(media, hit, queryUsed) {
  const candidates = [
    media.title?.english,
    media.title?.romaji,
    ...(media.synonyms || []),
    queryUsed,
  ].filter(Boolean);

  let best = 0;
  let bestAgainst = null;
  for (const c of candidates) {
    const exact = norm(c) === norm(hit.title) ? 1 : 0;
    const jac = jaccard(c, hit.title);
    const s = Math.max(exact, jac * 0.95 + (exact ? 0.05 : 0));
    if (s > best) {
      best = s;
      bestAgainst = c;
    }
  }

  let bonus = 0;
  const ht = norm(hit.title);
  if (media.seasonYear && ht.includes(String(media.seasonYear))) bonus += 0.03;
  if (media.format === "MOVIE" && /\bmovie\b/i.test(hit.title)) bonus += 0.04;
  const title = pickTitle(media);
  for (const n of ["2", "3", "4"]) {
    const re = new RegExp(`${n}(nd|rd|th)|season ${n}|\\b${n}\\b`, "i");
    if (re.test(title) && re.test(hit.title)) bonus += 0.04;
  }

  return {
    score: Math.min(1, best + bonus),
    against: bestAgainst,
    exact: best >= 0.999,
  };
}

async function resolveMedia(media, minScore) {
  const queries = queryCandidates(media);
  const bestById = new Map();

  for (const q of queries) {
    let hits = [];
    try {
      hits = await hianimeSearch(q);
    } catch (err) {
      return {
        ok: false,
        reason: err instanceof Error ? err.message : String(err),
        queries,
        candidates: [],
      };
    }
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
  if (!top) return { ok: false, reason: "no hianime hits", queries, candidates: [] };
  if (top.score < minScore) {
    return {
      ok: false,
      reason: `best score ${top.score.toFixed(3)} < ${minScore}`,
      queries,
      candidates: ranked.slice(0, 5),
      pick: top,
    };
  }
  if (second && top.score - second.score < 0.08 && second.score >= minScore - 0.05) {
    return {
      ok: false,
      reason: `ambiguous: ${top.title} (${top.score.toFixed(3)}) vs ${second.title} (${second.score.toFixed(3)})`,
      queries,
      candidates: ranked.slice(0, 5),
      pick: top,
    };
  }
  return { ok: true, queries, candidates: ranked.slice(0, 5), pick: top };
}

function runAniCli({ query, index, ep, quality, dub, cwd, env }) {
  const safeQuery = asciiQuery(query);
  const args = ["-d", "-S", String(index), "-q", quality, "-e", ep, safeQuery];
  if (dub) args.unshift("--dub");
  return new Promise((resolve) => {
    const child = spawn("ani-cli", args, {
      cwd,
      env: withCurlPath(env),
      stdio: ["ignore", "pipe", "pipe"],
    });
    let stdout = "";
    let stderr = "";
    child.stdout.on("data", (d) => {
      stdout += d.toString();
      process.stdout.write(d);
    });
    child.stderr.on("data", (d) => {
      stderr += d.toString();
      process.stderr.write(d);
    });
    child.on("close", (code) => resolve({ code: code ?? 1, stdout, stderr }));
  });
}

function runYtDlp({ url, referer, outTemplate, cwd }) {
  const args = [
    "--no-part",
    "--retries",
    "3",
    "--fragment-retries",
    "3",
    "--concurrent-fragments",
    "4",
    "-o",
    outTemplate,
    "--add-header",
    `Referer: ${referer}`,
    "--add-header",
    `User-Agent: ${AGENT}`,
    url,
  ];
  return new Promise((resolve) => {
    const child = spawn("yt-dlp", args, {
      cwd,
      env: withCurlPath(),
      stdio: ["ignore", "pipe", "pipe"],
    });
    let stdout = "";
    let stderr = "";
    child.stdout.on("data", (d) => {
      stdout += d.toString();
      process.stdout.write(d);
    });
    child.stderr.on("data", (d) => {
      stderr += d.toString();
      process.stderr.write(d);
    });
    child.on("close", (code) => resolve({ code: code ?? 1, stdout, stderr }));
  });
}

async function listHianimeEpisodes(sourceId) {
  const numeric = sourceId.includes("-")
    ? sourceId.slice(sourceId.lastIndexOf("-") + 1)
    : sourceId;
  const page = await fetchText(`${HIANIME}/api/theme/episode/list/${numeric}`);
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

async function listEpisodeServers(episodeInternalId) {
  const raw = (await fetchText(
    `${HIANIME}/api/theme/episode/servers?episodeId=${episodeInternalId}`,
  )).replace(/\\"/g, '"');
  const parts = raw.split("server-item");
  const servers = [];
  for (const part of parts) {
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

async function resolveZokoStream(embedUrl) {
  const referer = `${new URL(embedUrl).origin}/`;
  const html = await fetchText(embedUrl, { referer });
  const blob = html.match(/window\.__P="([^"]*)"/)?.[1];
  if (!blob) throw new Error("ZokoAnime missing window.__P");
  const jsonText = deobfuscateZoko(blob);
  let parsed;
  try {
    parsed = JSON.parse(jsonText);
  } catch {
    const m = jsonText.match(/\{[\s\S]*\}/);
    if (!m) throw new Error("ZokoAnime bad JSON");
    parsed = JSON.parse(m[0]);
  }
  const src = typeof parsed.src === "string" ? parsed.src.trim() : "";
  if (!src) throw new Error("ZokoAnime empty src");
  const subs = Array.isArray(parsed.subtitles) ? parsed.subtitles : [];
  return {
    url: src,
    referer,
    server: "ZokoAnime",
    subtitles: subs
      .filter((t) => typeof t.src === "string" && t.src)
      .map((t) => ({ url: t.src, label: t.label || t.lang || "sub", lang: t.lang || "en" })),
  };
}

async function resolveMegaPlayStream(embedUrl) {
  const megaplayPath = path.join(
    __dirname,
    "../../apps/web/src/lib/anime/vendor/anivexa/extractors/megaplay.js",
  );
  const { extractMegaPlayDetails } = await import(pathToFileURL(megaplayPath).href);
  const details = await extractMegaPlayDetails(embedUrl, {
    userAgent: AGENT,
    referer: `${new URL(embedUrl).origin}/`,
  });
  const src = details.sources[0]?.url;
  if (!src) throw new Error("MegaPlay empty sources");
  const tracks = Array.isArray(details.tracks) ? details.tracks : [];
  return {
    url: src,
    referer: `${details.origin}/`,
    server: "HD-1/MegaPlay",
    subtitles: tracks
      .filter((t) => t?.kind === "captions" && typeof t.file === "string")
      .map((t) => ({
        url: t.file,
        label: t.label || "sub",
        lang: "en",
      })),
  };
}

async function probeStreamReachable(url, referer) {
  try {
    const res = await fetch(url, {
      method: "GET",
      headers: { "User-Agent": AGENT, Referer: referer, Range: "bytes=0-64" },
      signal: AbortSignal.timeout(12_000),
    });
    return res.ok || res.status === 206;
  } catch {
    return false;
  }
}

async function resolveServerStream(server) {
  const host = (() => {
    try {
      return new URL(server.embedUrl).hostname;
    } catch {
      return "";
    }
  })();

  if (/zokoanime/i.test(host) || /zoko/i.test(server.name)) {
    return resolveZokoStream(server.embedUrl);
  }
  if (/megaplay/i.test(host) || /hd-?1/i.test(server.name)) {
    return resolveMegaPlayStream(server.embedUrl);
  }
  // unknown embed — try megaplay-like then zoko
  try {
    return await resolveMegaPlayStream(server.embedUrl);
  } catch {
    return resolveZokoStream(server.embedUrl);
  }
}

function expandEpisodeSpec(spec, availableNumbers) {
  const nums = availableNumbers.map(String);
  const sorted = [...nums].sort((a, b) => Number(a) - Number(b));
  const first = sorted[0];
  const last = sorted[sorted.length - 1];
  const raw = String(spec).trim();

  if (raw === "0--1" || raw === "0- -1" || /^0\s*-\s*-1$/.test(raw)) {
    return sorted;
  }

  const out = new Set();
  for (const chunk of raw.split(/[,\s]+/).filter(Boolean)) {
    if (chunk.includes("-")) {
      const [aRaw, bRaw] = chunk.split("-");
      let a = aRaw === "0" ? first : aRaw === "-1" ? last : aRaw;
      let b = bRaw === "0" ? first : bRaw === "-1" ? last : bRaw;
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

async function downloadViaServers({
  sourceId,
  episodeNumbers,
  modes,
  cwd,
}) {
  const episodes = await listHianimeEpisodes(sourceId);
  const byNum = new Map(episodes.map((e) => [String(e.number), e]));
  const results = [];

  for (const epNo of episodeNumbers) {
    const ep = byNum.get(String(epNo));
    if (!ep) {
      results.push({ episode: epNo, ok: false, error: "episode not in list" });
      continue;
    }

    const servers = await listEpisodeServers(ep.id);
    console.log(
      `  ep ${epNo}: servers=${servers.map((s) => `${s.type}:${s.name}`).join(", ") || "(none)"}`,
    );

    let done = false;
    /** @type {string[]} */
    const attempts = [];

    for (const mode of modes) {
      const modeServers = servers.filter((s) => s.type === mode);
      // prefer MegaPlay/HD-1 first (reachable CDN), then Zoko, then rest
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
          console.log(`  try ${label} → ${server.embedUrl}`);
          const stream = await resolveServerStream(server);
          const reachable = await probeStreamReachable(stream.url, stream.referer);
          if (!reachable) {
            attempts.push(`${label}: unreachable ${new URL(stream.url).hostname}`);
            console.log(`    unreachable ${new URL(stream.url).hostname}`);
            continue;
          }
          console.log(`    ok ${new URL(stream.url).hostname} via ${stream.server}`);
          const outTemplate = `ep${String(epNo).padStart(2, "0")}.%(ext)s`;
          const dl = await runYtDlp({
            url: stream.url,
            referer: stream.referer,
            outTemplate,
            cwd,
          });
          if (dl.code !== 0) {
            attempts.push(`${label}: yt-dlp exit ${dl.code}`);
            continue;
          }

          // optional softsub
          const enSub =
            stream.subtitles.find((s) => /en|english/i.test(`${s.lang} ${s.label}`)) ||
            stream.subtitles[0];
          if (enSub?.url) {
            try {
              const vtt = await fetchText(enSub.url, { referer: stream.referer });
              if (vtt.includes("-->")) {
                fs.writeFileSync(
                  path.join(cwd, `ep${String(epNo).padStart(2, "0")}.en.vtt`),
                  vtt,
                );
              }
            } catch {
              /* ignore sub failures */
            }
          }

          results.push({
            episode: epNo,
            ok: true,
            server: label,
            host: new URL(stream.url).hostname,
          });
          done = true;
          break;
        } catch (err) {
          const msg = err instanceof Error ? err.message : String(err);
          attempts.push(`${label}: ${msg}`);
          console.log(`    fail ${msg}`);
        }
      }
      if (done) break;
    }

    if (!done) {
      results.push({ episode: epNo, ok: false, error: attempts.join(" | ") || "no servers" });
    }
  }

  return results;
}

function qualityFallbacks(preferred) {
  const list = [preferred, "best", "1080", "720", "480"].filter(Boolean);
  return [...new Set(list.map(String))];
}

async function downloadOne({
  media,
  resolved,
  args,
}) {
  const label = pickTitle(media);
  const animeDir = path.join(
    DOWNLOAD_DIR,
    `${media.id}-${norm(label).replace(/\s+/g, "-").slice(0, 60)}`,
  );
  fs.mkdirSync(animeDir, { recursive: true });

  const modes = args.dub
    ? args.tryAllModes
      ? ["dub", "sub"]
      : ["dub"]
    : args.tryAllModes
      ? ["sub", "dub"]
      : ["sub"];

  const attempts = [];

  if (!args.skipAniCli) {
    for (const quality of qualityFallbacks(args.quality)) {
      for (const mode of modes.slice(0, args.tryAllModes ? 2 : 1)) {
        console.log(`ani-cli try mode=${mode} q=${quality}`);
        const result = await runAniCli({
          query: resolved.pick.query,
          index: resolved.pick.index,
          ep: args.ep,
          quality,
          dub: mode === "dub",
          cwd: animeDir,
        });
        attempts.push({
          via: "ani-cli",
          mode,
          quality,
          code: result.code,
        });
        const files = fs.readdirSync(animeDir).filter((f) => /\.(mp4|mkv|webm|ts)$/i.test(f));
        if (result.code === 0 || files.length) {
          return {
            dir: animeDir,
            ok: true,
            via: "ani-cli",
            mode,
            quality,
            files,
            attempts,
          };
        }
      }
    }
    console.log("ani-cli failed for all mode/quality combos → fallback to all hianime servers");
  }

  const episodes = await listHianimeEpisodes(resolved.pick.id);
  const wanted = expandEpisodeSpec(
    args.ep,
    episodes.map((e) => e.number),
  );
  if (!wanted.length) {
    return {
      dir: animeDir,
      ok: false,
      via: "servers",
      error: `no episodes matched spec ${args.ep}`,
      attempts,
    };
  }

  const serverResults = await downloadViaServers({
    sourceId: resolved.pick.id,
    episodeNumbers: wanted,
    modes,
    cwd: animeDir,
  });
  const okCount = serverResults.filter((r) => r.ok).length;
  const files = fs.readdirSync(animeDir).filter((f) => /\.(mp4|mkv|webm|ts|vtt)$/i.test(f));
  return {
    dir: animeDir,
    ok: okCount > 0,
    via: "servers",
    episodes: serverResults,
    files,
    attempts,
  };
}

function printHelp() {
  console.log(`AniList → ani-cli / hianime-servers download pipeline

  --from-json <path>   load AniList media list JSON
  --anilist-id <id>    single media
  --year 2026 --limit 10 --status FINISHED
  --ep 1 | 1-3 | 0--1  episode / range
  --quality 720
  --dry-run            resolve only (default if no --download)
  --download           download
  --dub                prefer dub
  --no-try-all-modes   do not fall back sub↔dub
  --skip-ani-cli       skip ani-cli, go straight to all servers
  --ensure-curl        install curl-impersonate for ani-cli
  --min-score 0.72
`);
}

async function main() {
  const args = parseArgs(process.argv.slice(2));
  if (args.help) {
    printHelp();
    return;
  }

  await ensureCurlImpersonate({ force: args.ensureCurl && !hasAniCliCurl() });
  // always put local tools first when present
  if (fs.existsSync(CURL_DIR)) {
    process.env.PATH = `${CURL_DIR}${path.delimiter}${process.env.PATH || ""}`;
  }

  if (args.ensureCurl && !args.fromJson && !args.anilistId && !args.year) {
    console.log("done (--ensure-curl only)");
    return;
  }

  /** @type {any[]} */
  let mediaList = [];
  if (args.fromJson) {
    const p = path.isAbsolute(args.fromJson)
      ? args.fromJson
      : path.join(process.cwd(), args.fromJson);
    mediaList = JSON.parse(fs.readFileSync(p, "utf8"));
  } else if (args.anilistId) {
    mediaList = [await fetchMedia(args.anilistId)];
  } else if (args.year) {
    mediaList = await fetchFinishedYear(args.year, args.limit);
  } else {
    printHelp();
    process.exit(1);
  }

  fs.mkdirSync(DOWNLOAD_DIR, { recursive: true });
  const report = [];

  for (const media of mediaList.slice(0, args.limit)) {
    const label = pickTitle(media);
    console.log(`\n=== [${media.id}] ${label} (${media.episodes} eps, ${media.format}) ===`);
    const resolved = await resolveMedia(media, args.minScore);
    const entry = {
      anilistId: media.id,
      title: label,
      romaji: media.title?.romaji || null,
      episodes: media.episodes,
      format: media.format,
      ok: resolved.ok,
      reason: resolved.reason || null,
      pick: resolved.pick || null,
      candidates: resolved.candidates || [],
      download: null,
    };

    if (!resolved.ok) {
      console.log(`SKIP: ${resolved.reason}`);
      if (resolved.candidates?.length) {
        for (const c of resolved.candidates) {
          console.log(
            `  cand score=${c.score.toFixed(3)} idx=${c.index} q="${c.query}" → ${c.title}`,
          );
        }
      }
      report.push(entry);
      continue;
    }

    console.log(
      `MATCH score=${resolved.pick.score.toFixed(3)} -S ${resolved.pick.index} query="${resolved.pick.query}"`,
    );
    console.log(`  → ${resolved.pick.title} (${resolved.pick.id})`);

    if (args.download) {
      entry.download = await downloadOne({ media, resolved, args });
      console.log(
        entry.download.ok
          ? `DOWNLOAD ok via ${entry.download.via} (${(entry.download.files || []).join(", ")})`
          : `DOWNLOAD failed via ${entry.download.via}`,
      );
    }

    report.push(entry);
  }

  const reportPath = path.join(OUT_DIR, "ani-cli-pipeline-report.json");
  fs.writeFileSync(reportPath, JSON.stringify(report, null, 2));
  const ok = report.filter((r) => r.ok).length;
  const dlOk = report.filter((r) => r.download?.ok).length;
  console.log(`\nReport: ${reportPath}`);
  console.log(
    `Matched ${ok}/${report.length}` +
      (args.download ? `, downloaded ${dlOk}/${ok}` : " (dry-run)"),
  );
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
