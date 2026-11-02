import fs from "fs/promises";
import os from "os";
import path from "path";
import { NextResponse } from "next/server";
import { requireUser, unauthorized } from "@/lib/auth";
import { createEmptyCard, syncAnki } from "@/lib/anki";
import { setWordStatus } from "@/lib/db/words";
import { recordSyncEvent } from "@/lib/db/sync";

export const runtime = "nodejs";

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
    const result = await createEmptyCard({
      lemma,
      context,
      user: user.username,
      contextAudioPath,
    });

    if (!result.ok) {
      // degrade: mark learning without note
      await setWordStatus(user.id, lemma, "learning", null);
      return NextResponse.json({
        ok: false,
        error: result.error || "create failed",
        markedLearning: true,
      }, { status: 502 });
    }

    const data = result.data as {
      note_id?: number;
      created?: boolean;
      lemma?: string;
      context_audio?: string | null;
      context_translation?: string | null;
      ai_error?: string | null;
    };
    await setWordStatus(user.id, lemma, "learning", data?.note_id ?? null);

    const sync = await syncAnki();
    await recordSyncEvent(
      "after-card-create",
      sync.ok ? "ok" : "error",
      sync.ok ? JSON.stringify(sync.result ?? null) : sync.error,
    ).catch(() => {});

    const contextTranslation = data?.context_translation || null;
    const translationWarning =
      context && !contextTranslation
        ? data?.ai_error ||
          "sentence translation missing (check GROQ_API_KEY)"
        : data?.ai_error || null;

    return NextResponse.json({
      ok: true,
      ...data,
      status: "learning",
      contextAudio: data?.context_audio || null,
      contextTranslation,
      translationWarning,
      synced: sync.ok,
      syncError: sync.ok ? undefined : sync.error,
    });
  } finally {
    if (contextAudioPath) {
      await fs.unlink(contextAudioPath).catch(() => {});
    }
  }
}
