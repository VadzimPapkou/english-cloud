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

export function isStreamMarker(videoPath: string | null | undefined): boolean {
  return typeof videoPath === "string" && videoPath.startsWith("hls:");
}

export async function resolvePlayback(input: {
  sourceId: string;
  episode: string;
  mode: EpisodeMode;
}): Promise<ResolvedPlayback> {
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

  return {
    masterUrl: best.url,
    referer,
    headers: sources.headers,
    isM3U8: best.isM3U8,
    quality: best.quality,
    sources,
    resolvedAt: Date.now(),
  };
}
