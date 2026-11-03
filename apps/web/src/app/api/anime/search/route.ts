import { NextRequest, NextResponse } from "next/server";
import { requireUser, unauthorized } from "@/lib/auth";
import { providerSearch } from "@/lib/anime/provider";
import { sweepAnimeCache } from "@/lib/anime/sweep";

export const runtime = "nodejs";

export async function GET(request: NextRequest) {
  const user = await requireUser();
  if (!user) return unauthorized();

  void sweepAnimeCache();

  const q = request.nextUrl.searchParams.get("q")?.trim() || "";
  if (q.length < 2) {
    return NextResponse.json(
      { ok: false, error: "query must be at least 2 characters" },
      { status: 400 },
    );
  }

  try {
    const results = await providerSearch(q);
    return NextResponse.json({ ok: true, results });
  } catch (err) {
    return NextResponse.json(
      { ok: false, error: err instanceof Error ? err.message : String(err) },
      { status: 502 },
    );
  }
}
