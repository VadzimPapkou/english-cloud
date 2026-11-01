import { NextResponse } from "next/server";
import { requireUser, unauthorized } from "@/lib/auth";
import { pingAnki } from "@/lib/anki";
import { lastSyncEvent } from "@/lib/db/sync";
import { ankiConnectUrl, ankiSyncPublicUrl } from "@/lib/env";

export async function GET() {
  const user = await requireUser();
  if (!user) return unauthorized();
  const ping = await pingAnki();
  const last = await lastSyncEvent().catch(() => null);
  return NextResponse.json({
    ok: true,
    ankiConnect: ping,
    ankiConnectUrl: ankiConnectUrl(),
    syncPublicUrl: ankiSyncPublicUrl(),
    syncUser: process.env.ANKI_SYNC_USER || "admin",
    syncPass: process.env.ANKI_SYNC_PASS || "admin",
    lastSync: last,
  });
}
