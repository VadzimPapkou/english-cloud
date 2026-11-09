import { NextResponse } from "next/server";
import { requireUser, unauthorized } from "@/lib/auth";
import { createCardPayload } from "@/lib/anki";
import {
  resolveAnkiDeck,
  resolveDictionarySource,
} from "@/lib/db/users";
import { setWordStatus } from "@/lib/db/words";

export const runtime = "nodejs";
/** Dictionary enrich + audio download can be slow on cold starts. */
export const maxDuration = 60;

const AUDIO_EXTS = new Set(["wav", "mp3", "ogg", "m4a", "webm"]);

async function parseCreateBody(req: Request): Promise<{
  lemma: string;
  context: string;
  contextTranslation: string;
  contextAudio?: { buffer: Buffer; ext: string };
}> {
  const contentType = req.headers.get("content-type") || "";

  if (contentType.includes("multipart/form-data")) {
    const form = await req.formData();
    const lemma = String(form.get("lemma") || "").trim();
    const context = String(form.get("context") || "");
    const contextTranslation = String(form.get("contextTranslation") || "");
    const file = form.get("contextAudio");
    let contextAudio: { buffer: Buffer; ext: string } | undefined;
    if (file && typeof file !== "string" && "arrayBuffer" in file) {
      const rawName = (file as File).name || "";
      const rawType = (file as File).type || "";
      const fromName = rawName.split(".").pop()?.toLowerCase() || "";
      const fromType = rawType.includes("webm")
        ? "webm"
        : rawType.includes("ogg")
          ? "ogg"
          : rawType.includes("mp4") || rawType.includes("m4a")
            ? "mp4"
            : rawType.includes("wav")
              ? "wav"
              : rawType.includes("mpeg") || rawType.includes("mp3")
                ? "mp3"
                : "";
      const ext = AUDIO_EXTS.has(fromName)
        ? fromName
        : AUDIO_EXTS.has(fromType)
          ? fromType
          : "webm";
      const buffer = Buffer.from(await (file as File).arrayBuffer());
      if (buffer.length > 0) contextAudio = { buffer, ext };
    }
    return { lemma, context, contextTranslation, contextAudio };
  }

  const body = await req.json().catch(() => ({}));
  const lemma = String(body.lemma || "").trim();
  const context = body.context ? String(body.context) : "";
  const contextTranslation = body.contextTranslation
    ? String(body.contextTranslation)
    : "";
  const b64 = body.contextAudioBase64
    ? String(body.contextAudioBase64).replace(/\s+/g, "")
    : "";
  let contextAudio: { buffer: Buffer; ext: string } | undefined;
  if (b64) {
    const rawExt = String(body.contextAudioExt || "webm")
      .toLowerCase()
      .replace(/^\./, "");
    const ext = AUDIO_EXTS.has(rawExt) ? rawExt : "webm";
    contextAudio = { buffer: Buffer.from(b64, "base64"), ext };
  }
  return { lemma, context, contextTranslation, contextAudio };
}

export async function POST(req: Request) {
  const user = await requireUser();
  if (!user) return unauthorized();

  const { lemma, context, contextTranslation, contextAudio } =
    await parseCreateBody(req);
  if (!lemma) {
    return NextResponse.json({ ok: false, error: "lemma required" }, { status: 400 });
  }

  const deck = resolveAnkiDeck(user);
  const dictionarySource = resolveDictionarySource(user);

  const result = await createCardPayload({
    lemma,
    context,
    contextTranslation,
    user: user.username,
    deck,
    dictionarySource,
    fdIgnoredTags: user.fd_ignored_tags,
    contextAudio,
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

  const data = result.data;

  // Learning in app DB; note id is set by the browser after AnkiConnect write.
  await setWordStatus(user.id, lemma, "learning", null);

  return NextResponse.json({
    ok: true,
    lemma: data.lemma || lemma.toLowerCase(),
    deck,
    dictionarySource,
    model: data.model,
    fields: data.fields || {},
    media: data.media || [],
    tags: data.tags || ["english-vocab", dictionarySource],
    status: "learning",
    contextAudio: data.context_audio || null,
    source: data.source || dictionarySource,
    timings: result.timings,
  });
}
