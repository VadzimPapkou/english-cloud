import { NextResponse } from "next/server";
import fs from "fs";
import path from "path";
import { Readable } from "stream";
import { requireUser, unauthorized } from "@/lib/auth";
import { getMedia } from "@/lib/db/media";

function toWebStream(nodeStream: fs.ReadStream) {
  return Readable.toWeb(nodeStream) as unknown as BodyInit;
}

export const runtime = "nodejs";

function contentType(filePath: string) {
  const ext = path.extname(filePath).toLowerCase();
  if (ext === ".webm") return "video/webm";
  if (ext === ".mkv") return "video/x-matroska";
  if (ext === ".mov") return "video/quicktime";
  return "video/mp4";
}

export async function GET(
  req: Request,
  ctx: { params: Promise<{ id: string }> },
) {
  const user = await requireUser();
  if (!user) return unauthorized();
  const { id } = await ctx.params;
  const media = await getMedia(Number(id), user.id);
  if (!media) {
    return NextResponse.json({ ok: false, error: "not found" }, { status: 404 });
  }
  if (!fs.existsSync(media.video_path)) {
    return NextResponse.json({ ok: false, error: "file missing" }, { status: 404 });
  }

  const stat = fs.statSync(media.video_path);
  const size = stat.size;
  const type = contentType(media.video_path);
  const range = req.headers.get("range");

  if (range) {
    const match = /bytes=(\d*)-(\d*)/.exec(range);
    if (!match) {
      return new NextResponse(null, { status: 416 });
    }
    const start = match[1] ? Number(match[1]) : 0;
    const end = match[2] ? Number(match[2]) : Math.min(start + 1024 * 1024 - 1, size - 1);
    if (Number.isNaN(start) || Number.isNaN(end) || start >= size || end >= size) {
      return new NextResponse(null, {
        status: 416,
        headers: { "Content-Range": `bytes */${size}` },
      });
    }
    const chunkSize = end - start + 1;
    const stream = fs.createReadStream(media.video_path, { start, end });
    return new NextResponse(toWebStream(stream), {
      status: 206,
      headers: {
        "Content-Range": `bytes ${start}-${end}/${size}`,
        "Accept-Ranges": "bytes",
        "Content-Length": String(chunkSize),
        "Content-Type": type,
        "Cache-Control": "private, max-age=3600",
      },
    });
  }

  const stream = fs.createReadStream(media.video_path);
  return new NextResponse(toWebStream(stream), {
    headers: {
      "Content-Length": String(size),
      "Accept-Ranges": "bytes",
      "Content-Type": type,
      "Cache-Control": "private, max-age=3600",
    },
  });
}
