import { NextResponse } from "next/server";
import { requireUser, unauthorized } from "@/lib/auth";
import { setWordStatus } from "@/lib/db/words";

export async function POST(req: Request) {
  const user = await requireUser();
  if (!user) return unauthorized();
  const body = await req.json().catch(() => ({}));
  const lemma = String(body.lemma || "").trim();
  const status = String(body.status || "").trim();
  if (!lemma || !["ignored", "learning", "known"].includes(status)) {
    return NextResponse.json({ ok: false, error: "lemma and status required" }, { status: 400 });
  }
  await setWordStatus(user.id, lemma, status as "ignored" | "learning" | "known");
  return NextResponse.json({ ok: true });
}
