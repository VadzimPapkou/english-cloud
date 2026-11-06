import {
  pickBestSource,
  resolveEpisodeSources,
  type EpisodeSources,
} from "@/lib/anime/provider";
import type { EpisodeMode } from "@/lib/anime/db";

export const STREAM_MARKER = "hls:proxy";

export type ResolvedPlayback = {
  masterUrl: string;
  referer: string;
  headers: Record<string, string>;
  isM3U8: boolean;
  quality: string;
  sources: EpisodeSources;
  resolvedAt: number;
};

declare global {
  // eslint-disable-next-line no-var
  var __animeResolvedStreams: Map<string, ResolvedPlayback> | undefined;
}

const RESOLVE_TTL_MS = 5 * 60 * 1000;

function store(): Map<string, ResolvedPlayback> {
  if (!global.__animeResolvedStreams) {
    global.__animeResolvedStreams = new Map();
  }
  return global.__animeResolvedStreams;
}

function cacheKey(input: {
  sourceId: string;
  episode: string;
  mode: EpisodeMode;
}): string {
  return `${input.sourceId}|${input.episode}|${input.mode}`;
}

export function isStreamMarker(videoPath: string | null | undefined): boolean {
  return typeof videoPath === "string" && videoPath.startsWith("hls:");
}

export async function resolvePlayback(input: {
  sourceId: string;
  episode: string;
  mode: EpisodeMode;
  force?: boolean;
}): Promise<ResolvedPlayback> {
  const key = cacheKey(input);
  const map = store();
  if (!input.force) {
    const hit = map.get(key);
    if (hit && Date.now() - hit.resolvedAt < RESOLVE_TTL_MS) return hit;
  }

  const sources = await resolveEpisodeSources({
    sourceId: input.sourceId,
    episode: input.episode,
    mode: input.mode,
  });
  const best = pickBestSource(sources.sources);
  const referer =
    sources.headers.Referer ||
    sources.headers.referer ||
    (sources.provider === "zokoanime" || sources.provider === "consumet"
      ? "https://zokoanime.video/"
      : "https://kaido.to/");

  const resolved: ResolvedPlayback = {
    masterUrl: best.url,
    referer,
    headers: sources.headers,
    isM3U8: best.isM3U8,
    quality: best.quality,
    sources,
    resolvedAt: Date.now(),
  };
  map.set(key, resolved);
  return resolved;
}
