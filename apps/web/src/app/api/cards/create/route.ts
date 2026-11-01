import { NextResponse } from "next/server";
import { requireUser, unauthorized } from "@/lib/auth";
import { createEmptyCard, syncAnki } from "@/lib/anki";
import { setWordStatus } from "@/lib/db/words";
import { recordSyncEvent } from "@/lib/db/sync";

export const runtime = "nodejs";

export async function POST(req: Request) {
  const user = await requireUser();
  if (!user) return unauthorized();
  const body = await req.json().catch(() => ({}));
  const lemma = String(body.lemma || "").trim();
  const context = body.context ? String(body.context) : "";
  if (!lemma) {
    return NextResponse.json({ ok: false, error: "lemma required" }, { status: 400 });
  }

  const result = await createEmptyCard({
    lemma,
    context,
    user: user.username,
  });

  if (!result.ok) {
    // degrade: mark learning without note
    await setWordStatus(user.id, lemma, "learning", null);
    return NextResponse.json({
      ok: false,
      error: result.error || "create failed",
      markedLearning: true,
    }, { status: 502 });
  }

  const data = result.data as { note_id?: number; created?: boolean; lemma?: string };
  await setWordStatus(user.id, lemma, "learning", data?.note_id ?? null);

  const sync = await syncAnki();
  await recordSyncEvent(
    "after-card-create",
    sync.ok ? "ok" : "error",
    sync.ok ? JSON.stringify(sync.result ?? null) : sync.error,
  ).catch(() => {});

  return NextResponse.json({
    ok: true,
    ...data,
    status: "learning",
    synced: sync.ok,
    syncError: sync.ok ? undefined : sync.error,
  });
}
