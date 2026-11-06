import { EpisodeWatch } from "@/components/episode-watch";
import { listEpisodesWithCache } from "@/lib/anime/episodes";
import { fallbackAnimeTitle } from "@/lib/anime/title";

type Props = {
  params: Promise<{ season: string; episode: string }>;
  searchParams: Promise<{ title?: string; mode?: string }>;
};

export default async function AnimeEpisodePage({
  params,
  searchParams,
}: Props) {
  const { season, episode } = await params;
  const sp = await searchParams;
  const seasonId = decodeURIComponent(season);
  const ep = decodeURIComponent(episode);
  const title = sp.title?.trim() || fallbackAnimeTitle(seasonId);
  const mode = sp.mode === "sub" ? "sub" : "dub";

  let episodes: Awaited<ReturnType<typeof listEpisodesWithCache>> = [];
  try {
    episodes = await listEpisodesWithCache(seasonId);
  } catch {
    episodes = [];
  }

  return (
    <EpisodeWatch
      key={`${seasonId}:${ep}:${mode}`}
      seasonId={seasonId}
      episode={ep}
      title={title}
      mode={mode}
      episodes={episodes}
    />
  );
}
