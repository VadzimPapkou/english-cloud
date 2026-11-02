import fs from "fs";
import { Readable } from "stream";

export function nodeStreamBody(filePath: string, start?: number, end?: number) {
  const nodeStream =
    start !== undefined && end !== undefined
      ? fs.createReadStream(filePath, { start, end })
      : fs.createReadStream(filePath);
  return Readable.toWeb(nodeStream) as unknown as BodyInit;
}

export function parseRange(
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
