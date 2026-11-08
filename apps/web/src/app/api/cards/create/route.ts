import fs from "fs/promises";
import os from "os";
import path from "path";
import { NextResponse } from "next/server";
import { requireUser, unauthorized } from "@/lib/auth";
import { createCardPayload } from "@/lib/anki";
import {
  resolveAnkiDeck,
  resolveDictionarySource,
} from "@/lib/db/users";
import { setWordStatus } from "@/lib/db/words";

export const runtime = "nodejs";
/** Dictionary + Groq enrich can be slow on cold starts. */
export const maxDuration = 120;

const AUDIO_EXTS = new Set(["wav", "mp3", "ogg", "m4a", "webm"]);

export async function POST(req: Request) {
  const user = await requireUser();
  if (!user) return unauthorized();
  const body = await req.json().catch(() => ({}));
  const lemma = String(body.lemma || "").trim();
  const context = body.context ? String(body.context) : "";
  if (!lemma) {
    return NextResponse.json({ ok: false, error: "lemma required" }, { status: 400 });
  }

  const deck = resolveAnkiDeck(user);
  const dictionarySource = resolveDictionarySource(user);

  let contextAudioPath: string | undefined;
  const b64 = body.contextAudioBase64
    ? String(body.contextAudioBase64).replace(/\s+/g, "")
    : "";
  if (b64) {
    const rawExt = String(body.contextAudioExt || "wav")
      .toLowerCase()
      .replace(/^\./, "");
    const ext = AUDIO_EXTS.has(rawExt) ? rawExt : "wav";
    contextAudioPath = path.join(
      os.tmpdir(),
      `english-cloud-context-${process.pid}-${Date.now()}.${ext}`,
    );
    try {
      await fs.writeFile(contextAudioPath, Buffer.from(b64, "base64"));
    } catch (e) {
      contextAudioPath = undefined;
      return NextResponse.json(
        {
          ok: false,
          error:
            e instanceof Error
              ? `failed to store context audio: ${e.message}`
              : "failed to store context audio",
        },
        { status: 400 },
      );
    }
  }

  try {
    const result = await createCardPayload({
      lemma,
      context,
      user: user.username,
      deck,
      dictionarySource,
      fdIgnoredTags: user.fd_ignored_tags,
      contextAudioPath,
    });

    if (!result.ok) {
      await setWordStatus(user.id, lemma, "learning", null);
      return NextResponse.json(
        {
          ok: false,
          error: result.error || "enrich failed",
          markedLearning: true,
        },
        { status: 502 },
      );
    }

    const data = result.data as {
      lemma?: string;
      deck?: string;
      model?: string;
      fields?: Record<string, string>;
      media?: Array<{ filename: string; data: string; role: string }>;
      tags?: string[];
      context_translation?: string | null;
      ai_error?: string | null;
      context_audio?: string | null;
      source?: string;
    };

    // Learning in app DB; note id is set by the browser after AnkiConnect write.
    await setWordStatus(user.id, lemma, "learning", null);

    const contextTranslation = data?.context_translation || null;
    // Groq is optional — missing key is not a create failure. Only surface
    // non-key AI errors (rate limit, bad response, etc.).
    const aiError = String(data?.ai_error || "");
    const translationWarning =
      aiError && !/GROQ_API_KEY/i.test(aiError) ? aiError : null;

    return NextResponse.json({
      ok: true,
      lemma: data?.lemma || lemma.toLowerCase(),
      deck,
      dictionarySource,
      model: data?.model,
      fields: data?.fields || {},
      media: data?.media || [],
      tags: data?.tags || ["english-vocab", dictionarySource],
      status: "learning",
      contextAudio: data?.context_audio || null,
      contextTranslation,
      translationWarning,
      source: data?.source || dictionarySource,
    });
  } finally {
    if (contextAudioPath) {
      await fs.unlink(contextAudioPath).catch(() => {});
    }
  }
}
