import { SeasonEpisodes } from "@/components/season-episodes";
import { fallbackAnimeTitle } from "@/lib/anime/title";

type Props = {
  params: Promise<{ season: string }>;
  searchParams: Promise<{ title?: string }>;
};

export default async function AnimeSeasonPage({
  params,
  searchParams,
}: Props) {
  const { season } = await params;
  const sp = await searchParams;
  const seasonId = decodeURIComponent(season);
  const title = sp.title?.trim() || fallbackAnimeTitle(seasonId);

  return <SeasonEpisodes seasonId={seasonId} title={title} />;
}
