import { NextResponse } from "next/server";
import { requireUser, unauthorized } from "@/lib/auth";
import { resolveDictionarySource } from "@/lib/db/users";
import { lookupDictionary } from "@/lib/dictionary-lookup";

export const runtime = "nodejs";
export const maxDuration = 30;

export async function POST(req: Request) {
  const user = await requireUser();
  if (!user) return unauthorized();
  const body = await req.json().catch(() => ({}));
  const lemma = String(body.lemma || "").trim();
  if (!lemma) {
    return NextResponse.json(
      { ok: false, error: "lemma required" },
      { status: 400 },
    );
  }

  const preferred = resolveDictionarySource(user);
  const result = await lookupDictionary(lemma, preferred, {
    includeAudio: false,
    ignoredTags: user.fd_ignored_tags,
  });

  if (!result.ok) {
    return NextResponse.json(
      { ok: false, error: result.error, source: result.source },
      { status: 502 },
    );
  }
  // `source` on the payload is the dictionary that actually returned data
  // (FreeDictionary when Cambridge/Wordnet/Learners had no entry).
  return NextResponse.json(result.data);
}
