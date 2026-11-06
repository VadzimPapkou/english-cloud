import { getPool } from "./pool";
import type { CefrLevel } from "../cefr";
import type { UserRow } from "../types";

export async function updateUserBaseLevel(
  userId: number,
  baseLevel: CefrLevel,
): Promise<UserRow | null> {
  const r = await getPool().query(
    `UPDATE users
     SET base_level = $2
     WHERE id = $1
     RETURNING id, username, base_level, created_at::text`,
    [userId, baseLevel],
  );
  const row = r.rows[0];
  if (!row) return null;
  return {
    id: row.id,
    username: row.username,
    base_level: row.base_level as CefrLevel,
    created_at: row.created_at,
  };
}
