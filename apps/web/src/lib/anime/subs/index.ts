import type { FetchedSubtitle } from "@/lib/anime/hianime";
import {
  parseAnilistSourceId,
  resolveAnimeExternalIds,
  resolveEpisodeNumbering,
} from "@/lib/anime/subs/ids";
import { resolveDubSubsProviders } from "@/lib/anime/subs/providers";
import type { DubSubsQuery } from "@/lib/anime/subs/types";
import {
  cleanShowQuery,
  episodePad,
  parseSeasonFromTitle,
} from "@/lib/anime/subs/util";

export type { DubSubsProvider, DubSubsQuery } from "@/lib/anime/subs/types";
export {
  ALL_DUB_SUBS_PROVIDERS,
  DEFAULT_DUB_SUBS_PROVIDER_IDS,
  resolveDubSubsProviders,
} from "@/lib/anime/subs/providers";
export { cleanShowQuery, parseSeasonFromTitle } from "@/lib/anime/subs/util";
export {
  parseAnilistSourceId,
  resolveAnimeExternalIds,
} from "@/lib/anime/subs/ids";

/**
 * Download English dialogue captions timed for the **dub** audio track.
 * Caller (`ensureModeSubtitles`) persists into Postgres; reuse DB rows first.
 *
 * Resolves AniList → IMDb/TVDB via ARM/ani.zip so providers can look up by id
 * instead of fuzzy title search. Providers run in order from
 * `resolveDubSubsProviders()` (SubVault → SubDL → OpenSubtitles by default).
 */
export async function fetchDubDialogueSubtitles(input: {
  title: string;
  episode: string;
  season?: number;
  /** AniList id / numeric source_id when known. */
  sourceId?: string;
}): Promise<FetchedSubtitle> {
  const absoluteEpisode = Number(input.episode);
  if (!Number.isFinite(absoluteEpisode) || absoluteEpisode <= 0) {
    throw new Error(`Bad episode number: ${input.episode}`);
  }

  const anilistId =
    (input.sourceId ? parseAnilistSourceId(input.sourceId) : null) ?? null;

  let season = input.season ?? parseSeasonFromTitle(input.title);
  let episode = absoluteEpisode;
  let imdbId: string | null = null;
  let tvdbId: string | null = null;
  let tmdbId: string | null = null;

  if (anilistId) {
    const [ids, numbering] = await Promise.all([
      resolveAnimeExternalIds(anilistId),
      resolveEpisodeNumbering(anilistId, absoluteEpisode),
    ]);
    if (ids?.imdbId) imdbId = ids.imdbId;
    if (ids?.tvdbId != null) tvdbId = String(ids.tvdbId);
    if (ids?.tmdbId != null) tmdbId = String(ids.tmdbId);
    if (numbering) {
      season = numbering.season;
      episode = numbering.episode;
    } else if (input.season == null && ids?.defaultSeason != null) {
      season = ids.defaultSeason;
    }
  }

  const query: DubSubsQuery = {
    title: input.title,
    query: cleanShowQuery(input.title),
    season,
    episode,
    anilistId,
    imdbId,
    tvdbId,
    tmdbId,
  };

  const providers = resolveDubSubsProviders();
  const errors: string[] = [];

  for (const provider of providers) {
    if (provider.isAvailable && !provider.isAvailable(query)) {
      errors.push(`${provider.id}: skipped (not available)`);
      continue;
    }
    try {
      const result = await provider.fetch(query);
      console.info(
        `[dub-subs] ${query.query} S${episodePad(season)}E${episodePad(episode)} ← ${provider.id}` +
          (imdbId || tvdbId
            ? ` (imdb=${imdbId || "-"} tvdb=${tvdbId || "-"})`
            : ""),
      );
      return result;
    } catch (err) {
      errors.push(
        `${provider.id}: ${err instanceof Error ? err.message : String(err)}`,
      );
    }
  }

  throw new Error(
    `No dub-synced English dialogue subtitles for ${query.query} S${episodePad(season)}E${episodePad(episode)}. ${errors.join(" | ")}`,
  );
}
