import fs from "fs";
import { NextResponse } from "next/server";
import {
  forbidden,
  requirePermission,
  requireUser,
  unauthorized,
} from "@/lib/auth";
import { getPool } from "@/lib/db/pool";
import { runMigrations, sqlMigrationsDir } from "@/lib/db/migrate";
import { Permission } from "@/lib/permissions";

export const runtime = "nodejs";
export const maxDuration = 120;

export async function GET() {
  const user = await requireUser();
  if (!user) return unauthorized();

  const admin = await requirePermission(Permission.AdminAccess);
  if (!admin) return forbidden();

  try {
    const pool = getPool();
    await pool.query(`
      CREATE TABLE IF NOT EXISTS schema_migrations (
        filename TEXT PRIMARY KEY,
        applied_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
      )
    `);

    const dir = sqlMigrationsDir();
    const files = fs
      .readdirSync(dir)
      .filter((f) => f.endsWith(".sql"))
      .sort();

    const applied = await pool.query<{ filename: string }>(
      "SELECT filename FROM schema_migrations ORDER BY filename",
    );
    const appliedSet = new Set(applied.rows.map((r) => r.filename));
    const pending = files.filter((f) => !appliedSet.has(f));

    return NextResponse.json({
      ok: true,
      pending,
      applied: files.filter((f) => appliedSet.has(f)),
      sqlDir: dir,
    });
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    return NextResponse.json({ ok: false, error: message }, { status: 500 });
  }
}

export async function POST() {
  const user = await requireUser();
  if (!user) return unauthorized();

  const allowed = await requirePermission(Permission.AdminAccess);
  if (!allowed) return forbidden();

  try {
    // Schema only — vocabulary seed stays on its own admin action.
    const result = await runMigrations({ seedIfEmpty: false });
    return NextResponse.json({
      ok: true,
      applied: result.applied,
      skipped: result.skipped,
    });
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    return NextResponse.json({ ok: false, error: message }, { status: 500 });
  }
}
