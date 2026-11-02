"use client";

import { useCallback, useEffect, useState } from "react";
import { CheckIcon, CopyIcon } from "lucide-react";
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

function CopyField({
  label,
  value,
}: {
  label: string;
  value: string;
}) {
  const [copied, setCopied] = useState(false);

  async function copy() {
    try {
      await navigator.clipboard.writeText(value);
      setCopied(true);
      toast.success(`Copied ${label}`);
      window.setTimeout(() => setCopied(false), 1500);
    } catch {
      toast.error("Copy failed");
    }
  }

  return (
    <div className="flex flex-col gap-1">
      <div className="text-muted-foreground">{label}</div>
      <div className="flex items-start gap-2">
        <code className="min-w-0 flex-1 break-all font-mono text-sm">
          {value}
        </code>
        <Button
          type="button"
          variant="ghost"
          size="icon"
          className="size-8 shrink-0"
          aria-label={`Copy ${label}`}
          onClick={() => void copy()}
        >
          {copied ? (
            <CheckIcon className="size-3.5" />
          ) : (
            <CopyIcon className="size-3.5" />
          )}
        </Button>
      </div>
    </div>
  );
}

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

        <div className="mt-4 grid gap-3 text-sm sm:grid-cols-2">
          <CopyField label="Sync URL" value={syncUrl} />
          <div>
            <div className="text-muted-foreground">Sync server</div>
            <div>
              {status == null
                ? "checking…"
                : syncUp
                  ? "reachable"
                  : `down — ${status.syncServer.ok === false ? status.syncServer.error : "unreachable"}`}
            </div>
          </div>
          <CopyField label="Username" value={user} />
          <CopyField label="Password" value={pass} />
          <div>
            <div className="text-muted-foreground">AnkiConnect</div>
            <div>
              {status?.ankiConnect.ok
                ? `ok · v${status.ankiConnect.version}`
                : status?.ankiConnect.error || "checking…"}
            </div>
          </div>
          <div>
            <div className="text-muted-foreground">Last sync event</div>
            <div>
              {status?.lastSync
                ? `${status.lastSync.status} · ${status.lastSync.kind} · ${status.lastSync.created_at}`
                : "none yet"}
            </div>
          </div>
        </div>

        {!syncUp && status ? (
          <p className="mt-4 rounded-lg border border-amber-500/40 bg-amber-500/10 px-3 py-2 text-sm">
            Sync server is down — login will fail. Start it with{" "}
            <code className="font-mono">npm run anki:syncserver</code> or{" "}
            <code className="font-mono">docker compose up anki-sync</code>.
          </p>
        ) : null}

        <ol className="mt-5 list-decimal space-y-2.5 pl-5 text-sm leading-snug">
          <li>
            Confirm sync server status above says{" "}
            <strong className="font-medium">reachable</strong>.
          </li>
          <li>
            Anki Desktop → Preferences → Syncing → Self-hosted sync server —
            paste the Sync URL (copy button above).
          </li>
          <li>If logged into real AnkiWeb, log out first.</li>
          <li>
            Sync (top right) or Preferences → Syncing → account — use Username
            and Password from above (copy buttons).
          </li>
          <li>
            First sync: choose Upload or Download. After creating cards in
            Video, use Force sync here.
          </li>
        </ol>

        <details className="mt-4 rounded-lg bg-background/40 px-3 py-2 text-sm">
          <summary className="cursor-pointer font-medium text-foreground">
            Why does Anki say “Email / AnkiWeb”?
          </summary>
          <p className="mt-2 text-muted-foreground">
            Anki always labels the login dialog “Email / AnkiWeb” — even for a
            self-hosted server. Put the sync username there (not a real email
            and not an ankiweb.net account).
          </p>
        </details>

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
