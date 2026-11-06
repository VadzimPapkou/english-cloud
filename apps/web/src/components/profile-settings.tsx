"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { LogOut, Trash2 } from "lucide-react";
import { toast } from "sonner";
import { useAnkiBridge } from "@/components/anki-bridge-provider";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import {
  CEFR_LEVELS,
  cefrLevelColor,
  type CefrLevel,
} from "@/lib/cefr";
import { removeQueuedCard } from "@/lib/anki/queue-db";
import { cn } from "@/lib/utils";

type Me = {
  id: number;
  username: string;
  base_level: CefrLevel;
};

const LEVEL_SELECTED: Record<CefrLevel, string> = {
  A1: "bg-emerald-500/15 text-emerald-700 ring-1 ring-emerald-500/40 dark:text-emerald-300",
  A2: "bg-teal-500/15 text-teal-700 ring-1 ring-teal-500/40 dark:text-teal-300",
  B1: "bg-sky-500/15 text-sky-700 ring-1 ring-sky-500/40 dark:text-sky-300",
  B2: "bg-indigo-500/15 text-indigo-700 ring-1 ring-indigo-500/40 dark:text-indigo-300",
  C1: "bg-violet-500/15 text-violet-700 ring-1 ring-violet-500/40 dark:text-violet-300",
  C2: "bg-rose-500/15 text-rose-700 ring-1 ring-rose-500/40 dark:text-rose-300",
};

async function readJson(res: Response) {
  const text = await res.text();
  if (!text) return null;
  try {
    return JSON.parse(text) as { ok?: boolean; error?: string; user?: Me };
  } catch {
    return null;
  }
}

export function ProfileSettings({ user }: { user: Me }) {
  const router = useRouter();
  const anki = useAnkiBridge();
  const [baseLevel, setBaseLevel] = useState<CefrLevel>(user.base_level);
  const [saving, setSaving] = useState(false);
  const [loggingOut, setLoggingOut] = useState(false);

  useEffect(() => {
    setBaseLevel(user.base_level);
  }, [user.base_level]);

  async function saveLevel(next: CefrLevel) {
    if (next === baseLevel || saving) return;
    const previous = baseLevel;
    setBaseLevel(next);
    setSaving(true);
    try {
      const res = await fetch("/api/auth/me", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ base_level: next }),
      });
      const data = await readJson(res);
      if (!res.ok || !data?.ok) {
        setBaseLevel(previous);
        toast.error(data?.error || `failed to update level (${res.status})`);
        return;
      }
      toast.success(`Base level set to ${next}`);
      router.refresh();
    } catch (err) {
      setBaseLevel(previous);
      toast.error(err instanceof Error ? err.message : String(err));
    } finally {
      setSaving(false);
    }
  }

  async function logout() {
    setLoggingOut(true);
    try {
      await fetch("/api/auth/logout", { method: "POST" });
      router.replace("/login");
      router.refresh();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : String(err));
      setLoggingOut(false);
    }
  }

  const initial = user.username.slice(0, 1).toUpperCase();

  return (
    <div className="mt-4 flex flex-col gap-6">
      <div className="flex items-center gap-3 rounded-xl bg-secondary/60 p-5">
        <span
          className="flex size-12 shrink-0 items-center justify-center rounded-full bg-[#065fd4] text-lg font-medium text-white"
          aria-hidden
        >
          {initial}
        </span>
        <div className="min-w-0">
          <p className="truncate text-lg font-medium tracking-tight">
            {user.username}
          </p>
          <p className="mt-0.5 flex items-center gap-1.5 text-sm text-muted-foreground">
            <span>Current level</span>
            <span
              className={cefrLevelColor(baseLevel)?.badge ?? "cefr-badge"}
            >
              {baseLevel}
            </span>
          </p>
        </div>
      </div>

      <div className="flex flex-col gap-3 rounded-xl bg-secondary/60 p-5">
        <div className="flex flex-col gap-1">
          <Label>Base language level</Label>
          <p className="text-sm text-muted-foreground">
            Words at or below this CEFR level are treated as familiar while
            watching.
          </p>
        </div>
        <div
          className="grid grid-cols-3 gap-1 rounded-xl bg-background/70 p-1 sm:grid-cols-6"
          role="radiogroup"
          aria-label="Base language level"
          aria-disabled={saving}
        >
          {CEFR_LEVELS.map((level) => {
            const selected = level === baseLevel;
            return (
              <button
                key={level}
                type="button"
                role="radio"
                aria-checked={selected}
                disabled={saving}
                onClick={() => void saveLevel(level)}
                className={cn(
                  "h-10 rounded-lg text-sm font-semibold tracking-wide transition-colors",
                  "outline-none focus-visible:ring-3 focus-visible:ring-ring/50",
                  "disabled:pointer-events-none disabled:opacity-60",
                  selected
                    ? LEVEL_SELECTED[level]
                    : "text-muted-foreground hover:bg-secondary hover:text-foreground",
                )}
              >
                {level}
              </button>
            );
          })}
        </div>
      </div>

      <div className="flex flex-col gap-3 rounded-xl bg-secondary/60 p-5">
        <div className="flex flex-col gap-1">
          <Label>Anki queue</Label>
          <p className="text-sm text-muted-foreground">
            Cards waiting for AnkiConnect on this device only (IndexedDB — not
            stored on the server).{" "}
            {anki.online
              ? "AnkiConnect online — queue flushes automatically."
              : "AnkiConnect offline."}
          </p>
        </div>
        {anki.queue.length === 0 ? (
          <p className="text-sm text-muted-foreground">Queue is empty.</p>
        ) : (
          <ul className="flex flex-col gap-2">
            {anki.queue.map((item) => (
              <li
                key={item.id}
                className="flex items-center justify-between gap-2 rounded-lg bg-background/70 px-3 py-2 text-sm"
              >
                <div className="min-w-0">
                  <div className="truncate font-medium">{item.lemma}</div>
                  <div className="text-xs text-muted-foreground">
                    {new Date(item.createdAt).toLocaleString()}
                  </div>
                </div>
                <Button
                  type="button"
                  variant="ghost"
                  size="icon"
                  className="size-8 shrink-0"
                  aria-label={`Remove ${item.lemma} from queue`}
                  onClick={() => {
                    void (async () => {
                      await removeQueuedCard(item.id);
                      await anki.refreshQueue();
                      toast.success(`Removed “${item.lemma}” from queue`);
                    })();
                  }}
                >
                  <Trash2 className="size-3.5" />
                </Button>
              </li>
            ))}
          </ul>
        )}
        <div className="flex flex-wrap gap-2">
          <Button
            type="button"
            className="rounded-full"
            disabled={
              anki.flushing || anki.queueCount === 0 || anki.online === false
            }
            onClick={() => void anki.flush()}
          >
            {anki.flushing ? "Syncing…" : "Flush to Anki"}
          </Button>
          <Button
            type="button"
            variant="outline"
            className="rounded-full"
            onClick={() => void anki.ping()}
          >
            Ping AnkiConnect
          </Button>
        </div>
      </div>

      <div className="flex flex-col gap-3 rounded-xl bg-secondary/60 p-5">
        <div className="flex flex-col gap-1">
          <Label>Account</Label>
          <p className="text-sm text-muted-foreground">
            Sign out on this device. You can sign back in anytime.
          </p>
        </div>
        <Button
          type="button"
          variant="outline"
          className="w-fit rounded-full"
          disabled={loggingOut}
          onClick={() => void logout()}
        >
          <LogOut className="size-4" />
          {loggingOut ? "Signing out…" : "Sign out"}
        </Button>
      </div>
    </div>
  );
}
