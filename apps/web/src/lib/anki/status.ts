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
    return { ok: true as const, status: res.status };
  } catch (e) {
    return {
      ok: false as const,
      error: e instanceof Error ? e.message : String(e),
    };
  }
}

export type AnkiStatus = {
  ok: true;
  ankiConnect: { ok: boolean; version?: number; error?: string };
  ankiConnectUrl: string;
  syncPublicUrl: string;
  syncServer: { ok: true; status: number } | { ok: false; error: string };
  syncUser: string;
  syncPass: string;
  lastSync: {
    id: number;
    kind: string;
    status: string;
    detail: string | null;
    created_at: string;
  } | null;
};

export async function getAnkiStatus(): Promise<AnkiStatus> {
  const ping = await pingAnki();
  const syncPublicUrl = ankiSyncPublicUrl();
  const syncServer = await pingSyncServer(syncPublicUrl);
  const last = await lastSyncEvent().catch(() => null);
  return {
    ok: true,
    ankiConnect: ping,
    ankiConnectUrl: ankiConnectUrl(),
    syncPublicUrl,
    syncServer,
    syncUser: process.env.ANKI_SYNC_USER || "admin",
    syncPass: process.env.ANKI_SYNC_PASS || "admin",
    lastSync: last,
  };
}
