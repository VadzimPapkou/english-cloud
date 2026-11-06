import { NextRequest, NextResponse } from "next/server";
import { requireUser, unauthorized } from "@/lib/auth";
import { getEpisodeFile, touchEpisodeFile } from "@/lib/anime/db";
import {
  fetchProxied,
  preferDefaultAudio,
  proxyUrlFor,
} from "@/lib/anime/hls-proxy";
import {
  isStreamMarker,
  resolvePlayback,
} from "@/lib/anime/stream-resolve";
import { sweepAnimeCache } from "@/lib/anime/sweep";

export const runtime = "nodejs";
export const maxDuration = 60;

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

  if (!isStreamMarker(row.video_path)) {
    return NextResponse.json(
      {
        ok: false,
        error:
          "Legacy local cache entry — re-open the episode to resolve a stream",
      },
      { status: 410 },
    );
  }

  await touchEpisodeFile(id);

  try {
    const playback = await resolvePlayback({
      sourceId: row.source_id,
      episode: row.episode,
      mode: row.mode,
    });

    // Direct mp4: redirect through signed proxy (single hop).
    if (!playback.isM3U8) {
      const url = proxyUrlFor(playback.masterUrl, playback.referer);
      return NextResponse.redirect(new URL(url, request.url), 302);
    }

    const proxied = await fetchProxied({
      url: playback.masterUrl,
      referer: playback.referer,
    });

    // KAA packs JP+EN (+others) in one master with Japanese DEFAULT=YES.
    // Prefer English audio for dub rows so the player is not stuck on JP.
    const masterText =
      row.mode === "dub"
        ? preferDefaultAudio(proxied.body.toString("utf8"), ["eng", "en"])
        : preferDefaultAudio(proxied.body.toString("utf8"), ["jpn", "ja", "jp"]);
    const body = Buffer.from(masterText, "utf8");

    return new NextResponse(new Uint8Array(body), {
      status: 200,
      headers: {
        "Content-Type": proxied.contentType,
        "Cache-Control": "private, max-age=60",
        "Access-Control-Allow-Origin": request.headers.get("origin") || "*",
      },
    });
  } catch (err) {
    return NextResponse.json(
      {
        ok: false,
        error: err instanceof Error ? err.message : String(err),
      },
      { status: 502 },
    );
  }
}
