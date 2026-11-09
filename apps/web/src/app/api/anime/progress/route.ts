import { NextRequest, NextResponse } from "next/server";
import { anilistMedia, pickAnilistTitle } from "@/lib/anime/anilist";
import { requireUser, unauthorized } from "@/lib/auth";
import {
  listUserAnimeProgress,
  upsertUserAnimeProgress,
} from "@/lib/db/anime-progress";

export const runtime = "nodejs";

function serialize(
  row: Awaited<ReturnType<typeof listUserAnimeProgress>>[number],
) {
  return {
    sourceId: row.source_id,
    title: row.title,
    coverImage: row.cover_image,
    lastEpisode: row.last_episode,
    lastMode: row.last_mode,
    updatedAt: row.updated_at,
  };
}

export async function GET() {
  const user = await requireUser();
  if (!user) return unauthorized();

  const rows = await listUserAnimeProgress(user.id);
  return NextResponse.json({
    ok: true,
    items: rows.map(serialize),
  });
}

export async function POST(request: NextRequest) {
  const user = await requireUser();
  if (!user) return unauthorized();

  let body: {
    sourceId?: string;
    title?: string;
    episode?: string;
    mode?: string;
    coverImage?: string | null;
  };
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ ok: false, error: "invalid json" }, { status: 400 });
  }

  const sourceId = body.sourceId?.trim();
  const episode = String(body.episode ?? "").trim();
  const mode = body.mode === "sub" ? "sub" : "dub";
  let title = body.title?.trim() || "";
  let coverImage = body.coverImage?.trim() || null;

  if (!sourceId || !episode) {
    return NextResponse.json(
      { ok: false, error: "sourceId, episode required" },
      { status: 400 },
    );
  }

  if (!title || !coverImage) {
    try {
      const media = await anilistMedia(sourceId);
      if (media) {
        if (!title) title = pickAnilistTitle(media);
        if (!coverImage) {
          coverImage =
            media.coverImage.extraLarge || media.coverImage.large || null;
        }
      }
    } catch {
      // Title/cover are best-effort from AniList.
    }
  }

  if (!title) {
    return NextResponse.json(
      { ok: false, error: "could not resolve title" },
      { status: 400 },
    );
  }

  const row = await upsertUserAnimeProgress({
    userId: user.id,
    sourceId,
    title,
    coverImage,
    lastEpisode: episode,
    lastMode: mode,
  });

  return NextResponse.json({ ok: true, item: serialize(row) });
}
