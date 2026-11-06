"use client";

import { useCallback, useEffect, useState } from "react";
import { Database, Loader2, RefreshCw } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";

type Status = {
  words: number;
  canSeed: boolean;
};

async function readJson(res: Response) {
  const text = await res.text();
  if (!text) return null;
  try {
    return JSON.parse(text) as {
      ok?: boolean;
      error?: string;
      words?: number;
      canSeed?: boolean;
      seeded?: boolean;
      total?: number;
      skipped?: string | null;
    };
  } catch {
    return null;
  }
}

export function AdminPanel({ canSeed }: { canSeed: boolean }) {
  const [status, setStatus] = useState<Status | null>(null);
  const [loadingStatus, setLoadingStatus] = useState(true);
  const [seeding, setSeeding] = useState(false);

  const refresh = useCallback(async () => {
    setLoadingStatus(true);
    try {
      const res = await fetch("/api/admin/seed-words");
      const data = await readJson(res);
      if (!res.ok || !data?.ok) {
        toast.error(data?.error || `status failed (${res.status})`);
        return;
      }
      setStatus({
        words: data.words ?? 0,
        canSeed: data.canSeed ?? canSeed,
      });
    } catch (err) {
      toast.error(err instanceof Error ? err.message : String(err));
    } finally {
      setLoadingStatus(false);
    }
  }, [canSeed]);

  useEffect(() => {
    void refresh();
  }, [refresh]);

  async function runSeed(replace: boolean) {
    if (seeding) return;
    setSeeding(true);
    try {
      const res = await fetch("/api/admin/seed-words", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ replace }),
      });
      const data = await readJson(res);
      if (!res.ok || !data?.ok) {
        toast.error(data?.error || `seed failed (${res.status})`);
        return;
      }
      if (data.seeded) {
        toast.success(`Seeded ${data.total ?? 0} words`);
      } else {
        toast.message(data.skipped || "Seed skipped");
      }
      await refresh();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : String(err));
    } finally {
      setSeeding(false);
    }
  }

  const words = status?.words;
  const seedEnabled = (status?.canSeed ?? canSeed) && !seeding;

  return (
    <div className="mt-4 flex flex-col gap-6">
      <div className="flex flex-col gap-3 rounded-xl bg-secondary/60 p-5">
        <div className="flex items-start justify-between gap-3">
          <div className="flex flex-col gap-1">
            <Label>Vocabulary</Label>
            <p className="text-sm text-muted-foreground">
              Seed inserts missing lemmas only (
              <code>ON CONFLICT DO NOTHING</code>). Replace wipes the table
              first.
            </p>
          </div>
          <Button
            type="button"
            variant="ghost"
            size="icon"
            className="shrink-0 rounded-full"
            disabled={loadingStatus || seeding}
            onClick={() => void refresh()}
            aria-label="Refresh word count"
          >
            <RefreshCw
              className={loadingStatus ? "size-4 animate-spin" : "size-4"}
            />
          </Button>
        </div>

        <p className="text-sm tabular-nums text-foreground">
          {loadingStatus && status === null
            ? "Counting…"
            : `${words ?? "—"} words in database`}
        </p>

        {canSeed || status?.canSeed ? (
          <div className="flex flex-wrap gap-2">
            <Button
              type="button"
              className="rounded-full"
              disabled={!seedEnabled}
              onClick={() => void runSeed(false)}
            >
              {seeding ? (
                <Loader2 className="size-4 animate-spin" />
              ) : (
                <Database className="size-4" />
              )}
              {seeding ? "Seeding…" : "Seed"}
            </Button>
            <Button
              type="button"
              variant="outline"
              className="rounded-full"
              disabled={!seedEnabled}
              onClick={() => {
                if (
                  !window.confirm(
                    "Replace all rows in words with the CSV? This cannot be undone.",
                  )
                ) {
                  return;
                }
                void runSeed(true);
              }}
            >
              Replace all
            </Button>
          </div>
        ) : (
          <p className="text-sm text-muted-foreground">
            You can open admin, but need the <code>words.seed</code> permission
            to run seed.
          </p>
        )}
      </div>
    </div>
  );
}
