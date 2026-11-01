import { getPool } from "./pool";
import type { MediaAsset } from "../types";

export async function listMedia(userId: number): Promise<MediaAsset[]> {
  const r = await getPool().query(
    `SELECT id, user_id, title, video_path, subtitle_path, created_at::text
     FROM media_assets WHERE user_id = $1 ORDER BY id DESC`,
    [userId],
  );
  return r.rows;
}

export async function getMedia(id: number, userId: number): Promise<MediaAsset | null> {
  const r = await getPool().query(
    `SELECT id, user_id, title, video_path, subtitle_path, created_at::text
     FROM media_assets WHERE id = $1 AND user_id = $2`,
    [id, userId],
  );
  return r.rows[0] ?? null;
}

export async function createMedia(input: {
  userId: number;
  title: string;
  videoPath: string;
  subtitlePath: string;
}): Promise<MediaAsset> {
  const r = await getPool().query(
    `INSERT INTO media_assets(user_id, title, video_path, subtitle_path)
     VALUES ($1, $2, $3, $4)
     RETURNING id, user_id, title, video_path, subtitle_path, created_at::text`,
    [input.userId, input.title, input.videoPath, input.subtitlePath],
  );
  return r.rows[0];
}
