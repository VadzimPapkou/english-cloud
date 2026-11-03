import { NextResponse } from "next/server";
import { requireUser, unauthorized } from "@/lib/auth";
import { getAnkiStatus } from "@/lib/anki/status";

export async function GET() {
  const user = await requireUser();
  if (!user) return unauthorized();
  const status = await getAnkiStatus();
  return NextResponse.json(status);
}
