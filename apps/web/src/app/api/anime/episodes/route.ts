import { NextRequest, NextResponse } from "next/server";
import { requireUser, unauthorized } from "@/lib/auth";
import { listEpisodesWithCache } from "@/lib/anime/episodes";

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
    const episodes = await listEpisodesWithCache(sourceId);
    return NextResponse.json({ ok: true, episodes });
  } catch (err) {
    return NextResponse.json(
      { ok: false, error: err instanceof Error ? err.message : String(err) },
      { status: 502 },
    );
  }
}
