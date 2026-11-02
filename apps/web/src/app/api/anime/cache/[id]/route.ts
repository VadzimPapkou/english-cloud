import { NextRequest, NextResponse } from "next/server";
import { requireUser, unauthorized } from "@/lib/auth";
import { getEpisodeFile } from "@/lib/anime/db";
import { downloadInFlight } from "@/lib/anime/download";
import { getDownloadProgress } from "@/lib/anime/progress";

export const runtime = "nodejs";

type Ctx = { params: Promise<{ id: string }> };

export async function GET(_request: NextRequest, ctx: Ctx) {
  const user = await requireUser();
  if (!user) return unauthorized();

  const id = Number((await ctx.params).id);
  if (!Number.isFinite(id)) {
    return NextResponse.json({ ok: false, error: "bad id" }, { status: 400 });
  }

  const row = await getEpisodeFile(id);
  if (!row) {
    return NextResponse.json({ ok: false, error: "not found" }, { status: 404 });
  }

  const progress = getDownloadProgress(row.id);

  return NextResponse.json({
    ok: true,
    item: {
      id: row.id,
      sourceId: row.source_id,
      title: row.title,
      episode: row.episode,
      mode: row.mode,
      status: row.status,
      bytes: row.bytes ? Number(row.bytes) : null,
      error: row.error,
      lastUsedAt: row.last_used_at,
      downloading: downloadInFlight(row.id),
      videoUrl:
        row.status === "ready" ? `/api/anime/cache/${row.id}/video` : null,
      progress: progress
        ? {
            pct: progress.pct,
            downloadedBytes: progress.downloadedBytes,
            totalBytes: progress.totalBytes,
            speedBps: progress.speedBps,
            etaSec: progress.etaSec,
            phase: progress.phase,
          }
        : null,
    },
  });
}
