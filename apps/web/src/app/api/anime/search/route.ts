import { NextRequest, NextResponse } from "next/server";
import { requireUser, unauthorized } from "@/lib/auth";
import {
  ANILIST_FORMATS,
  ANILIST_SEASONS,
  ANILIST_SORTS,
  ANILIST_STATUSES,
  anilistCatalog,
  mediaToSearchHit,
  type AnilistFormat,
  type AnilistSeason,
  type AnilistSort,
  type AnilistStatus,
} from "@/lib/anime/anilist";
import { sweepAnimeCache } from "@/lib/anime/sweep";

export const runtime = "nodejs";

function pick<T extends string>(
  raw: string | null,
  allowed: readonly T[],
): T | undefined {
  if (!raw) return undefined;
  return (allowed as readonly string[]).includes(raw) ? (raw as T) : undefined;
}

export async function GET(request: NextRequest) {
  const user = await requireUser();
  if (!user) return unauthorized();

  void sweepAnimeCache();

  const sp = request.nextUrl.searchParams;
  const q = sp.get("q")?.trim() || "";
  const page = Math.max(1, Number(sp.get("page") || "1") || 1);
  const perPage = Math.min(50, Math.max(1, Number(sp.get("perPage") || "24") || 24));
  const sort = pick(sp.get("sort"), ANILIST_SORTS) || "TRENDING_DESC";
  const genre = sp.get("genre")?.trim() || undefined;
  const format = pick(sp.get("format"), ANILIST_FORMATS);
  const status = pick(sp.get("status"), ANILIST_STATUSES);
  const season = pick(sp.get("season"), ANILIST_SEASONS);
  const seasonYearRaw = sp.get("seasonYear");
  const seasonYear = seasonYearRaw ? Number(seasonYearRaw) : undefined;

  if (q && q.length < 2) {
    return NextResponse.json(
      { ok: false, error: "query must be at least 2 characters" },
      { status: 400 },
    );
  }

  try {
    const catalog = await anilistCatalog({
      search: q || undefined,
      page,
      perPage,
      sort: sort as AnilistSort,
      genre,
      format: format as AnilistFormat | undefined,
      status: status as AnilistStatus | undefined,
      season: season as AnilistSeason | undefined,
      seasonYear:
        seasonYear && Number.isFinite(seasonYear) ? seasonYear : undefined,
    });

    return NextResponse.json({
      ok: true,
      results: catalog.media.map(mediaToSearchHit),
      pageInfo: catalog.pageInfo,
    });
  } catch (err) {
    return NextResponse.json(
      { ok: false, error: err instanceof Error ? err.message : String(err) },
      { status: 502 },
    );
  }
}
