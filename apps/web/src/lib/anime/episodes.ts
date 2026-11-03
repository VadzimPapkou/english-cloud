import { providerEpisodes } from "@/lib/anime/provider";
import { findEpisodeFile } from "@/lib/anime/db";

export type EpisodeCacheRef = {
  id: number;
  status: string;
};

export type EpisodeWithCache = {
  id: string;
  number: string;
  cache: {
    sub: EpisodeCacheRef | null;
    dub: EpisodeCacheRef | null;
  };
};

export async function listEpisodesWithCache(
  sourceId: string,
): Promise<EpisodeWithCache[]> {
  const episodes = await providerEpisodes(sourceId);
  return Promise.all(
    episodes.map(async (ep) => {
      const [sub, dub] = await Promise.all([
        findEpisodeFile({ sourceId, episode: ep.number, mode: "sub" }),
        findEpisodeFile({ sourceId, episode: ep.number, mode: "dub" }),
      ]);
      return {
        ...ep,
        cache: {
          sub: sub ? { id: sub.id, status: sub.status } : null,
          dub: dub ? { id: dub.id, status: dub.status } : null,
        },
      };
    }),
  );
}
