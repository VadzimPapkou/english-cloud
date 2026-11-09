import { NextRequest, NextResponse } from "next/server";
import { requireUser, unauthorized } from "@/lib/auth";
import {
  findEpisodeFile,
  setEpisodeStatus,
  upsertEpisodeQueued,
  type EpisodeMode,
} from "@/lib/anime/db";
import { resolveEpisode } from "@/lib/anime/download";
import { isStreamMarker } from "@/lib/anime/stream-resolve";
import { resolveAnimeTitle } from "@/lib/anime/title";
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
  const episode = String(body.episode ?? "").trim();
  const mode = (body.mode === "sub" ? "sub" : "dub") as EpisodeMode;

  if (!sourceId || !episode) {
    return NextResponse.json(
      { ok: false, error: "sourceId, episode required" },
      { status: 400 },
    );
  }

  const title = body.title?.trim() || (await resolveAnimeTitle(sourceId));

  const existing = await findEpisodeFile({ sourceId, episode, mode });
  if (existing?.status === "ready" && isStreamMarker(existing.video_path)) {
    return NextResponse.json({
      ok: true,
      item: serialize(existing),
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

  // Stuck downloading from a killed background job → re-queue.
  if (existing?.status === "downloading") {
    await setEpisodeStatus(existing.id, {
      status: "queued",
      error: null,
    });
  }

  const row = await upsertEpisodeQueued({ sourceId, title, episode, mode });

  if (!(row.status === "ready" && isStreamMarker(row.video_path))) {
    await resolveEpisode(row.id);
  }

  const fresh = (await findEpisodeFile({ sourceId, episode, mode })) ?? row;

  return NextResponse.json({
    ok: true,
    item: serialize(fresh),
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
  };
}
