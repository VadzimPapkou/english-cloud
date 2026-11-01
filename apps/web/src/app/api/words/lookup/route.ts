import { NextResponse } from "next/server";
import { requireUser, unauthorized } from "@/lib/auth";
import { lookupLemmas } from "@/lib/db/words";

export async function POST(req: Request) {
  const user = await requireUser();
  if (!user) return unauthorized();
  const body = await req.json().catch(() => ({}));
  const lemmas = Array.isArray(body.lemmas) ? body.lemmas.map(String) : [];
  const lookup = await lookupLemmas(user.id, lemmas);
  return NextResponse.json({ ok: true, lookup });
}
