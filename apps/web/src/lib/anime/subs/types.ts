import type { FetchedSubtitle } from "@/lib/anime/hianime";

/** Normalized episode lookup shared by every dub-caption provider. */
export type DubSubsQuery = {
  /** Original anime title from HiAnime / UI. */
  title: string;
  /** Clean show name for search APIs. */
  query: string;
  season: number;
  episode: number;
};

export type DubSubsProvider = {
  /** Stable id → anime_subtitle_providers.id / DUB_SUBS_PROVIDERS env. */
  id: string;
  /**
   * Return false to skip quietly (missing API key, no video yet, etc.).
   * Defaults to always available.
   */
  isAvailable?: (query: DubSubsQuery) => boolean;
  fetch: (query: DubSubsQuery) => Promise<FetchedSubtitle>;
};

export type { FetchedSubtitle };
