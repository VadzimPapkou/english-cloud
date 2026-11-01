import { NextResponse } from "next/server";
import { requireUser, unauthorized } from "@/lib/auth";
import { syncAnki } from "@/lib/anki";
import { recordSyncEvent } from "@/lib/db/sync";

export async function POST() {
  const user = await requireUser();
  if (!user) return unauthorized();
  const res = await syncAnki();
  if (!res.ok) {
    await recordSyncEvent("force", "error", res.error).catch(() => {});
    return NextResponse.json({ ok: false, error: res.error }, { status: 502 });
  }
  await recordSyncEvent("force", "ok", JSON.stringify(res.result ?? null)).catch(() => {});
  return NextResponse.json({ ok: true, result: res.result });
}
