import { NextResponse } from "next/server";
import {
  forbidden,
  requirePermission,
  requireUser,
  unauthorized,
} from "@/lib/auth";
import { getPool } from "@/lib/db/pool";
import { seedWords } from "@/lib/db/seed-words";
import { Permission } from "@/lib/permissions";

export const runtime = "nodejs";
export const maxDuration = 300;

export async function GET() {
  const user = await requireUser();
  if (!user) return unauthorized();

  const admin = await requirePermission(Permission.AdminAccess);
  if (!admin) return forbidden();

  try {
    const r = await getPool().query<{ n: number }>(
      "SELECT COUNT(*)::int AS n FROM words",
    );
    return NextResponse.json({
      ok: true,
      words: r.rows[0]?.n ?? 0,
      canSeed: admin.permissions.includes(Permission.WordsSeed),
    });
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    return NextResponse.json({ ok: false, error: message }, { status: 500 });
  }
}

export async function POST(request: Request) {
  const user = await requireUser();
  if (!user) return unauthorized();

  const allowed = await requirePermission(Permission.WordsSeed);
  if (!allowed) return forbidden();

  let replace = false;
  try {
    const body = (await request.json()) as { replace?: unknown };
    replace = body?.replace === true;
  } catch {
    // empty / non-json body → insert-if-not-exists
  }

  try {
    // Default seed: INSERT … ON CONFLICT DO NOTHING per lemma.
    // replace=true: TRUNCATE then load CSV.
    const result = await seedWords({ replace });
    return NextResponse.json({
      ok: true,
      seeded: result.seeded,
      total: result.total,
      skipped: result.skipped ?? null,
    });
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    return NextResponse.json({ ok: false, error: message }, { status: 500 });
  }
}
