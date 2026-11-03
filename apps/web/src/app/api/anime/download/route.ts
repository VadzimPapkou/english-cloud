import { NextRequest, NextResponse } from "next/server";
import { requireUser, unauthorized } from "@/lib/auth";
import {
  findEpisodeFile,
  setEpisodeStatus,
  upsertEpisodeQueued,
  type EpisodeMode,
} from "@/lib/anime/db";
import { enqueueDownload, downloadInFlight } from "@/lib/anime/download";
import { getDownloadProgress } from "@/lib/anime/progress";
import { isStreamMarker } from "@/lib/anime/stream-resolve";
import { sweepAnimeCache } from "@/lib/anime/sweep";

export const runtime = "nodejs";
export const maxDuration = 300;

export async function POST(request: NextRequest) {
  const user = await requireUser();
  if (!user) return unauthorized();

  void sweepAnimeCache();

  let body: {
    sourceId?: string;
    title?: string;
    episode?: string;
    mode?: string;
  };
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ ok: false, error: "invalid json" }, { status: 400 });
  }

  const sourceId = body.sourceId?.trim();
  const title = body.title?.trim();
  const episode = String(body.episode ?? "").trim();
  const mode = (body.mode === "dub" ? "dub" : "sub") as EpisodeMode;

  if (!sourceId || !title || !episode) {
    return NextResponse.json(
      { ok: false, error: "sourceId, title, episode required" },
      { status: 400 },
    );
  }

  const existing = await findEpisodeFile({ sourceId, episode, mode });
  if (existing?.status === "ready" && isStreamMarker(existing.video_path)) {
    return NextResponse.json({
      ok: true,
      item: serialize(existing),
      started: false,
    });
  }

  // Legacy local-file rows or broken ready → re-resolve.
  if (
    existing?.status === "ready" &&
    !isStreamMarker(existing.video_path)
  ) {
    await setEpisodeStatus(existing.id, {
      status: "queued",
      videoPath: null,
      bytes: null,
      error: null,
      clearFile: true,
    });
  }

  const row = await upsertEpisodeQueued({ sourceId, title, episode, mode });

  if (row.status === "error" || row.status === "queued") {
    enqueueDownload(row.id);
  } else if (row.status === "downloading" && !downloadInFlight(row.id)) {
    enqueueDownload(row.id);
  }

  const fresh = (await findEpisodeFile({ sourceId, episode, mode })) ?? row;

  return NextResponse.json({
    ok: true,
    item: serialize(fresh),
    started: downloadInFlight(fresh.id) || fresh.status === "downloading",
  });
}

function serialize(r: {
  id: number;
  source_id: string;
  title: string;
  episode: string;
  mode: string;
  status: string;
  bytes: string | null;
  error: string | null;
  last_used_at: Date;
  video_path: string | null;
}) {
  const progress = getDownloadProgress(r.id);
  return {
    id: r.id,
    sourceId: r.source_id,
    title: r.title,
    episode: r.episode,
    mode: r.mode,
    status: r.status,
    bytes: r.bytes ? Number(r.bytes) : null,
    error: r.error,
    lastUsedAt: r.last_used_at,
    videoUrl: r.status === "ready" ? `/api/anime/cache/${r.id}/video` : null,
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
  };
}
