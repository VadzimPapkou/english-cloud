import { NextResponse } from "next/server";
import { requireUser, unauthorized } from "@/lib/auth";
import { listEpisodeFiles } from "@/lib/anime/db";
import { animeCacheTtlHours } from "@/lib/anime/paths";
import { sweepAnimeCache } from "@/lib/anime/sweep";

export const runtime = "nodejs";

export async function GET() {
  const user = await requireUser();
  if (!user) return unauthorized();

  const sweep = await sweepAnimeCache();
  const items = await listEpisodeFiles();

  return NextResponse.json({
    ok: true,
    ttlHours: animeCacheTtlHours(),
    sweep,
    items: items.map((r) => ({
      id: r.id,
      sourceId: r.source_id,
      title: r.title,
      episode: r.episode,
      mode: r.mode,
      status: r.status,
      bytes: r.bytes ? Number(r.bytes) : null,
      error: r.error,
      lastUsedAt: r.last_used_at,
      createdAt: r.created_at,
      videoUrl:
        r.status === "ready" ? `/api/anime/cache/${r.id}/video` : null,
    })),
  });
}
