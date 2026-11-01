import fs from "fs";
import { Readable } from "stream";
import { NextRequest, NextResponse } from "next/server";
import { requireUser, unauthorized } from "@/lib/auth";
import {
  resolveDefaultMediaFile,
  type DefaultMediaKind,
} from "@/lib/default-media";

export const runtime = "nodejs";

function nodeStreamBody(filePath: string, start?: number, end?: number) {
  const nodeStream =
    start !== undefined && end !== undefined
      ? fs.createReadStream(filePath, { start, end })
      : fs.createReadStream(filePath);
  return Readable.toWeb(nodeStream) as unknown as BodyInit;
}

function parseRange(
  header: string | null,
  size: number,
): { start: number; end: number } | null {
  if (!header || !header.startsWith("bytes=")) return null;
  const part = header.slice("bytes=".length).split(",")[0]?.trim();
  if (!part) return null;
  const [startRaw, endRaw] = part.split("-");
  let start = startRaw ? Number(startRaw) : NaN;
  let end = endRaw ? Number(endRaw) : NaN;
  if (Number.isNaN(start)) {
    const suffix = Number(endRaw);
    if (!Number.isFinite(suffix) || suffix <= 0) return null;
    start = Math.max(0, size - suffix);
    end = size - 1;
  } else {
    if (Number.isNaN(end) || end >= size) end = size - 1;
    if (start < 0 || start >= size || end < start) return null;
  }
  return { start, end };
}

export async function GET(request: NextRequest) {
  const user = await requireUser();
  if (!user) return unauthorized();

  const kind = request.nextUrl.searchParams.get(
    "kind",
  ) as DefaultMediaKind | null;
  if (kind !== "video" && kind !== "subs") {
    return NextResponse.json(
      { ok: false, error: "kind must be video or subs" },
      { status: 400 },
    );
  }

  const resolved = resolveDefaultMediaFile(kind);
  if (!resolved) {
    return NextResponse.json(
      { ok: false, error: "unknown kind" },
      { status: 400 },
    );
  }

  const { filePath, contentType } = resolved;
  if (!fs.existsSync(filePath)) {
    return NextResponse.json(
      { ok: false, error: `file not found: ${filePath}` },
      { status: 404 },
    );
  }

  const size = fs.statSync(filePath).size;
  const range = parseRange(request.headers.get("range"), size);

  if (range) {
    const { start, end } = range;
    return new NextResponse(nodeStreamBody(filePath, start, end), {
      status: 206,
      headers: {
        "Content-Type": contentType,
        "Content-Length": String(end - start + 1),
        "Content-Range": `bytes ${start}-${end}/${size}`,
        "Accept-Ranges": "bytes",
        "Cache-Control": "private, max-age=3600",
      },
    });
  }

  return new NextResponse(nodeStreamBody(filePath), {
    status: 200,
    headers: {
      "Content-Type": contentType,
      "Content-Length": String(size),
      "Accept-Ranges": "bytes",
      "Cache-Control": "private, max-age=3600",
    },
  });
}
