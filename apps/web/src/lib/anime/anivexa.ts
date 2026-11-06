/**
 * In-process anime stream providers (vendored Anivexa sources).
 *
 * Tries providers in order until one returns episodes / playable streams.
 * No separate Anivexa HTTP service.
 */

import type { EpisodeMode } from "@/lib/anime/hianime";

const AGENT =
  "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36";

/** Default try-order: direct HLS first; captcha/heavy last. */
export const STREAM_PROVIDER_ORDER = [
  "kaa",
  "anikoto",
  "animegg",
  "aniwaves",
  "anizone",
  "animenosub",
  "senshi",
  "reanime",
  "animeonsen",
  "anipm",
  "animedunya",
  "mkissa",
] as const;

export type StreamProviderName = (typeof STREAM_PROVIDER_ORDER)[number];

export type AnivexaEpisode = {
  id: string;
  number: number;
  title?: string | null;
  audio?: string;
  image?: string | null;
};

export type AnivexaWatchResult = {
  headers: Record<string, string>;
  sources: Array<{ url: string; isM3U8: boolean; quality: string }>;
  subtitles: Array<{ lang: string; label: string; url: string }>;
  provider: string;
};

type ProviderEpisodesPayload = {
  meta?: Record<string, unknown>;
  episodes?: {
    sub?: AnivexaEpisode[];
    dub?: AnivexaEpisode[];
    raw?: AnivexaEpisode[];
  };
  error?: string;
};

type ProviderModule = {
  getEpisodes: (
    anilistId: string | number,
    ctx?: Record<string, unknown>,
  ) => Promise<ProviderEpisodesPayload>;
  default: { fetch: (request: Request) => Promise<Response | undefined> };
};

const LOADERS: Record<StreamProviderName, () => Promise<ProviderModule>> = {
  kaa: () => import("./vendor/anivexa/providers/kickassanime.js"),
  anikoto: () => import("./vendor/anivexa/providers/anikoto.js"),
  animegg: () => import("./vendor/anivexa/providers/animegg.js"),
  aniwaves: () => import("./vendor/anivexa/providers/aniwaves.js"),
  anizone: () => import("./vendor/anivexa/providers/anizone.js"),
  animenosub: () => import("./vendor/anivexa/providers/animenosub.js"),
  senshi: () => import("./vendor/anivexa/providers/senshi.js"),
  reanime: () => import("./vendor/anivexa/providers/reanime.js"),
  animeonsen: () => import("./vendor/anivexa/providers/animeonsen.js"),
  anipm: () => import("./vendor/anivexa/providers/anipm.js"),
  animedunya: () => import("./vendor/anivexa/providers/animedunya.js"),
  mkissa: () => import("./vendor/anivexa/providers/mkissa.js"),
};

const moduleCache = new Map<StreamProviderName, Promise<ProviderModule>>();

function preferredProviders(): StreamProviderName[] {
  const raw = process.env.ANIME_STREAM_PROVIDERS?.trim();
  const all = [...STREAM_PROVIDER_ORDER];
  if (!raw) return all;
  const wanted = raw
    .split(/[,/]+/)
    .map((s) => s.trim().toLowerCase())
    .filter(Boolean);
  const picked = wanted.filter((n): n is StreamProviderName =>
    all.includes(n as StreamProviderName),
  );
  return picked.length ? picked : all;
}

/** Always available — providers are vendored in-process. */
export function anivexaConfigured(): boolean {
  return true;
}

async function loadProvider(name: StreamProviderName): Promise<ProviderModule> {
  let pending = moduleCache.get(name);
  if (!pending) {
    pending = LOADERS[name]();
    moduleCache.set(name, pending);
  }
  return pending;
}

/** reanime uses a shorter watch path than the others. */
function watchPath(
  name: StreamProviderName,
  anilistId: string,
  mode: EpisodeMode,
  ep: number,
): string {
  if (name === "reanime") {
    return `/watch/${anilistId}/${mode}/${ep}`;
  }
  return `/watch/${name}/${anilistId}/${mode}/${name}-${ep}`;
}

