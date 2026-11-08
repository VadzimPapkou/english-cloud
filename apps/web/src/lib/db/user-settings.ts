import { getPool } from "./pool";
import { withSchemaRetry } from "./ensure-schema";
import type { CefrLevel } from "../cefr";
import {
  DEFAULT_DICTIONARY_SOURCE,
  isDictionarySource,
} from "../dictionary-source";
import { normalizeFdIgnoredTags } from "../fd-ignored-tags";
import type { UserRow } from "../types";

export async function updateUserBaseLevel(
  userId: number,
  baseLevel: CefrLevel,
): Promise<UserRow | null> {
  return withSchemaRetry(async () => {
    const r = await getPool().query(
      `UPDATE users
       SET base_level = $2
       WHERE id = $1
       RETURNING id, username, base_level, anki_deck, anki_dictionary_source, fd_ignored_tags, created_at::text`,
      [userId, baseLevel],
    );
    const row = r.rows[0];
    if (!row) return null;
    return {
      id: row.id,
      username: row.username,
      base_level: row.base_level as CefrLevel,
      anki_deck: (row.anki_deck as string | null) ?? null,
      anki_dictionary_source: isDictionarySource(row.anki_dictionary_source)
        ? row.anki_dictionary_source
        : DEFAULT_DICTIONARY_SOURCE,
      fd_ignored_tags: normalizeFdIgnoredTags(row.fd_ignored_tags),
      created_at: row.created_at,
    };
  });
}
