import { SeasonWatchChrome } from "@/components/season-watch-chrome";
import { anilistMedia, pickAnilistTitle } from "@/lib/anime/anilist";
import { listEpisodesWithCache } from "@/lib/anime/episodes";
import { fallbackAnimeTitle } from "@/lib/anime/title";

type Props = {
  children: React.ReactNode;
  params: Promise<{ season: string }>;
};

export default async function AnimeSeasonLayout({ children, params }: Props) {
  const { season } = await params;
  const seasonId = decodeURIComponent(season);

  const [media, episodes] = await Promise.all([
    anilistMedia(seasonId).catch(() => null),
    listEpisodesWithCache(seasonId).catch(
      () => [] as Awaited<ReturnType<typeof listEpisodesWithCache>>,
    ),
  ]);

  const title = media ? pickAnilistTitle(media) : fallbackAnimeTitle(seasonId);

  return (
    <SeasonWatchChrome seasonId={seasonId} title={title} episodes={episodes}>
      {children}
    </SeasonWatchChrome>
  );
}