function wholeEpisodes(
  list: AnivexaEpisode[] | undefined,
): AnivexaEpisode[] {
  return (list || []).filter(
    (ep) =>
      ep &&
      typeof ep.number === "number" &&
      Number.isFinite(ep.number) &&
      Number.isInteger(ep.number) &&
      ep.number > 0,
  );
}

function isPlayableUrl(url: string, type?: string): boolean {
  if (!url || !/^https?:\/\//i.test(url)) return false;
  const t = (type || "").toLowerCase();
  if (t === "embed" || t === "iframe") return false;
  // Skip Anivexa-only HLS helper paths (not hosted here).
  if (/\/anime\/anivexa\/hls\//i.test(url) || /localhost:\d+\/hls\//i.test(url)) {
    return false;
  }
  return true;
}

function collectPlayable(watch: Record<string, unknown>): {
  sources: Array<{ url: string; isM3U8: boolean; quality: string }>;
  headers: Record<string, string>;
  subtitles: Array<{ lang: string; label: string; url: string }>;
} {
  const rawStreams: Array<Record<string, unknown>> = [];
  if (Array.isArray(watch.streams)) {
    for (const s of watch.streams) {
      if (s && typeof s === "object") rawStreams.push(s as Record<string, unknown>);
    }
  }
  if (Array.isArray(watch.sources)) {
    for (const s of watch.sources) {
      if (s && typeof s === "object") rawStreams.push(s as Record<string, unknown>);
    }
  }
  if (typeof watch.stream_url === "string") {
    rawStreams.unshift({
      url: watch.stream_url,
      type: "hls",
      server: watch.server || "default",
      headers: watch.headers,
    });
  }

  rawStreams.sort((a, b) => {
    const active =
      Number(b.isActive !== false) - Number(a.isActive !== false);
    if (active) return active;
    return Number(a.priority ?? 99) - Number(b.priority ?? 99);
  });

  const sources: Array<{ url: string; isM3U8: boolean; quality: string }> = [];
  for (const s of rawStreams) {
    const extracted =
      typeof s.extractedUrl === "string" ? s.extractedUrl : undefined;
    const url = extracted || (typeof s.url === "string" ? s.url : "");
    const type =
      (typeof s.extractedType === "string" && s.extractedType) ||
      (typeof s.type === "string" && s.type) ||
      undefined;
    if (!isPlayableUrl(url, type)) continue;
    const quality =
      (typeof s.quality === "string" && s.quality) ||
      (typeof s.server === "string" && s.server) ||
      type ||
      "default";
    const isM3U8 =
      (type || "").toLowerCase() === "hls" ||
      /\.m3u8(\?|$)/i.test(url) ||
      /playlist\.m3u8/i.test(url);
    sources.push({ url, isM3U8, quality });
  }

  const headers: Record<string, string> = { "User-Agent": AGENT };
  if (watch.headers && typeof watch.headers === "object") {
    for (const [k, v] of Object.entries(
      watch.headers as Record<string, unknown>,
    )) {
      if (typeof v === "string" && v) headers[k] = v;
    }
  }
  const top = rawStreams[0];
  if (top?.headers && typeof top.headers === "object") {
    for (const [k, v] of Object.entries(
      top.headers as Record<string, unknown>,
    )) {
      if (typeof v === "string" && v) headers[k] = v;
    }
  }
  if (typeof top?.referer === "string" && top.referer) {
    headers.Referer = top.referer;
  }
  if (!headers.Referer) headers.Referer = "https://kaido.to/";

  const subtitles: Array<{ lang: string; label: string; url: string }> = [];
  const pushSub = (s: Record<string, unknown>) => {
    const url = typeof s.url === "string" ? s.url : null;
    if (!url || !/^https?:\/\//i.test(url)) return;
    if (subtitles.some((x) => x.url === url)) return;
    subtitles.push({
      url,
      label:
        (typeof s.label === "string" && s.label) ||
        (typeof s.language === "string" && s.language) ||
        "Subtitle",
      lang:
        (typeof s.srclang === "string" && s.srclang) ||
        (typeof s.lang === "string" && s.lang) ||
        "en",
    });
  };
  if (Array.isArray(watch.subtitles)) {
    for (const s of watch.subtitles) {
      if (s && typeof s === "object") pushSub(s as Record<string, unknown>);
    }
  }
  for (const s of rawStreams) {
    if (Array.isArray(s.subtitles)) {
      for (const sub of s.subtitles) {
        if (sub && typeof sub === "object") {
          pushSub(sub as Record<string, unknown>);
        }
      }
    }
  }

  return { sources, headers, subtitles };
}

export async function anivexaListEpisodeNumbers(
  anilistId: string | number,
): Promise<Array<{ id: string; number: string }>> {
  const id = String(anilistId).replace(/[^\d]/g, "");
  if (!id) throw new Error("Invalid AniList id");

  const errors: string[] = [];
  for (const name of preferredProviders()) {
    try {
      const mod = await loadProvider(name);
      const data = await mod.getEpisodes(id);
      if (data?.error) {
        errors.push(`${name}: ${data.error}`);
        continue;
      }
      const sub = wholeEpisodes(data.episodes?.sub);
      const dub = wholeEpisodes(data.episodes?.dub);
      const byNumber = new Map<number, string>();
      for (const ep of [...sub, ...dub]) {
        if (!byNumber.has(ep.number)) {
          byNumber.set(
            ep.number,
            ep.id || `watch/${name}/${id}/sub/${name}-${ep.number}`,
          );
        }
      }
      if (!byNumber.size) {
        errors.push(`${name}: empty episode list`);
        continue;
      }
      console.info(`[anime] episodes via ${name} (${byNumber.size})`);
      return [...byNumber.entries()]
        .sort((a, b) => a[0] - b[0])
        .map(([number, eid]) => ({ id: eid, number: String(number) }));
    } catch (err) {
      errors.push(
        `${name}: ${err instanceof Error ? err.message : String(err)}`,
      );
    }
  }

  throw new Error(
    `No provider returned episodes for AniList ${id}. ${errors.slice(0, 4).join("; ")}`,
  );
}

export async function anivexaWatch(input: {
  anilistId: string | number;
  episode: string | number;
  mode: EpisodeMode;
}): Promise<AnivexaWatchResult> {
  const id = String(input.anilistId).replace(/[^\d]/g, "");
  const epNum = Number(input.episode);
  if (!id || !Number.isFinite(epNum) || epNum <= 0) {
    throw new Error("Invalid AniList id or episode");
  }

  const errors: string[] = [];
  for (const name of preferredProviders()) {
    try {
      const mod = await loadProvider(name);
      const path = watchPath(name, id, input.mode, epNum);
      const request = new Request(`http://anivexa.local${path}`, {
        method: "GET",
        headers: { Accept: "application/json", "User-Agent": AGENT },
      });
      const response = await mod.default.fetch(request);
      if (!response) {
        errors.push(`${name}: empty watch response`);
        continue;
      }
      const text = await response.text();
      let data: Record<string, unknown> = {};
      try {
        data = text ? (JSON.parse(text) as Record<string, unknown>) : {};
      } catch {
        errors.push(`${name}: non-JSON watch response`);
        continue;
      }
      if (!response.ok) {
        errors.push(
          `${name}: HTTP ${response.status}${data.error ? ` ${data.error}` : ""}`,
        );
        continue;
      }
      const parsed = collectPlayable(data);
      if (!parsed.sources.length) {
        errors.push(`${name}: no playable direct streams`);
        continue;
      }
      console.info(
        `[anime] stream via ${name} ep=${epNum} ${input.mode} (${parsed.sources.length} sources)`,
      );
      return {
        headers: parsed.headers,
        sources: parsed.sources,
        subtitles: parsed.subtitles,
        provider: name,
      };
    } catch (err) {
      errors.push(
        `${name}: ${err instanceof Error ? err.message : String(err)}`,
      );
    }
  }

  throw new Error(
    `No provider returned a stream for AniList ${id} ep ${epNum} (${input.mode}). ${errors.slice(0, 5).join("; ")}`,
  );
}
