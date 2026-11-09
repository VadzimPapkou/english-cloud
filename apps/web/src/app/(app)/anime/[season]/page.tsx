import { redirect } from "next/navigation";
import { listEpisodesWithCache } from "@/lib/anime/episodes";

type Props = {
  params: Promise<{ season: string }>;
};

/** Old season URLs redirect straight to the first episode. */
export default async function AnimeSeasonRedirect({ params }: Props) {
  const { season } = await params;
  const seasonId = decodeURIComponent(season);

  let first = "1";
  try {
    const episodes = await listEpisodesWithCache(seasonId);
    if (episodes[0]?.number) first = episodes[0].number;
  } catch {
    /* fall back to episode 1 */
  }

  redirect(
    `/anime/${encodeURIComponent(seasonId)}/${encodeURIComponent(first)}`,
  );
}
