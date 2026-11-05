import { NextRequest, NextResponse } from "next/server";
import { requireUser, unauthorized } from "@/lib/auth";
import { getSubtitle, touchSubtitle } from "@/lib/anime/db";

export const runtime = "nodejs";

type Ctx = { params: Promise<{ id: string }> };

export async function GET(request: NextRequest, ctx: Ctx) {
  const user = await requireUser();
  if (!user) return unauthorized();

  const id = Number((await ctx.params).id);
  if (!Number.isFinite(id)) {
    return NextResponse.json({ ok: false, error: "bad id" }, { status: 400 });
  }

  const sub = await getSubtitle(id);
  if (!sub) {
    return NextResponse.json({ ok: false, error: "not found" }, { status: 404 });
  }

  await touchSubtitle(id);

  const asJson = request.nextUrl.searchParams.get("format") === "json";
  if (asJson) {
    return NextResponse.json({
      ok: true,
      item: {
        id: sub.id,
        label: sub.label,
        lang: sub.lang,
        providerId: sub.provider_id,
        providerRef: sub.provider_ref,
        content: sub.content,
      },
    });
  }

  return new NextResponse(sub.content, {
    status: 200,
    headers: {
      "Content-Type": "text/vtt; charset=utf-8",
      "Cache-Control": "private, no-store",
    },
  });
}
