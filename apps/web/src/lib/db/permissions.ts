import { getPool } from "./pool";
import type { PermissionKey } from "../permissions";

export async function listUserPermissions(userId: number): Promise<string[]> {
  const r = await getPool().query<{ permission: string }>(
    `SELECT permission FROM user_permissions WHERE user_id = $1 ORDER BY permission`,
    [userId],
  );
  return r.rows.map((row) => row.permission);
}

export async function userHasPermission(
  userId: number,
  permission: PermissionKey | string,
): Promise<boolean> {
  const r = await getPool().query(
    `SELECT 1 FROM user_permissions WHERE user_id = $1 AND permission = $2 LIMIT 1`,
    [userId, permission],
  );
  return (r.rowCount ?? 0) > 0;
}

export async function grantPermission(
  userId: number,
  permission: PermissionKey | string,
): Promise<void> {
  await getPool().query(
    `INSERT INTO user_permissions (user_id, permission)
     VALUES ($1, $2)
     ON CONFLICT DO NOTHING`,
    [userId, permission],
  );
}

export async function revokePermission(
  userId: number,
  permission: PermissionKey | string,
): Promise<void> {
  await getPool().query(
    `DELETE FROM user_permissions WHERE user_id = $1 AND permission = $2`,
    [userId, permission],
  );
}
