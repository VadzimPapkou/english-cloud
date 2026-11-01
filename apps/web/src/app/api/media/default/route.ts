import { NextResponse } from "next/server";
import { requireUser, unauthorized } from "@/lib/auth";
import { defaultMediaStatus } from "@/lib/default-media";

export async function GET() {
  const user = await requireUser();
  if (!user) return unauthorized();
  return NextResponse.json({ ok: true, ...defaultMediaStatus() });
}
