import { isAtOrBelowBase } from "@/lib/cefr";
import type {
  LookupResult,
  MediaAsset,
  SyncEvent,
  UserRow,
  UserWordStatus,
  WordHighlight,
} from "@/lib/types";
import { query, queryOne } from "./pool";

export async function getUserByUsername(username: string): Promise<
  | (UserRow & { password_hash: string })
  | null
> {
  return queryOne<UserRow & { password_hash: string }>(
    `SELECT id, username, password_hash, base_level, created_at::text
     FROM users WHERE username = $1`,
    [username],
  );
}

export async function getUserById(id: number): Promise<UserRow | null> {
  return queryOne<UserRow>(
    `SELECT id, username, base_level, created_at::text
     FROM users WHERE id = $1`,
    [id],
  );
}

export async function ensureAdminUser(): Promise<UserRow> {
  const existing = await getUserByUsername("admin");
  if (existing) {
    return {
      id: existing.id,
      username: existing.username,
      base_level: existing.base_level,
      created_at: existing.created_at,
    };
  }
  // Should already exist from seed; create fallback without password if somehow missing
  const row = await queryOne<UserRow>(
    `INSERT INTO users (username, password_hash, base_level)
     VALUES ('admin', '$2b$10$pGZMf5yMMm227k8ZpWX.dOmMh6DVwy7WQLZUq0n28gWhaQzvCikwW', 'B1')
     ON CONFLICT (username) DO UPDATE SET username = EXCLUDED.username
     RETURNING id, username, base_level, created_at::text`,
  );
  if (!row) throw new Error("failed to ensure admin user");
  return row;
}

export async function setWordStatus(
  userId: number,
  lemma: string,
  status: UserWordStatus,
  ankiNoteId?: number | null,
): Promise<void> {
  await query(
    `INSERT INTO user_words(user_id, lemma, status, anki_note_id, updated_at)
     VALUES ($1, $2, $3, $4, NOW())
     ON CONFLICT (user_id, lemma) DO UPDATE SET
       status = EXCLUDED.status,
       anki_note_id = COALESCE(EXCLUDED.anki_note_id, user_words.anki_note_id),
       updated_at = NOW()`,
    [userId, lemma.toLowerCase(), status, ankiNoteId ?? null],
  );
}

export async function lookupLemmas(
  userId: number,
  lemmas: string[],
): Promise<Record<string, LookupResult>> {
  const user = await getUserById(userId);
  if (!user) throw new Error("user not found");

  const unique = [
    ...new Set(lemmas.map((l) => l.toLowerCase()).filter(Boolean)),
  ];
  const out: Record<string, LookupResult> = {};
  if (unique.length === 0) return out;

  const words = await query<{ lemma: string; cefr: string | null }>(
    `SELECT lemma, cefr FROM words WHERE lemma = ANY($1::text[])`,
    [unique],
  );
  const wordMap = new Map(words.map((w) => [w.lemma, w]));

  const userWords = await query<{
    lemma: string;
    status: UserWordStatus;
    anki_note_id: number | null;
    anki_interval: number | null;
  }>(
    `SELECT lemma, status, anki_note_id, anki_interval
     FROM user_words WHERE user_id = $1 AND lemma = ANY($2::text[])`,
    [userId, unique],
  );
  const uwMap = new Map(userWords.map((w) => [w.lemma, w]));

  for (const lemma of unique) {
    const word = wordMap.get(lemma);
    const uw = uwMap.get(lemma);

    let highlight: WordHighlight = "neutral";
    if (uw?.status === "ignored") highlight = "ignored";
    else if (uw?.status === "learning") highlight = "learning";
    else if (uw?.status === "known") highlight = "known";
    else if (word && isAtOrBelowBase(word.cefr, user.base_level)) {
      highlight = "auto-familiar";
    } else {
      highlight = "unknown";
    }

    out[lemma] = {
      lemma,
      cefr: word?.cefr ?? null,
      status: uw?.status ?? null,
      anki_note_id: uw?.anki_note_id ?? null,
      anki_interval: uw?.anki_interval ?? null,
      highlight,
    };
  }
  return out;
}

export async function insertMediaAsset(opts: {
  userId: number;
  title: string;
  videoPath: string;
  subtitlePath: string;
}): Promise<MediaAsset> {
  const row = await queryOne<MediaAsset>(
    `INSERT INTO media_assets (user_id, title, video_path, subtitle_path)
     VALUES ($1, $2, $3, $4)
     RETURNING id, user_id, title, video_path, subtitle_path, created_at::text`,
    [opts.userId, opts.title, opts.videoPath, opts.subtitlePath],
  );
  if (!row) throw new Error("failed to insert media asset");
  return row;
}

export async function listMediaAssets(userId: number): Promise<MediaAsset[]> {
  return query<MediaAsset>(
    `SELECT id, user_id, title, video_path, subtitle_path, created_at::text
     FROM media_assets WHERE user_id = $1 ORDER BY created_at DESC`,
    [userId],
  );
}

export async function getMediaAsset(
  id: number,
  userId?: number,
): Promise<MediaAsset | null> {
  if (userId != null) {
    return queryOne<MediaAsset>(
      `SELECT id, user_id, title, video_path, subtitle_path, created_at::text
       FROM media_assets WHERE id = $1 AND user_id = $2`,
      [id, userId],
    );
  }
  return queryOne<MediaAsset>(
    `SELECT id, user_id, title, video_path, subtitle_path, created_at::text
     FROM media_assets WHERE id = $1`,
    [id],
  );
}

export async function recordSyncEvent(opts: {
  kind: string;
  status: string;
  detail?: string;
}): Promise<SyncEvent> {
  const row = await queryOne<SyncEvent>(
    `INSERT INTO sync_events (kind, status, detail)
     VALUES ($1, $2, $3)
     RETURNING id, kind, status, detail, created_at::text`,
    [opts.kind, opts.status, opts.detail ?? null],
  );
  if (!row) throw new Error("failed to record sync event");
  return row;
}

export async function lastSyncEvent(
  kind = "anki-sync",
): Promise<SyncEvent | null> {
  return queryOne<SyncEvent>(
    `SELECT id, kind, status, detail, created_at::text
     FROM sync_events WHERE kind = $1
     ORDER BY created_at DESC LIMIT 1`,
    [kind],
  );
}
