import { NextResponse } from "next/server";
import { requireUser, unauthorized } from "@/lib/auth";
import { clearAnkiNote } from "@/lib/db/words";

export const runtime = "nodejs";

/** Clear the Anki note link in Postgres. Browser deletes the note via AnkiConnect. */
export async function POST(req: Request) {
  const user = await requireUser();
  if (!user) return unauthorized();
  const body = await req.json().catch(() => ({}));
  const lemma = String(body.lemma || "").trim();
  if (!lemma) {
    return NextResponse.json({ ok: false, error: "lemma required" }, { status: 400 });
  }

  await clearAnkiNote(user.id, lemma);

  return NextResponse.json({
    ok: true,
    lemma,
    note_id: null,
  });
}
