"use client";

import { useCallback, useEffect, useState } from "react";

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
  const [message, setMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const refresh = useCallback(async () => {
    const res = await fetch("/api/anki/status");
    const data = await res.json();
    if (!res.ok || !data.ok) {
      setError(data.error || "status failed");
      return;
    }
    setStatus(data);
    setError(null);
  }, []);

  useEffect(() => {
    void refresh();
  }, [refresh]);

  async function forceSync() {
    setBusy(true);
    setMessage(null);
    setError(null);
    try {
      const res = await fetch("/api/anki/sync", { method: "POST" });
      const data = await res.json();
      if (!res.ok || !data.ok) {
        setError(data.error || "sync failed");
      } else {
        setMessage("Force sync completed");
      }
      await refresh();
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className="space-y-4">
      <div className="rounded-2xl border border-[var(--color-border)] bg-[var(--color-card)] p-5">
        <h2 className="font-[family-name:var(--font-heading)] text-xl">
          Self-hosted Anki sync
        </h2>
        <p className="mt-1 text-sm text-[var(--color-muted-foreground)]">
          Point Anki desktop / AnkiDroid / AnkiMobile at this sync server. Headless
          AnkiConnect in Docker syncs on a timer and after card creates.
        </p>

        <dl className="mt-4 grid gap-3 text-sm sm:grid-cols-2">
          <div>
            <dt className="text-[var(--color-muted-foreground)]">Sync URL</dt>
            <dd className="break-all font-mono">
              {status?.syncPublicUrl || "…"}
            </dd>
          </div>
          <div>
            <dt className="text-[var(--color-muted-foreground)]">Credentials</dt>
            <dd className="font-mono">
              {status ? `${status.syncUser} / ${status.syncPass}` : "…"}
            </dd>
          </div>
          <div>
            <dt className="text-[var(--color-muted-foreground)]">AnkiConnect</dt>
            <dd>
              {status?.ankiConnect.ok
                ? `ok · v${status.ankiConnect.version}`
                : status?.ankiConnect.error || "checking…"}
            </dd>
          </div>
          <div>
            <dt className="text-[var(--color-muted-foreground)]">Last sync event</dt>
            <dd>
              {status?.lastSync
                ? `${status.lastSync.status} · ${status.lastSync.kind} · ${status.lastSync.created_at}`
                : "none yet"}
            </dd>
          </div>
        </dl>

        <ol className="mt-4 list-decimal space-y-1 pl-5 text-sm text-[var(--color-muted-foreground)]">
          <li>Open Anki → Preferences → Syncing → self-hosted sync server URL</li>
          <li>
            Username <code>admin</code>, password <code>admin</code>
          </li>
          <li>Sync once from your device, then use Force sync here if needed</li>
        </ol>

        <div className="mt-5 flex flex-wrap gap-2">
          <button
            type="button"
            onClick={forceSync}
            disabled={busy}
            className="rounded-lg bg-[var(--color-accent)] px-4 py-2 text-sm font-medium text-[var(--color-accent-foreground)] disabled:opacity-60"
          >
            {busy ? "Syncing…" : "Force sync"}
          </button>
          <button
            type="button"
            onClick={() => void refresh()}
            className="rounded-lg border border-[var(--color-border)] bg-white px-4 py-2 text-sm"
          >
            Refresh status
          </button>
        </div>
        {message ? <p className="mt-3 text-sm text-teal-800">{message}</p> : null}
        {error ? (
          <p className="mt-3 text-sm text-[var(--color-danger)]">{error}</p>
        ) : null}
      </div>
    </section>
  );
}
