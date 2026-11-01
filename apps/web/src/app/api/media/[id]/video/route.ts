import { NextResponse } from "next/server";
import fs from "fs";
import path from "path";
import { requireUser, unauthorized } from "@/lib/auth";
import { getMedia } from "@/lib/db/media";

export async function GET(_req: Request, ctx: { params: Promise<{ id: string }> }) {
  const user = await requireUser();
  if (!user) return unauthorized();
  const { id } = await ctx.params;
  const media = await getMedia(Number(id), user.id);
  if (!media) return NextResponse.json({ ok: false, error: "not found" }, { status: 404 });
  if (!fs.existsSync(media.video_path)) {
    return NextResponse.json({ ok: false, error: "file missing" }, { status: 404 });
  }
  const buf = fs.readFileSync(media.video_path);
  const ext = path.extname(media.video_path).toLowerCase();
  const type =
    ext === ".webm" ? "video/webm" : ext === ".mkv" ? "video/x-matroska" : "video/mp4";
  return new NextResponse(buf, {
    headers: {
      "Content-Type": type,
      "Content-Length": String(buf.length),
      "Accept-Ranges": "bytes",
      "Cache-Control": "private, max-age=3600",
    },
  });
}
