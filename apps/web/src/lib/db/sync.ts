import { getPool } from "./pool";

export async function recordSyncEvent(kind: string, status: string, detail?: string) {
  await getPool().query(
    `INSERT INTO sync_events(kind, status, detail) VALUES ($1, $2, $3)`,
    [kind, status, detail ?? null],
  );
}

export async function lastSyncEvent() {
  const r = await getPool().query(
    `SELECT id, kind, status, detail, created_at::text
     FROM sync_events ORDER BY id DESC LIMIT 1`,
  );
  return r.rows[0] ?? null;
}
