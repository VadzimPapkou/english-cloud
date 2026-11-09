import { EpisodeWatch } from "@/components/episode-watch";
import { requireUser } from "@/lib/auth";
import { resolveAnimeTitle } from "@/lib/anime/title";
import { getUserAnimeProgress } from "@/lib/db/anime-progress";

type Props = {
  params: Promise<{ season: string; episode: string }>;
};

export default async function AnimeEpisodePage({ params }: Props) {
  const { season, episode } = await params;
  const seasonId = decodeURIComponent(season);
  const ep = decodeURIComponent(episode);

  const [title, user] = await Promise.all([
    resolveAnimeTitle(seasonId),
    requireUser(),
  ]);

  let mode: "sub" | "dub" = "dub";
  if (user) {
    try {
      const progress = await getUserAnimeProgress(user.id, seasonId);
      if (progress?.last_mode === "sub" || progress?.last_mode === "dub") {
        mode = progress.last_mode;
      }
    } catch {
      // Progress is optional — default dub.
    }
  }

  return (
    <EpisodeWatch
      seasonId={seasonId}
      episode={ep}
      title={title}
      mode={mode}
    />
  );
}
