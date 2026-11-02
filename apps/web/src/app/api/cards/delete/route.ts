import { NextResponse } from "next/server";
import { requireUser, unauthorized } from "@/lib/auth";
import { deleteCard, syncAnki } from "@/lib/anki";
import { clearAnkiNote } from "@/lib/db/words";
import { recordSyncEvent } from "@/lib/db/sync";

export const runtime = "nodejs";

export async function POST(req: Request) {
  const user = await requireUser();
  if (!user) return unauthorized();
  const body = await req.json().catch(() => ({}));
  const lemma = String(body.lemma || "").trim();
  const noteIdRaw = body.note_id ?? body.noteId;
  const noteId =
    noteIdRaw == null || noteIdRaw === ""
      ? null
      : Number(noteIdRaw);
  if (!lemma) {
    return NextResponse.json({ ok: false, error: "lemma required" }, { status: 400 });
  }
  if (noteId != null && !Number.isFinite(noteId)) {
    return NextResponse.json({ ok: false, error: "invalid note_id" }, { status: 400 });
  }

  const result = await deleteCard({ lemma, noteId });
  if (!result.ok) {
    return NextResponse.json(
      { ok: false, error: result.error || "delete failed" },
      { status: 502 },
    );
  }

  // Always drop the DB link so the menu flips back to Create even if Anki
  // already had no matching note (stale note_id / manual delete).
  await clearAnkiNote(user.id, lemma);

  const sync = await syncAnki();
  await recordSyncEvent(
    "after-card-delete",
    sync.ok ? "ok" : "error",
    sync.ok ? JSON.stringify(sync.result ?? null) : sync.error,
  ).catch(() => {});

  return NextResponse.json({
    ok: true,
    lemma,
    deleted: result.deleted,
    note_id: null,
    synced: sync.ok,
    syncError: sync.ok ? undefined : sync.error,
  });
}
