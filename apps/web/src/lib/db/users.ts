import bcrypt from "bcryptjs";
import { getPool } from "./pool";
import type { CefrLevel } from "../cefr";
import type { UserRow } from "../types";

export async function findUserByUsername(username: string): Promise<(UserRow & { password_hash: string }) | null> {
  const r = await getPool().query(
    `SELECT id, username, password_hash, base_level, created_at::text
     FROM users WHERE username = $1`,
    [username],
  );
  return r.rows[0] ?? null;
}

export async function getUser(id: number): Promise<UserRow | null> {
  const r = await getPool().query(
    `SELECT id, username, base_level, created_at::text FROM users WHERE id = $1`,
    [id],
  );
  return r.rows[0] ?? null;
}

export async function verifyLogin(username: string, password: string): Promise<UserRow | null> {
  const user = await findUserByUsername(username);
  if (!user) return null;
  const ok = await bcrypt.compare(password, user.password_hash);
  if (!ok) return null;
  return {
    id: user.id,
    username: user.username,
    base_level: user.base_level as CefrLevel,
    created_at: user.created_at,
  };
}
