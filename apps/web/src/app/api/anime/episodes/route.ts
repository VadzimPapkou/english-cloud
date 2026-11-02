import { NextRequest, NextResponse } from "next/server";
import { requireUser, unauthorized } from "@/lib/auth";
import { listEpisodes } from "@/lib/anime/hianime";
import { findEpisodeFile } from "@/lib/anime/db";

export const runtime = "nodejs";

export async function GET(request: NextRequest) {
  const user = await requireUser();
  if (!user) return unauthorized();

  const sourceId = request.nextUrl.searchParams.get("sourceId")?.trim();
  if (!sourceId) {
    return NextResponse.json(
      { ok: false, error: "sourceId required" },
      { status: 400 },
    );
  }

  try {
    const episodes = await listEpisodes(sourceId);
    const withCache = await Promise.all(
      episodes.map(async (ep) => {
        const sub = await findEpisodeFile({
          sourceId,
          episode: ep.number,
          mode: "sub",
        });
        const dub = await findEpisodeFile({
          sourceId,
          episode: ep.number,
          mode: "dub",
        });
        return {
          ...ep,
          cache: {
            sub: sub
              ? { id: sub.id, status: sub.status, lastUsedAt: sub.last_used_at }
              : null,
            dub: dub
              ? { id: dub.id, status: dub.status, lastUsedAt: dub.last_used_at }
              : null,
          },
        };
      }),
    );
    return NextResponse.json({ ok: true, episodes: withCache });
  } catch (err) {
    return NextResponse.json(
      { ok: false, error: err instanceof Error ? err.message : String(err) },
      { status: 502 },
    );
  }
}
