import fs from "fs";
import {
  deleteEpisodeFile,
  listExpiredEpisodeFiles,
} from "@/lib/anime/db";
import { animeCacheTtlMs } from "@/lib/anime/paths";
import { isStreamMarker } from "@/lib/anime/stream-resolve";

declare global {
  // eslint-disable-next-line no-var
  var __animeSweepAt: number | undefined;
}

export type SweepResult = {
  removedEpisodes: number;
  /** Always 0 — subtitle rows persist indefinitely. */
  removedSubtitles: number;
  ttlHours: number;
};

export async function sweepAnimeCache(force = false): Promise<SweepResult> {
  const now = Date.now();
  if (!force && global.__animeSweepAt && now - global.__animeSweepAt < 60_000) {
    return {
      removedEpisodes: 0,
      removedSubtitles: 0,
      ttlHours: animeCacheTtlMs() / 3_600_000,
    };
  }
  global.__animeSweepAt = now;

  const cutoff = new Date(now - animeCacheTtlMs());
  const expired = await listExpiredEpisodeFiles(cutoff);
  let removedEpisodes = 0;
  for (const row of expired) {
    // Clean leftover local mp4s from the old ani-cli cache era.
    if (row.video_path && !isStreamMarker(row.video_path)) {
      try {
        if (fs.existsSync(row.video_path)) fs.unlinkSync(row.video_path);
        const vtt = row.video_path.replace(/\.mp4$/i, ".vtt");
        if (fs.existsSync(vtt)) fs.unlinkSync(vtt);
      } catch {
        /* ignore fs errors */
      }
    }
    // ON DELETE SET NULL keeps anime_subtitle_files rows.
    await deleteEpisodeFile(row.id);
    removedEpisodes += 1;
  }
  return {
    removedEpisodes,
    removedSubtitles: 0,
    ttlHours: animeCacheTtlMs() / 3_600_000,
  };
}
