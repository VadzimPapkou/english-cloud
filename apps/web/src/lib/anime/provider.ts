/**
 * Anime provider facade.
 *
 * Catalog / search → AniList GraphQL
 * Episodes / streams → in-process providers (vendored Anivexa), tried in order
 * Legacy HiAnime/Zoko only for old non-numeric sourceId rows
 */

import {
  anilistMedia,
  anilistSearch,
  type AnimeSearchHit,
} from "@/lib/anime/anilist";
import {
  anivexaListEpisodeNumbers,
  anivexaWatch,
} from "@/lib/anime/anivexa";
import {
  fetchZokoEpisodeStream,
  listEpisodes as hianimeListEpisodes,
  type AnimeEpisode,
  type EpisodeMode,
} from "@/lib/anime/hianime";

export type { AnimeEpisode, AnimeSearchHit, EpisodeMode };

export type StreamSource = {
  url: string;
  isM3U8: boolean;
  quality: string;
};

export type StreamSubtitle = {
  lang: string;
  label: string;
  url: string;
};

/** Consumet-compatible episode sources payload. */
export type EpisodeSources = {
  headers: Record<string, string>;
  sources: StreamSource[];
  subtitles: StreamSubtitle[];
  provider: string;
};

function consumetBase(): string | null {
  const raw = process.env.CONSUMET_API_BASE?.trim();
  if (!raw) return null;
  return raw.replace(/\/+$/, "");
}

function isAnilistId(sourceId: string): boolean {
  return /^\d+$/.test(sourceId.trim());
}

async function fromConsumetApi(input: {
  sourceId: string;
  episode: string;
  mode: EpisodeMode;
}): Promise<EpisodeSources> {
  const base = consumetBase();
  if (!base) throw new Error("CONSUMET_API_BASE not set");

  const episodeId = `${input.sourceId}-episode-${input.episode}`;
  const provider = process.env.CONSUMET_PROVIDER?.trim() || "gogoanime";
  const url = `${base}/anime/${provider}/watch/${encodeURIComponent(episodeId)}`;
  const res = await fetch(url, { signal: AbortSignal.timeout(25_000) });
  if (!res.ok) {
    throw new Error(`Consumet watch failed: HTTP ${res.status}`);
  }
  const data = (await res.json()) as {
    headers?: Record<string, string>;
    sources?: Array<{ url?: string; isM3U8?: boolean; quality?: string }>;
    subtitles?: Array<{ lang?: string; url?: string; label?: string }>;
  };
  const sources = (data.sources || [])
    .filter((s) => typeof s.url === "string" && s.url.length > 0)
    .map((s) => ({
      url: s.url!,
      isM3U8: Boolean(s.isM3U8 ?? /\.m3u8(\?|$)/i.test(s.url!)),
      quality: s.quality || "default",
    }));
  if (!sources.length) throw new Error("Consumet returned no sources");

  return {
    headers: data.headers || {},
    sources,
    subtitles: (data.subtitles || [])
      .filter((s) => typeof s.url === "string")
      .map((s) => ({
        lang: s.lang || "en",
        label: s.label || s.lang || "Subtitle",
        url: s.url!,
      })),
    provider: "consumet",
  };
}

export async function providerSearch(query: string): Promise<AnimeSearchHit[]> {
  return anilistSearch(query);
}

export async function providerEpisodes(
  sourceId: string,
): Promise<AnimeEpisode[]> {
  if (isAnilistId(sourceId)) {
    try {
      return await anivexaListEpisodeNumbers(sourceId);
    } catch (err) {
      console.warn(
        "[anime] stream providers failed for episodes, falling back to AniList count:",
        err instanceof Error ? err.message : err,
      );
      const media = await anilistMedia(sourceId);
      const count = media?.episodes;
      if (count && count > 0) {
        return Array.from({ length: count }, (_, i) => ({
          id: `anilist:${sourceId}:${i + 1}`,
          number: String(i + 1),
        }));
      }
      throw err;
    }
  }

  return hianimeListEpisodes(sourceId);
}

/**
 * Resolve HLS/mp4 sources for an episode.
 * AniList ids → try stream providers in order.
 * Legacy HiAnime slugs → ZokoAnime (optional Consumet first).
 */
export async function resolveEpisodeSources(input: {
  sourceId: string;
  episode: string;
  mode: EpisodeMode;
}): Promise<EpisodeSources> {
  if (isAnilistId(input.sourceId)) {
    const watch = await anivexaWatch({
      anilistId: input.sourceId,
      episode: input.episode,
      mode: input.mode,
    });
    return {
      headers: watch.headers,
      sources: watch.sources,
      subtitles: watch.subtitles,
      provider: watch.provider,
    };
  }

  if (consumetBase()) {
    try {
      return await fromConsumetApi(input);
    } catch (err) {
      console.warn(
        "[anime] CONSUMET_API_BASE failed, falling back to ZokoAnime:",
        err instanceof Error ? err.message : err,
      );
    }
  }
  return fetchZokoEpisodeStream(input);
}

export function pickBestSource(sources: StreamSource[]): StreamSource {
  const rank = (q: string) => {
    const m = q.match(/(\d{3,4})p/i);
    if (m) return Number(m[1]);
    if (/auto|default|hls/i.test(q)) return 1;
    return 0;
  };
  return [...sources].sort((a, b) => rank(b.quality) - rank(a.quality))[0]!;
}
