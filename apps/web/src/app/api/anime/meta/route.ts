import { NextResponse } from "next/server";
import { requireUser, unauthorized } from "@/lib/auth";
import {
  ANILIST_FORMATS,
  ANILIST_GENRES,
  ANILIST_SEASONS,
  ANILIST_SORTS,
  ANILIST_STATUSES,
} from "@/lib/anime/anilist";

export const runtime = "nodejs";

export async function GET() {
  const user = await requireUser();
  if (!user) return unauthorized();

  const year = new Date().getFullYear();
  const years = Array.from({ length: 40 }, (_, i) => year - i);

  return NextResponse.json({
    ok: true,
    genres: ANILIST_GENRES,
    formats: ANILIST_FORMATS,
    statuses: ANILIST_STATUSES,
    seasons: ANILIST_SEASONS,
    sorts: ANILIST_SORTS,
    years,
  });
}
