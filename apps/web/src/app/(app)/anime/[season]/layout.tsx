import { Suspense } from "react";
import { SeasonWatchChrome } from "@/components/season-watch-chrome";
import { listEpisodesWithCache } from "@/lib/anime/episodes";

type Props = {
  children: React.ReactNode;
  params: Promise<{ season: string }>;
};

export default async function AnimeSeasonLayout({ children, params }: Props) {
  const { season } = await params;
  const seasonId = decodeURIComponent(season);

  let episodes: Awaited<ReturnType<typeof listEpisodesWithCache>> = [];
  try {
    episodes = await listEpisodesWithCache(seasonId);
  } catch {
    episodes = [];
  }

  return (
    <Suspense fallback={children}>
      <SeasonWatchChrome seasonId={seasonId} episodes={episodes}>
        {children}
      </SeasonWatchChrome>
    </Suspense>
  );
}
