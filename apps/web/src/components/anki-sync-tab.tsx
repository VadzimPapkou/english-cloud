"use client";

import { useCallback, useEffect, useState } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";

type Status = {
  ok: boolean;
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

  const user = status?.syncUser || "admin";
  const pass = status?.syncPass || "admin";
  const syncUrl = status?.syncPublicUrl || "http://localhost:8080/";
  const syncUp = status?.syncServer?.ok === true;

  return (
    <section className="flex flex-col gap-4">
      <div className="max-w-3xl rounded-xl bg-secondary/50 p-5 sm:p-6">
        <h2 className="text-xl font-medium tracking-tight">
          Self-hosted Anki sync
        </h2>
        <p className="mt-1 text-sm text-muted-foreground">
          Anki labels the login dialog “Email / AnkiWeb” even for a self-hosted
          server. Put the sync username there — not a real email and not an
          ankiweb.net account.
        </p>

        <dl className="mt-4 grid gap-3 text-sm sm:grid-cols-2">
          <div>
            <dt className="text-muted-foreground">Sync URL</dt>
            <dd className="break-all font-mono">{syncUrl}</dd>
          </div>
          <div>
            <dt className="text-muted-foreground">Sync server</dt>
            <dd>
              {status == null
                ? "checking…"
                : syncUp
                  ? "reachable"
                  : `down — ${status.syncServer.ok === false ? status.syncServer.error : "unreachable"}`}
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

        {!syncUp && status ? (
          <p className="mt-4 rounded-lg border border-amber-500/40 bg-amber-500/10 px-3 py-2 text-sm">
            Sync server is down, so login with{" "}
            <code className="font-mono">
              {user} / {pass}
            </code>{" "}
            will fail. Start it first:{" "}
            <code className="font-mono">npm run anki:syncserver</code> or{" "}
            <code className="font-mono">docker compose up anki-sync</code>.
          </p>
        ) : null}

        <ol className="mt-4 list-decimal space-y-2 pl-5 text-sm text-muted-foreground">
          <li>
            Make sure the sync server is reachable (status above must say
            reachable).
          </li>
          <li>
            Anki Desktop → Preferences → Syncing →{" "}
            <strong className="font-medium text-foreground">
              Self-hosted sync server
            </strong>
            : paste{" "}
            <code className="font-mono text-foreground">{syncUrl}</code>
          </li>
          <li>
            If you are logged into real AnkiWeb, click{" "}
            <strong className="font-medium text-foreground">Log out</strong>{" "}
            first.
          </li>
          <li>
            Click the Sync button (top right), or open Preferences → Syncing →
            AnkiWeb account. In the dialog:
            <ul className="mt-2 list-disc space-y-1 pl-5">
              <li>
                field labeled{" "}
                <strong className="font-medium text-foreground">
                  Email / AnkiWeb ID
                </strong>
                :{" "}
                <code className="font-mono text-foreground">{user}</code>{" "}
                (literally this word — not{" "}
                <code className="font-mono">admin@…</code>)
              </li>
              <li>
                <strong className="font-medium text-foreground">Password</strong>
                : <code className="font-mono text-foreground">{pass}</code>
              </li>
            </ul>
          </li>
          <li>
            On first sync choose Upload or Download, then use Force sync here
            after creating cards from Video.
          </li>
        </ol>

        <div className="mt-5 flex flex-wrap gap-2">
          <Button
            type="button"
            className="rounded-full px-5"
            onClick={forceSync}
            disabled={busy || !syncUp}
          >
            {busy ? "Syncing…" : "Force sync"}
          </Button>
          <Button
            type="button"
            variant="outline"
            className="rounded-full px-5"
            onClick={() => void refresh()}
          >
            Refresh status
          </Button>
        </div>
      </div>
    </section>
  );
}
