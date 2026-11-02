import { getPool } from "@/lib/db/pool";

export type EpisodeMode = "sub" | "dub";
export type EpisodeStatus = "queued" | "downloading" | "ready" | "error";
export type SubSourceKind = "stream" | "upload" | "external";

export type AnimeEpisodeFile = {
  id: number;
  source_id: string;
  title: string;
  episode: string;
  mode: EpisodeMode;
  status: EpisodeStatus;
  video_path: string | null;
  bytes: string | null;
  error: string | null;
  last_used_at: Date;
  created_at: Date;
};

export type AnimeSubtitleFile = {
  id: number;
  episode_file_id: number | null;
  source_id: string;
  title: string;
  episode: string;
  lang: string;
  label: string;
  source_kind: SubSourceKind;
  content: string;
  last_used_at: Date;
  created_at: Date;
};

export async function upsertEpisodeQueued(input: {
  sourceId: string;
  title: string;
  episode: string;
  mode: EpisodeMode;
}): Promise<AnimeEpisodeFile> {
  const pool = getPool();
  const { rows } = await pool.query<AnimeEpisodeFile>(
    `INSERT INTO anime_episode_files
       (source_id, title, episode, mode, status, last_used_at)
     VALUES ($1, $2, $3, $4, 'queued', NOW())
     ON CONFLICT (source_id, episode, mode) DO UPDATE SET
       title = EXCLUDED.title,
       status = CASE
         WHEN anime_episode_files.status = 'ready' THEN anime_episode_files.status
         WHEN anime_episode_files.status = 'downloading' THEN anime_episode_files.status
         ELSE 'queued'
       END,
       error = CASE
         WHEN anime_episode_files.status IN ('ready', 'downloading')
           THEN anime_episode_files.error
         ELSE NULL
       END,
       last_used_at = NOW()
     RETURNING *`,
    [input.sourceId, input.title, input.episode, input.mode],
  );
  return rows[0];
}

export async function getEpisodeFile(
  id: number,
): Promise<AnimeEpisodeFile | null> {
  const pool = getPool();
  const { rows } = await pool.query<AnimeEpisodeFile>(
    `SELECT * FROM anime_episode_files WHERE id = $1`,
    [id],
  );
  return rows[0] ?? null;
}

export async function findEpisodeFile(input: {
  sourceId: string;
  episode: string;
  mode: EpisodeMode;
}): Promise<AnimeEpisodeFile | null> {
  const pool = getPool();
  const { rows } = await pool.query<AnimeEpisodeFile>(
    `SELECT * FROM anime_episode_files
     WHERE source_id = $1 AND episode = $2 AND mode = $3`,
    [input.sourceId, input.episode, input.mode],
  );
  return rows[0] ?? null;
}

export async function listEpisodeFiles(): Promise<AnimeEpisodeFile[]> {
  const pool = getPool();
  const { rows } = await pool.query<AnimeEpisodeFile>(
    `SELECT * FROM anime_episode_files
     ORDER BY last_used_at DESC
     LIMIT 100`,
  );
  return rows;
}

export async function setEpisodeStatus(
  id: number,
  patch: {
    status: EpisodeStatus;
    videoPath?: string | null;
    bytes?: number | null;
    error?: string | null;
    clearFile?: boolean;
  },
): Promise<AnimeEpisodeFile> {
  const pool = getPool();
  const clear = patch.clearFile === true;
  const { rows } = await pool.query<AnimeEpisodeFile>(
    `UPDATE anime_episode_files SET
       status = $2,
       video_path = CASE WHEN $6 THEN $3 ELSE COALESCE($3, video_path) END,
       bytes = CASE WHEN $6 THEN $4 ELSE COALESCE($4, bytes) END,
       error = $5,
       last_used_at = NOW()
     WHERE id = $1
     RETURNING *`,
    [
      id,
      patch.status,
      patch.videoPath ?? null,
      patch.bytes ?? null,
      patch.error ?? null,
      clear,
    ],
  );
  return rows[0];
}

export async function touchEpisodeFile(id: number): Promise<void> {
  const pool = getPool();
  await pool.query(
    `UPDATE anime_episode_files SET last_used_at = NOW() WHERE id = $1`,
    [id],
  );
}

export async function deleteEpisodeFile(id: number): Promise<AnimeEpisodeFile | null> {
  const pool = getPool();
  const { rows } = await pool.query<AnimeEpisodeFile>(
    `DELETE FROM anime_episode_files WHERE id = $1 RETURNING *`,
    [id],
  );
  return rows[0] ?? null;
}

export async function listExpiredEpisodeFiles(
  olderThan: Date,
): Promise<AnimeEpisodeFile[]> {
  const pool = getPool();
  const { rows } = await pool.query<AnimeEpisodeFile>(
    `SELECT * FROM anime_episode_files
     WHERE last_used_at < $1
       AND status <> 'downloading'`,
    [olderThan],
  );
  return rows;
}

export async function insertSubtitle(input: {
  episodeFileId?: number | null;
  sourceId: string;
  title: string;
  episode: string;
  lang?: string;
  label: string;
  sourceKind: SubSourceKind;
  content: string;
}): Promise<AnimeSubtitleFile> {
  const pool = getPool();
  const { rows } = await pool.query<AnimeSubtitleFile>(
    `INSERT INTO anime_subtitle_files
       (episode_file_id, source_id, title, episode, lang, label, source_kind, content, last_used_at)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8, NOW())
     RETURNING *`,
    [
      input.episodeFileId ?? null,
      input.sourceId,
      input.title,
      input.episode,
      input.lang ?? "en",
      input.label,
      input.sourceKind,
      input.content,
    ],
  );
  return rows[0];
}

export async function listSubtitleMeta(input: {
  sourceId: string;
  episode: string;
}): Promise<Omit<AnimeSubtitleFile, "content">[]> {
  const pool = getPool();
  const { rows } = await pool.query(
    `SELECT id, episode_file_id, source_id, title, episode, lang, label, source_kind,
            last_used_at, created_at
     FROM anime_subtitle_files
     WHERE source_id = $1 AND episode = $2
     ORDER BY created_at DESC`,
    [input.sourceId, input.episode],
  );
  return rows;
}

export async function getSubtitle(
  id: number,
): Promise<AnimeSubtitleFile | null> {
  const pool = getPool();
  const { rows } = await pool.query<AnimeSubtitleFile>(
    `SELECT * FROM anime_subtitle_files WHERE id = $1`,
    [id],
  );
  return rows[0] ?? null;
}

export async function touchSubtitle(id: number): Promise<void> {
  const pool = getPool();
  await pool.query(
    `UPDATE anime_subtitle_files SET last_used_at = NOW() WHERE id = $1`,
    [id],
  );
}

export async function deleteExpiredSubtitles(olderThan: Date): Promise<number> {
  const pool = getPool();
  const { rowCount } = await pool.query(
    `DELETE FROM anime_subtitle_files
     WHERE last_used_at < $1
       AND episode_file_id IS NULL`,
    [olderThan],
  );
  return rowCount ?? 0;
}
