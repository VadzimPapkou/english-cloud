import { NextResponse } from "next/server";
import fs from "fs";
import { requireUser, unauthorized } from "@/lib/auth";
import { getMedia } from "@/lib/db/media";
import { parseSubtitleFile } from "@/lib/vtt";

export const runtime = "nodejs";

export async function GET(
  _req: Request,
  ctx: { params: Promise<{ id: string }> },
) {
  const user = await requireUser();
  if (!user) return unauthorized();
  const { id } = await ctx.params;
  const media = await getMedia(Number(id), user.id);
  if (!media) {
    return NextResponse.json({ ok: false, error: "not found" }, { status: 404 });
  }
  if (!fs.existsSync(media.subtitle_path)) {
    return NextResponse.json({ ok: false, error: "file missing" }, { status: 404 });
  }
  const text = fs.readFileSync(media.subtitle_path, "utf8");
  const cues = parseSubtitleFile(text, media.subtitle_path);
  return NextResponse.json({ ok: true, cues });
}
