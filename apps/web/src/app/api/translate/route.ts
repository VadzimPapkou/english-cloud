import { NextResponse } from "next/server";
import { requireUser, unauthorized } from "@/lib/auth";
import {
  translateManyToRussian,
  translateToRussian,
} from "@/lib/translate";

export const runtime = "nodejs";
/** Batch cue prefetch can take a while on cold starts. */
export const maxDuration = 60;

const MAX_BATCH = 120;
const MAX_TEXT_LEN = 2000;

export async function POST(req: Request) {
  const user = await requireUser();
  if (!user) return unauthorized();

  const body = await req.json().catch(() => ({}));

  if (Array.isArray(body.texts)) {
    const texts = body.texts
      .map((t: unknown) => String(t || "").trim())
      .filter(Boolean);
    if (texts.length === 0) {
      return NextResponse.json(
        { ok: false, error: "texts required" },
        { status: 400 },
      );
    }
    if (texts.length > MAX_BATCH) {
      return NextResponse.json(
        { ok: false, error: `max ${MAX_BATCH} texts per request` },
        { status: 400 },
      );
    }
    if (texts.some((t: string) => t.length > MAX_TEXT_LEN)) {
      return NextResponse.json(
        { ok: false, error: `text longer than ${MAX_TEXT_LEN}` },
        { status: 400 },
      );
    }

    const result = await translateManyToRussian(texts);
    if (!result.ok) {
      return NextResponse.json(
        { ok: false, error: result.error },
        { status: 502 },
      );
    }

    return NextResponse.json({
      ok: true,
      translations: result.translations,
      provider: result.provider,
    });
  }

  const text = String(body.text || "").trim();
  if (!text) {
    return NextResponse.json(
      { ok: false, error: "text required" },
      { status: 400 },
    );
  }
  if (text.length > MAX_TEXT_LEN) {
    return NextResponse.json(
      { ok: false, error: `text longer than ${MAX_TEXT_LEN}` },
      { status: 400 },
    );
  }

  const result = await translateToRussian(text);
  if (!result.ok) {
    return NextResponse.json(
      { ok: false, error: result.error },
      { status: 502 },
    );
  }

  return NextResponse.json({
    ok: true,
    translation: result.translation,
    provider: result.provider,
  });
}
