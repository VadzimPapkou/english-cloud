import { NextResponse } from "next/server";
import { requireUser, unauthorized } from "@/lib/auth";
import { clearWordStatus } from "@/lib/db/words";

export const runtime = "nodejs";

/** Drop word status + Anki note link. Browser deletes the note via AnkiConnect. */
export async function POST(req: Request) {
  const user = await requireUser();
  if (!user) return unauthorized();
  const body = await req.json().catch(() => ({}));
  const lemma = String(body.lemma || "").trim();
  if (!lemma) {
    return NextResponse.json({ ok: false, error: "lemma required" }, { status: 400 });
  }

  await clearWordStatus(user.id, lemma);

  return NextResponse.json({
    ok: true,
    lemma,
    note_id: null,
  });
}
