"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { AnkiSyncTab } from "@/components/anki-sync-tab";
import { VideoTab } from "@/components/video-tab";

type Tab = "video" | "anki";

type Me = { id: number; username: string; base_level: string };

export function AppShell() {
  const router = useRouter();
  const [tab, setTab] = useState<Tab>("video");
  const [me, setMe] = useState<Me | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const res = await fetch("/api/auth/me");
        const data = await res.json();
        if (!res.ok || !data.ok) {
          router.replace("/login");
          return;
        }
        if (!cancelled) setMe(data.user);
      } catch (e) {
        if (!cancelled) setError(e instanceof Error ? e.message : String(e));
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [router]);

  async function logout() {
    await fetch("/api/auth/logout", { method: "POST" });
    router.replace("/login");
    router.refresh();
  }

  if (error) {
    return <main className="p-6 text-[var(--color-danger)]">{error}</main>;
  }
  if (!me) {
    return <main className="p-6 text-[var(--color-muted-foreground)]">Loading…</main>;
  }

  return (
    <div className="mx-auto flex min-h-full w-full max-w-6xl flex-col px-3 pb-8 pt-4 sm:px-5">
      <header className="flex flex-wrap items-center justify-between gap-3 border-b border-[var(--color-border)] pb-3">
        <div>
          <h1 className="font-[family-name:var(--font-heading)] text-2xl tracking-tight sm:text-3xl">
            English Cloud
          </h1>
          <p className="text-sm text-[var(--color-muted-foreground)]">
            {me.username} · base {me.base_level}
          </p>
        </div>
        <div className="flex items-center gap-2">
          <nav className="flex rounded-xl border border-[var(--color-border)] bg-[var(--color-card)] p-1">
            {(
              [
                ["video", "Video"],
                ["anki", "Anki sync"],
              ] as const
            ).map(([id, label]) => (
              <button
                key={id}
                type="button"
                onClick={() => setTab(id)}
                className={`rounded-lg px-3 py-1.5 text-sm font-medium ${
                  tab === id
                    ? "bg-[var(--color-accent)] text-[var(--color-accent-foreground)]"
                    : "text-[var(--color-muted-foreground)]"
                }`}
              >
                {label}
              </button>
            ))}
          </nav>
          <button
            type="button"
            onClick={logout}
            className="rounded-lg border border-[var(--color-border)] bg-white px-3 py-1.5 text-sm"
          >
            Log out
          </button>
        </div>
      </header>

      <div className="mt-4 flex-1">
        {tab === "video" ? <VideoTab /> : <AnkiSyncTab />}
      </div>
    </div>
  );
}
