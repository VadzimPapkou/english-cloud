import fs from "fs";
import { NextRequest, NextResponse } from "next/server";
import { requireUser, unauthorized } from "@/lib/auth";
import { getEpisodeFile, touchEpisodeFile } from "@/lib/anime/db";
import { nodeStreamBody, parseRange } from "@/lib/anime/stream";
import { sweepAnimeCache } from "@/lib/anime/sweep";

export const runtime = "nodejs";

type Ctx = { params: Promise<{ id: string }> };

export async function GET(request: NextRequest, ctx: Ctx) {
  const user = await requireUser();
  if (!user) return unauthorized();

  void sweepAnimeCache();

  const id = Number((await ctx.params).id);
  if (!Number.isFinite(id)) {
    return NextResponse.json({ ok: false, error: "bad id" }, { status: 400 });
  }

  const row = await getEpisodeFile(id);
  if (!row || row.status !== "ready" || !row.video_path) {
    return NextResponse.json(
      { ok: false, error: "video not ready" },
      { status: 404 },
    );
  }
  if (!fs.existsSync(row.video_path)) {
    return NextResponse.json(
      { ok: false, error: "file missing on disk" },
      { status: 404 },
    );
  }

  await touchEpisodeFile(id);

  const size = fs.statSync(row.video_path).size;
  const range = parseRange(request.headers.get("range"), size);

  if (range) {
    const { start, end } = range;
    return new NextResponse(nodeStreamBody(row.video_path, start, end), {
      status: 206,
      headers: {
        "Content-Type": "video/mp4",
        "Content-Length": String(end - start + 1),
        "Content-Range": `bytes ${start}-${end}/${size}`,
        "Accept-Ranges": "bytes",
        "Cache-Control": "private, no-store",
      },
    });
  }

  return new NextResponse(nodeStreamBody(row.video_path), {
    status: 200,
    headers: {
      "Content-Type": "video/mp4",
      "Content-Length": String(size),
      "Accept-Ranges": "bytes",
      "Cache-Control": "private, no-store",
    },
  });
}
