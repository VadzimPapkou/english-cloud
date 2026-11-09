import bcrypt from "bcryptjs";
import { normalizeAppLocale, type AppLocale } from "@/i18n/config";
import { getPool } from "./pool";
import { withSchemaRetry } from "./ensure-schema";
import type { CefrLevel } from "../cefr";
import {
  DEFAULT_DICTIONARY_SOURCE,
  isDictionarySource,
  type DictionarySource,
} from "../dictionary-source";
import { normalizeFdIgnoredTags } from "../fd-ignored-tags";
import type { UserRow } from "../types";

function mapUserRow(row: Record<string, unknown>): UserRow {
  const source = row.anki_dictionary_source;
  return {
    id: row.id as number,
    username: row.username as string,
    base_level: row.base_level as CefrLevel,
    anki_deck: (row.anki_deck as string | null) ?? null,
    anki_dictionary_source: isDictionarySource(source)
      ? source
      : DEFAULT_DICTIONARY_SOURCE,
    fd_ignored_tags: normalizeFdIgnoredTags(row.fd_ignored_tags),
    ui_locale: normalizeAppLocale(row.ui_locale),
    created_at: row.created_at as string,
  };
}

const USER_SELECT = `id, username, base_level, anki_deck, anki_dictionary_source, fd_ignored_tags, ui_locale, created_at::text`;

export async function findUserByUsername(
  username: string,
): Promise<(UserRow & { password_hash: string }) | null> {
  return withSchemaRetry(async () => {
    const r = await getPool().query(
      `SELECT ${USER_SELECT}, password_hash
       FROM users WHERE username = $1`,
      [username],
    );
    const row = r.rows[0];
    if (!row) return null;
    return { ...mapUserRow(row), password_hash: row.password_hash as string };
  });
}

export async function getUser(id: number): Promise<UserRow | null> {
  return withSchemaRetry(async () => {
    const r = await getPool().query(
      `SELECT ${USER_SELECT} FROM users WHERE id = $1`,
      [id],
    );
    const row = r.rows[0];
    if (!row) return null;
    return mapUserRow(row);
  });
}

export async function verifyLogin(
  username: string,
  password: string,
): Promise<UserRow | null> {
  const user = await findUserByUsername(username);
  if (!user) return null;
  const ok = await bcrypt.compare(password, user.password_hash);
  if (!ok) return null;
  const { password_hash: _, ...rest } = user;
  return rest;
}

export type AnkiUserSettings = {
  deck: string;
  dictionarySource: DictionarySource;
};

export function resolveAnkiDeck(user: Pick<UserRow, "anki_deck">): string {
  const fromUser = (user.anki_deck || "").trim();
  if (fromUser) return fromUser;
  return process.env.ANKI_DECK || "English::Cloud";
}

export function resolveDictionarySource(
  user: Pick<UserRow, "anki_dictionary_source">,
): DictionarySource {
  return isDictionarySource(user.anki_dictionary_source)
    ? user.anki_dictionary_source
    : DEFAULT_DICTIONARY_SOURCE;
}

export async function updateUserAnkiSettings(
  userId: number,
  opts: { deck?: string; dictionarySource?: DictionarySource },
): Promise<UserRow | null> {
  const sets: string[] = [];
  const params: unknown[] = [userId];
  if (opts.deck !== undefined) {
    params.push(opts.deck.trim() || null);
    sets.push(`anki_deck = $${params.length}`);
  }
  if (opts.dictionarySource !== undefined) {
    params.push(opts.dictionarySource);
    sets.push(`anki_dictionary_source = $${params.length}`);
  }
  if (!sets.length) return getUser(userId);

  return withSchemaRetry(async () => {
    const updated = await getPool().query(
      `UPDATE users SET ${sets.join(", ")}
       WHERE id = $1
       RETURNING ${USER_SELECT}`,
      params,
    );
    const row = updated.rows[0];
    if (!row) return null;
    return mapUserRow(row);
  });
}

export async function updateUserFdIgnoredTags(
  userId: number,
  tags: string[],
): Promise<UserRow | null> {
  const normalized = normalizeFdIgnoredTags(tags);
  return withSchemaRetry(async () => {
    const updated = await getPool().query(
      `UPDATE users
       SET fd_ignored_tags = $2::text[]
       WHERE id = $1
       RETURNING ${USER_SELECT}`,
      [userId, normalized],
    );
    const row = updated.rows[0];
    if (!row) return null;
    return mapUserRow(row);
  });
}

export async function updateUserUiLocale(
  userId: number,
  locale: AppLocale,
): Promise<UserRow | null> {
  return withSchemaRetry(async () => {
    const updated = await getPool().query(
      `UPDATE users
       SET ui_locale = $2
       WHERE id = $1
       RETURNING ${USER_SELECT}`,
      [userId, locale],
    );
    const row = updated.rows[0];
    if (!row) return null;
    return mapUserRow(row);
  });
}
