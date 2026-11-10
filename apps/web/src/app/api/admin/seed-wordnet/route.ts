import { NextResponse } from "next/server";
import {
  forbidden,
  requirePermission,
  requireUser,
  unauthorized,
} from "@/lib/auth";
import { getPool } from "@/lib/db/pool";
import { seedWordnet } from "@/lib/db/seed-wordnet";
import { Permission } from "@/lib/permissions";

export const runtime = "nodejs";
export const maxDuration = 300;

export async function GET() {
  const user = await requireUser();
  if (!user) return unauthorized();

  const admin = await requirePermission(Permission.AdminAccess);
  if (!admin) return forbidden();

  try {
    const r = await getPool().query<{
      synsets: number;
      entries: number;
      senses: number;
    }>(`
      SELECT
        (SELECT COUNT(*)::int FROM wn_synset) AS synsets,
        (SELECT COUNT(*)::int FROM wn_entry) AS entries,
        (SELECT COUNT(*)::int FROM wn_sense) AS senses
    `);
    const row = r.rows[0];
    return NextResponse.json({
      ok: true,
      synsets: row?.synsets ?? 0,
      entries: row?.entries ?? 0,
      senses: row?.senses ?? 0,
      canSeed: admin.permissions.includes(Permission.WordsSeed),
    });
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    // Tables missing until migrate — surface as empty + error hint.
    if (/wn_synset|wn_entry|does not exist/i.test(message)) {
      return NextResponse.json({
        ok: true,
        synsets: 0,
        entries: 0,
        senses: 0,
        canSeed: admin.permissions.includes(Permission.WordsSeed),
        hint: "run migrate first",
      });
    }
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
    // empty body → seed if empty / upsert via replace=false path
  }

  try {
    const result = await seedWordnet({
      replace,
      ifEmpty: !replace,
    });
    return NextResponse.json({
      ok: true,
      seeded: result.seeded,
      synsets: result.synsets,
      entries: result.entries,
      senses: result.senses,
      skipped: result.skipped ?? null,
    });
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    return NextResponse.json({ ok: false, error: message }, { status: 500 });
  }
}
