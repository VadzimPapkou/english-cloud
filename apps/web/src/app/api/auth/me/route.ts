import { NextResponse } from "next/server";
import {
  requireUser,
  requireUserWithPermissions,
  unauthorized,
} from "@/lib/auth";
import { isCefrLevel } from "@/lib/cefr";
import { updateUserBaseLevel } from "@/lib/db/user-settings";
import { listUserPermissions } from "@/lib/db/permissions";

export async function GET() {
  const user = await requireUserWithPermissions();
  if (!user) return unauthorized();
  return NextResponse.json({ ok: true, user });
}

export async function POST(request: Request) {
  const user = await requireUser();
  if (!user) return unauthorized();

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ ok: false, error: "invalid json" }, { status: 400 });
  }

  if (!body || typeof body !== "object") {
    return NextResponse.json({ ok: false, error: "invalid body" }, { status: 400 });
  }

  const baseLevel = (body as { base_level?: unknown }).base_level;
  if (typeof baseLevel !== "string" || !isCefrLevel(baseLevel)) {
    return NextResponse.json(
      { ok: false, error: "base_level must be A1–C2" },
      { status: 400 },
    );
  }

  try {
    const updated = await updateUserBaseLevel(user.id, baseLevel);
    if (!updated) {
      return NextResponse.json(
        { ok: false, error: "user not found" },
        { status: 404 },
      );
    }
    const permissions = await listUserPermissions(updated.id);
    return NextResponse.json({
      ok: true,
      user: { ...updated, permissions },
    });
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    return NextResponse.json({ ok: false, error: message }, { status: 500 });
  }
}
