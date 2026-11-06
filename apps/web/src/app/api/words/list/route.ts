import { NextResponse } from "next/server";
import { requireUser, unauthorized } from "@/lib/auth";
import * as wordsDb from "@/lib/db/words";

export async function GET() {
  const user = await requireUser();
  if (!user) return unauthorized();
  try {
    const words = await wordsDb.listUserWords(user.id);
    return NextResponse.json({ ok: true, words });
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    return NextResponse.json({ ok: false, error: message }, { status: 500 });
  }
}
