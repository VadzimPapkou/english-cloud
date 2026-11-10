import { Suspense } from "react";
import { SeasonWatchChrome } from "@/components/season-watch-chrome";
import { WatchPageSkeleton } from "@/components/page-skeletons";
import { anilistMedia, pickAnilistTitle } from "@/lib/anime/anilist";
import { listEpisodesWithCache } from "@/lib/anime/episodes";
import { fallbackAnimeTitle } from "@/lib/anime/title";

type Props = {
  children: React.ReactNode;
  params: Promise<{ season: string }>;
};

/**
 * Sync shell so navigation can paint a skeleton immediately.
 * Async season data (title + episodes) suspends inside Suspense —
 * otherwise the layout blocks [episode]/loading.tsx from showing.
 */
export default function AnimeSeasonLayout({ children, params }: Props) {
  return (
    <Suspense fallback={<WatchPageSkeleton />}>
      <SeasonWatchShell params={params}>{children}</SeasonWatchShell>
    </Suspense>
  );
}

async function SeasonWatchShell({
  children,
  params,
}: {
  children: React.ReactNode;
  params: Promise<{ season: string }>;
}) {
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
