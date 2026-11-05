const AGENT =
  "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36";
const BASE = process.env.ANIME_SOURCE_BASE || "https://hianime.at";
/** XOR key used by ZokoAnime embed (`otaku-embed-v1`). */
const EMBED_XOR_KEY = Buffer.from("otaku-embed-v1", "utf8");

export type EpisodeMode = "sub" | "dub";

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
  /** FK → anime_subtitle_providers.id */
  providerId: string;
  /** Free-form detail: release tag, filename, remote URL, … */
  providerRef?: string | null;
};

export type ZokoEmbedConfig = {
  embedUrl: string;
  referer: string;
  src: string;
  subtitles: Array<{
    src?: string;
    label?: string;
    lang?: string;
    default?: boolean;
  }>;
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
      "Blocked by Cloudflare on HiAnime/ZokoAnime. Try again later.",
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
      if (!part.includes(sourceId) && part.includes("/watch/")) continue;
    }
    if (seen.has(num)) continue;
    seen.add(num);
    out.push({ id, number: num });
  }
  return out;
}

async function findZokoEmbedUrl(
  episodeInternalId: string,
  mode: EpisodeMode,
): Promise<string> {
  const serversUrl = `${BASE}/api/theme/episode/servers?episodeId=${episodeInternalId}`;
  const serversRaw = (await fetchText(serversUrl)).replace(/\\"/g, '"');
  const parts = serversRaw.split("server-item");

  let embedUrl: string | null = null;
  let fallback: string | null = null;
  for (const part of parts) {
    const type = part.match(/data-type="([^"]*)"/)?.[1];
    const name = part.match(/data-server-name="([^"]*)"/)?.[1];
    const hash = part.match(/data-hash="([^"]*)"/)?.[1];
    if (!hash) continue;
    const url = Buffer.from(hash, "base64").toString("utf8");
    if (type === mode && name === "ZokoAnime") {
      embedUrl = url;
      break;
    }
    if (type === mode && !fallback) fallback = url;
  }
  const chosen = embedUrl || fallback;
  if (!chosen) {
    throw new Error(`No ${mode}-mode ZokoAnime embed for this episode`);
  }
  return chosen;
}

/** Parse ZokoAnime embed → HLS src + softsubs (Consumet-shaped fields). */
export async function fetchZokoEmbed(input: {
  sourceId: string;
  episode: string;
  mode: EpisodeMode;
}): Promise<ZokoEmbedConfig> {
  const episodes = await listEpisodes(input.sourceId);
  const ep = episodes.find((e) => e.number === String(input.episode));
  if (!ep) {
    throw new Error(`Episode ${input.episode} not found for ${input.sourceId}`);
  }

  const embedUrl = await findZokoEmbedUrl(ep.id, input.mode);
  const referer = `${new URL(embedUrl).origin}/`;
  const embedHtml = await fetchText(embedUrl);
  const blob = embedHtml.match(/window\.__P="([^"]*)"/)?.[1];
  if (!blob) {
    throw new Error("Embed config missing (window.__P)");
  }

  const jsonText = deobfuscateEmbedBlob(blob);
  let parsed: {
    src?: string;
    subtitles?: ZokoEmbedConfig["subtitles"];
  };
  try {
    parsed = JSON.parse(jsonText) as typeof parsed;
  } catch {
    // Some embeds ship almost-JSON with trailing noise — extract object.
    const m = jsonText.match(/\{[\s\S]*\}/);
    if (!m) throw new Error("Failed to parse embed config JSON");
    parsed = JSON.parse(m[0]) as typeof parsed;
  }

  const src = typeof parsed.src === "string" ? parsed.src.trim() : "";
  if (!src) throw new Error("No HLS src in ZokoAnime embed");

  return {
    embedUrl,
    referer,
    src,
    subtitles: Array.isArray(parsed.subtitles) ? parsed.subtitles : [],
  };
}

/** Consumet-shaped sources from ZokoAnime HLS. */
export async function fetchZokoEpisodeStream(input: {
  sourceId: string;
  episode: string;
  mode: EpisodeMode;
}): Promise<{
  headers: Record<string, string>;
  sources: Array<{ url: string; isM3U8: boolean; quality: string }>;
  subtitles: Array<{ lang: string; label: string; url: string }>;
  provider: "zokoanime";
}> {
  const embed = await fetchZokoEmbed(input);
  return {
    headers: {
      Referer: embed.referer,
      "User-Agent": AGENT,
    },
    sources: [
      {
        url: embed.src,
        isM3U8: /\.m3u8(\?|$)/i.test(embed.src),
        quality: "auto",
      },
    ],
    subtitles: embed.subtitles
      .filter((t) => typeof t.src === "string" && t.src.length > 0)
      .map((t) => ({
        lang: t.lang || "en",
        label: t.label || t.lang || "Subtitle",
        url: t.src!,
      })),
    provider: "zokoanime",
  };
}

/**
 * Softsubs from the **sub** ZokoAnime embed (full English dialogue, JP timing).
 * Only use with sub-mode video. For dub audio use `fetchDubDialogueSubtitles`.
 */
export async function fetchEnglishSubtitles(input: {
  sourceId: string;
  episode: string;
}): Promise<FetchedSubtitle> {
  const embed = await fetchZokoEmbed({
    sourceId: input.sourceId,
    episode: input.episode,
    mode: "sub",
  });

  const pick = pickEnglishTrack(embed.subtitles);
  if (!pick) {
    throw new Error("No English subtitle track on sub stream");
  }

  const content = await fetchText(pick.src, { referer: embed.referer });
  if (content.trim().length < 80 || !content.includes("-->")) {
    throw new Error("Downloaded subtitle file looks empty");
  }

  return {
    label: "English (sub)",
    lang: "en",
    content,
    providerId: "stream",
    providerRef: pick.src,
  };
}
