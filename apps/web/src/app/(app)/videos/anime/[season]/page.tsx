import { redirect } from "next/navigation";
import { listEpisodesWithCache } from "@/lib/anime/episodes";
import { fallbackAnimeTitle } from "@/lib/anime/title";

type Props = {
  params: Promise<{ season: string }>;
  searchParams: Promise<{ title?: string; mode?: string }>;
};

/** Old season URLs redirect straight to the first episode. */
export default async function AnimeSeasonRedirect({
  params,
  searchParams,
}: Props) {
  const { season } = await params;
  const sp = await searchParams;
  const seasonId = decodeURIComponent(season);
  const title = sp.title?.trim() || fallbackAnimeTitle(seasonId);
  const mode = sp.mode === "sub" ? "sub" : "dub";

  let first = "1";
  try {
    const episodes = await listEpisodesWithCache(seasonId);
    if (episodes[0]?.number) first = episodes[0].number;
  } catch {
    /* fall back to episode 1 */
  }

  const q = new URLSearchParams({ title, mode });
  redirect(
    `/videos/anime/${encodeURIComponent(seasonId)}/${encodeURIComponent(first)}?${q}`,
  );
}
