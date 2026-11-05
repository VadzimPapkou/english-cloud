import type { FetchedSubtitle } from "@/lib/anime/hianime";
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

/**
 * Download English dialogue captions timed for the **dub** audio track.
 * Caller (`ensureModeSubtitles`) persists into Postgres; reuse DB rows first.
 *
 * Providers run in order from `resolveDubSubsProviders()` (SubDL →
 * OpenSubtitles by default). On failure the next provider is tried. Override
 * with `DUB_SUBS_PROVIDERS=subdl,opensubtitles`.
 */
export async function fetchDubDialogueSubtitles(input: {
  title: string;
  episode: string;
  season?: number;
}): Promise<FetchedSubtitle> {
  const season = input.season ?? parseSeasonFromTitle(input.title);
  const episode = Number(input.episode);
  if (!Number.isFinite(episode) || episode <= 0) {
    throw new Error(`Bad episode number: ${input.episode}`);
  }

  const query: DubSubsQuery = {
    title: input.title,
    query: cleanShowQuery(input.title),
    season,
    episode,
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
        `[dub-subs] ${query.query} S${episodePad(season)}E${episodePad(episode)} ← ${provider.id}`,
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
