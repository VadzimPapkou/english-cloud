import { NextResponse } from "next/server";
import { requireUser, unauthorized } from "@/lib/auth";
import { pingAnki } from "@/lib/anki";
import { lastSyncEvent } from "@/lib/db/sync";
import { ankiConnectUrl, ankiSyncPublicUrl } from "@/lib/env";

async function pingSyncServer(url: string) {
  const base = url.endsWith("/") ? url : `${url}/`;
  try {
    const res = await fetch(base, {
      method: "GET",
      signal: AbortSignal.timeout(2500),
      redirect: "manual",
    });
    // Official syncserver answers something on /; any HTTP response means up.
    return { ok: true as const, status: res.status };
  } catch (e) {
    return {
      ok: false as const,
      error: e instanceof Error ? e.message : String(e),
    };
  }
}

export async function GET() {
  const user = await requireUser();
  if (!user) return unauthorized();
  const ping = await pingAnki();
  const syncPublicUrl = ankiSyncPublicUrl();
  const syncServer = await pingSyncServer(syncPublicUrl);
  const last = await lastSyncEvent().catch(() => null);
  return NextResponse.json({
    ok: true,
    ankiConnect: ping,
    ankiConnectUrl: ankiConnectUrl(),
    syncPublicUrl,
    syncServer,
    syncUser: process.env.ANKI_SYNC_USER || "admin",
    syncPass: process.env.ANKI_SYNC_PASS || "admin",
    lastSync: last,
  });
}
