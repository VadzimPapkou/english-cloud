import { NextResponse } from "next/server";
import { requireUser, unauthorized } from "@/lib/auth";
import { listMedia } from "@/lib/db/media";

export async function GET() {
  const user = await requireUser();
  if (!user) return unauthorized();
  const items = await listMedia(user.id);
  return NextResponse.json({
    ok: true,
    items: items.map((m) => ({ id: m.id, title: m.title, created_at: m.created_at })),
  });
}
