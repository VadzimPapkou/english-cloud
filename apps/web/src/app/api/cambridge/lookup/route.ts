import { NextResponse } from "next/server";
import { requireUser, unauthorized } from "@/lib/auth";
import { lookupCambridge } from "@/lib/cambridge";

export const runtime = "nodejs";
export const maxDuration = 60;

export async function POST(req: Request) {
  const user = await requireUser();
  if (!user) return unauthorized();
  const body = await req.json().catch(() => ({}));
  const lemma = String(body.lemma || "").trim();
  if (!lemma) return NextResponse.json({ ok: false, error: "lemma required" }, { status: 400 });
  const result = await lookupCambridge(lemma, { includeAudio: false });
  if (!result.ok) {
    return NextResponse.json({ ok: false, error: result.error }, { status: 502 });
  }
  return NextResponse.json(result.data);
}
