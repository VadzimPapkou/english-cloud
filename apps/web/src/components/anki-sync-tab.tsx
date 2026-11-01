"use client";

import { useCallback, useEffect, useState } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";

type Status = {
  ok: boolean;
  ankiConnect: { ok: boolean; version?: number; error?: string };
  ankiConnectUrl: string;
  syncPublicUrl: string;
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

export function AnkiSyncTab() {
  const [status, setStatus] = useState<Status | null>(null);
  const [busy, setBusy] = useState(false);

  const refresh = useCallback(async () => {
    const res = await fetch("/api/anki/status");
    const data = await res.json();
    if (!res.ok || !data.ok) {
      toast.error(data.error || "status failed");
      return;
    }
    setStatus(data);
  }, []);

  useEffect(() => {
    void refresh();
  }, [refresh]);

  async function forceSync() {
    setBusy(true);
    try {
      const res = await fetch("/api/anki/sync", { method: "POST" });
      const data = await res.json();
      if (!res.ok || !data.ok) {
        toast.error(data.error || "sync failed");
      } else {
        toast.success("Force sync completed");
      }
      await refresh();
    } catch (e) {
      toast.error(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className="flex flex-col gap-4">
      <div className="rounded-xl border bg-card p-5">
        <h2 className="font-[family-name:var(--font-heading)] text-xl">
          Self-hosted Anki sync
        </h2>
        <p className="mt-1 text-sm text-muted-foreground">
          Point Anki desktop / AnkiDroid / AnkiMobile at this sync server.
          Headless AnkiConnect in Docker syncs on a timer and after card creates.
        </p>

        <dl className="mt-4 grid gap-3 text-sm sm:grid-cols-2">
          <div>
            <dt className="text-muted-foreground">Sync URL</dt>
            <dd className="break-all font-mono">
              {status?.syncPublicUrl || "…"}
            </dd>
          </div>
          <div>
            <dt className="text-muted-foreground">Credentials</dt>
            <dd className="font-mono">
              {status ? `${status.syncUser} / ${status.syncPass}` : "…"}
            </dd>
          </div>
          <div>
            <dt className="text-muted-foreground">AnkiConnect</dt>
            <dd>
              {status?.ankiConnect.ok
                ? `ok · v${status.ankiConnect.version}`
                : status?.ankiConnect.error || "checking…"}
            </dd>
          </div>
          <div>
            <dt className="text-muted-foreground">Last sync event</dt>
            <dd>
              {status?.lastSync
                ? `${status.lastSync.status} · ${status.lastSync.kind} · ${status.lastSync.created_at}`
                : "none yet"}
            </dd>
          </div>
        </dl>

        <ol className="mt-4 list-decimal pl-5 text-sm text-muted-foreground">
          <li className="mb-1">
            Open Anki → Preferences → Syncing → self-hosted sync server URL
          </li>
          <li className="mb-1">
            Username <code>admin</code>, password <code>admin</code>
          </li>
          <li>
            Sync once from your device, then use Force sync here if needed
          </li>
        </ol>

        <div className="mt-5 flex flex-wrap gap-2">
          <Button type="button" onClick={forceSync} disabled={busy}>
            {busy ? "Syncing…" : "Force sync"}
          </Button>
          <Button
            type="button"
            variant="outline"
            onClick={() => void refresh()}
          >
            Refresh status
          </Button>
        </div>
      </div>
    </section>
  );
}
