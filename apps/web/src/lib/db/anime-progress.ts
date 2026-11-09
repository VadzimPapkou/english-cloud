import { getPool } from "./pool";

export type UserAnimeProgressRow = {
  user_id: number;
  source_id: string;
  title: string;
  cover_image: string | null;
  last_episode: string;
  last_mode: "sub" | "dub";
  updated_at: string;
};

export type UpsertAnimeProgressInput = {
  userId: number;
  sourceId: string;
  title: string;
  coverImage?: string | null;
  lastEpisode: string;
  lastMode: "sub" | "dub";
};

export async function listUserAnimeProgress(
  userId: number,
): Promise<UserAnimeProgressRow[]> {
  const r = await getPool().query<UserAnimeProgressRow>(
    `SELECT user_id, source_id, title, cover_image, last_episode, last_mode,
            updated_at::text
     FROM user_anime_progress
     WHERE user_id = $1
     ORDER BY updated_at DESC`,
    [userId],
  );
  return r.rows;
}

export async function getUserAnimeProgress(
  userId: number,
  sourceId: string,
): Promise<UserAnimeProgressRow | null> {
  const r = await getPool().query<UserAnimeProgressRow>(
    `SELECT user_id, source_id, title, cover_image, last_episode, last_mode,
            updated_at::text
     FROM user_anime_progress
     WHERE user_id = $1 AND source_id = $2
     LIMIT 1`,
    [userId, sourceId],
  );
  return r.rows[0] ?? null;
}

export async function upsertUserAnimeProgress(
  input: UpsertAnimeProgressInput,
): Promise<UserAnimeProgressRow> {
  const cover = input.coverImage?.trim() || null;
  const r = await getPool().query<UserAnimeProgressRow>(
    `INSERT INTO user_anime_progress
       (user_id, source_id, title, cover_image, last_episode, last_mode, updated_at)
     VALUES ($1, $2, $3, $4, $5, $6, NOW())
     ON CONFLICT (user_id, source_id) DO UPDATE SET
       title = EXCLUDED.title,
       cover_image = COALESCE(EXCLUDED.cover_image, user_anime_progress.cover_image),
       last_episode = EXCLUDED.last_episode,
       last_mode = EXCLUDED.last_mode,
       updated_at = NOW()
     RETURNING user_id, source_id, title, cover_image, last_episode, last_mode,
               updated_at::text`,
    [
      input.userId,
      input.sourceId,
      input.title,
      cover,
      input.lastEpisode,
      input.lastMode,
    ],
  );
  return r.rows[0]!;
}
