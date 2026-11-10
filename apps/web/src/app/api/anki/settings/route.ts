import { NextResponse } from "next/server";
import { requireUser, unauthorized } from "@/lib/auth";
import {
  isDictionarySource,
  type DictionarySource,
} from "@/lib/dictionary-source";
import { ensureSchemaMigrations } from "@/lib/db/ensure-schema";
import {
  resolveAnkiDeck,
  resolveDictionarySource,
  updateUserAnkiSettings,
} from "@/lib/db/users";

export const runtime = "nodejs";

function settingsPayload(user: {
  anki_deck: string | null;
  anki_dictionary_source: DictionarySource;
}) {
  return {
    ok: true as const,
    deck: resolveAnkiDeck(user),
    dictionarySource: resolveDictionarySource(user),
  };
}

export async function GET() {
  const user = await requireUser();
  if (!user) return unauthorized();
  return NextResponse.json(settingsPayload(user));
}

export async function POST(req: Request) {
  const user = await requireUser();
  if (!user) return unauthorized();

  const body = await req.json().catch(() => null);
  if (!body || typeof body !== "object") {
    return NextResponse.json({ ok: false, error: "invalid body" }, { status: 400 });
  }

  const patch: { deck?: string; dictionarySource?: DictionarySource } = {};
  if ("deck" in body) {
    if (typeof (body as { deck?: unknown }).deck !== "string") {
      return NextResponse.json(
        { ok: false, error: "deck must be a string" },
        { status: 400 },
      );
    }
    patch.deck = (body as { deck: string }).deck;
  }
  if ("dictionarySource" in body) {
    const raw = (body as { dictionarySource?: unknown }).dictionarySource;
    if (!isDictionarySource(raw)) {
      return NextResponse.json(
        {
          ok: false,
          error:
            "dictionarySource must be cambridge, freedictionary, wordnet, or learners",
        },
        { status: 400 },
      );
    }
    patch.dictionarySource = raw;
  }

  if (!("deck" in patch) && !("dictionarySource" in patch)) {
    return NextResponse.json(
      { ok: false, error: "deck or dictionarySource required" },
      { status: 400 },
    );
  }

  try {
    // Widen anki_dictionary_source check (wordnet / learners) before writing.
    if (patch.dictionarySource) await ensureSchemaMigrations();
    const updated = await updateUserAnkiSettings(user.id, patch);
    if (!updated) {
      return NextResponse.json(
        { ok: false, error: "user not found" },
        { status: 404 },
      );
    }
    return NextResponse.json(settingsPayload(updated));
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    return NextResponse.json({ ok: false, error: message }, { status: 500 });
  }
}
