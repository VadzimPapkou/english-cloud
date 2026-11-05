import { NextRequest, NextResponse } from "next/server";
import { requireUser, unauthorized } from "@/lib/auth";
import {
  getEpisodeFile,
  insertSubtitle,
  listSubtitleMeta,
  touchEpisodeFile,
} from "@/lib/anime/db";
import { ensureModeSubtitles } from "@/lib/anime/download";

export const runtime = "nodejs";

type Ctx = { params: Promise<{ id: string }> };

function serializeSubs(
  subs: Awaited<ReturnType<typeof listSubtitleMeta>>,
) {
  return subs.map((s) => ({
    id: s.id,
    episodeFileId: s.episode_file_id,
    lang: s.lang,
    label: s.label,
    providerId: s.provider_id,
    providerRef: s.provider_ref,
    lastUsedAt: s.last_used_at,
    createdAt: s.created_at,
    url: `/api/anime/subs/${s.id}`,
  }));
}

export async function GET(request: NextRequest, ctx: Ctx) {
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

  await touchEpisodeFile(id);

  const wantFetch =
    request.nextUrl.searchParams.get("fetch") === "1" ||
    request.nextUrl.searchParams.get("ensure") === "1";

  if (wantFetch) {
    try {
      await ensureModeSubtitles(id);
    } catch (err) {
      const subs = await listSubtitleMeta({
        sourceId: row.source_id,
        episode: row.episode,
      });
      return NextResponse.json({
        ok: true,
        items: serializeSubs(subs),
        fetchError: err instanceof Error ? err.message : String(err),
      });
    }
  }

  const subs = await listSubtitleMeta({
    sourceId: row.source_id,
    episode: row.episode,
  });

  return NextResponse.json({
    ok: true,
    items: serializeSubs(subs),
  });
}

export async function POST(request: NextRequest, ctx: Ctx) {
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

  let body: { content?: string; label?: string; lang?: string; fileName?: string };
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ ok: false, error: "invalid json" }, { status: 400 });
  }

  const content = body.content?.trim();
  if (!content || content.length < 10) {
    return NextResponse.json(
      { ok: false, error: "subtitle content required" },
      { status: 400 },
    );
  }

  const fileName = body.fileName?.toLowerCase() || "";
  if (
    fileName &&
    !fileName.endsWith(".vtt") &&
    !fileName.endsWith(".srt")
  ) {
    return NextResponse.json(
      { ok: false, error: "only .vtt / .srt supported" },
      { status: 400 },
    );
  }

  const sub = await insertSubtitle({
    episodeFileId: row.id,
    sourceId: row.source_id,
    title: row.title,
    episode: row.episode,
    lang: body.lang || "en",
    label: body.label?.trim() || body.fileName || "Upload",
    providerId: "upload",
    providerRef: body.fileName || null,
    content,
  });

  await touchEpisodeFile(id);

  return NextResponse.json({
    ok: true,
    item: {
      id: sub.id,
      label: sub.label,
      lang: sub.lang,
      providerId: sub.provider_id,
      providerRef: sub.provider_ref,
      url: `/api/anime/subs/${sub.id}`,
    },
  });
}
