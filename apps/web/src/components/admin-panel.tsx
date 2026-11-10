"use client";

import { useCallback, useEffect, useState } from "react";
import { useTranslations } from "next-intl";
import { BookOpen, Database, Loader2, RefreshCw, Workflow } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";

type SeedStatus = {
  words: number;
  canSeed: boolean;
};

type WordnetStatus = {
  synsets: number;
  entries: number;
  senses: number;
  canSeed: boolean;
};

type MigrateStatus = {
  pending: string[];
  applied: string[];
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
      skipped?: string[] | string | null;
      pending?: string[];
      applied?: string[];
      synsets?: number;
      entries?: number;
      senses?: number;
      hint?: string;
    };
  } catch {
    return null;
  }
}

export function AdminPanel({ canSeed }: { canSeed: boolean }) {
  const t = useTranslations("admin");
  const [status, setStatus] = useState<SeedStatus | null>(null);
  const [wordnet, setWordnet] = useState<WordnetStatus | null>(null);
  const [migrate, setMigrate] = useState<MigrateStatus | null>(null);
  const [loadingStatus, setLoadingStatus] = useState(true);
  const [seeding, setSeeding] = useState(false);
  const [seedingWordnet, setSeedingWordnet] = useState(false);
  const [migrating, setMigrating] = useState(false);

  const refresh = useCallback(async () => {
    setLoadingStatus(true);
    try {
      const [seedRes, wordnetRes, migrateRes] = await Promise.all([
        fetch("/api/admin/seed-words"),
        fetch("/api/admin/seed-wordnet"),
        fetch("/api/admin/migrate"),
      ]);
      const seedData = await readJson(seedRes);
      const wordnetData = await readJson(wordnetRes);
      const migrateData = await readJson(migrateRes);

      if (!seedRes.ok || !seedData?.ok) {
        toast.error(seedData?.error || `status failed (${seedRes.status})`);
      } else {
        setStatus({
          words: seedData.words ?? 0,
          canSeed: seedData.canSeed ?? canSeed,
        });
      }

      if (!wordnetRes.ok || !wordnetData?.ok) {
        toast.error(
          wordnetData?.error || `wordnet status failed (${wordnetRes.status})`,
        );
      } else {
        setWordnet({
          synsets: wordnetData.synsets ?? 0,
          entries: wordnetData.entries ?? 0,
          senses: wordnetData.senses ?? 0,
          canSeed: wordnetData.canSeed ?? canSeed,
        });
      }

      if (!migrateRes.ok || !migrateData?.ok) {
        toast.error(
          migrateData?.error || `migrate status failed (${migrateRes.status})`,
        );
      } else {
        setMigrate({
          pending: migrateData.pending ?? [],
          applied: migrateData.applied ?? [],
        });
      }
    } catch (err) {
      toast.error(err instanceof Error ? err.message : String(err));
    } finally {
      setLoadingStatus(false);
    }
  }, [canSeed]);

  useEffect(() => {
    void refresh();
  }, [refresh]);

  async function runMigrate() {
    if (migrating) return;
    setMigrating(true);
    try {
      const res = await fetch("/api/admin/migrate", { method: "POST" });
      const data = await readJson(res);
      if (!res.ok || !data?.ok) {
        toast.error(data?.error || `migrate failed (${res.status})`);
        return;
      }
      const applied = data.applied ?? [];
      if (applied.length) {
        toast.success(
          t("appliedToast", {
            count: applied.length,
            files: applied.join(", "),
          }),
        );
      } else {
        toast.message(t("upToDate"));
      }
      await refresh();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : String(err));
    } finally {
      setMigrating(false);
    }
  }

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
        toast.success(t("wordCount", { count: data.total ?? 0 }));
      } else {
        toast.message(
          typeof data.skipped === "string" ? data.skipped : t("seedSkipped"),
        );
      }
      await refresh();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : String(err));
    } finally {
      setSeeding(false);
    }
  }

  async function runWordnetSeed(replace: boolean) {
    if (seedingWordnet) return;
    setSeedingWordnet(true);
    try {
      const res = await fetch("/api/admin/seed-wordnet", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ replace }),
      });
      const data = await readJson(res);
      if (!res.ok || !data?.ok) {
        toast.error(data?.error || `wordnet seed failed (${res.status})`);
        return;
      }
      if (data.seeded) {
        toast.success(t("wordnetSeeded", { entries: data.entries ?? 0 }));
      } else {
        toast.message(
          typeof data.skipped === "string" ? data.skipped : t("seedSkipped"),
        );
      }
      await refresh();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : String(err));
    } finally {
      setSeedingWordnet(false);
    }
  }

  const words = status?.words;
  const seedEnabled = (status?.canSeed ?? canSeed) && !seeding && !migrating && !seedingWordnet;
  const wordnetEnabled =
    (wordnet?.canSeed ?? canSeed) && !seeding && !migrating && !seedingWordnet;
  const pending = migrate?.pending ?? [];
  const busy = loadingStatus || seeding || seedingWordnet || migrating;

  return (
    <div className="mt-4 flex flex-col gap-6">
      <div className="flex flex-col gap-3 rounded-xl bg-secondary/60 p-5">
        <div className="flex items-start justify-between gap-3">
          <div className="flex flex-col gap-1">
            <Label>{t("migrations")}</Label>
            <p className="text-sm text-muted-foreground">{t("subtitle")}</p>
          </div>
          <Button
            type="button"
            variant="ghost"
            size="icon"
            className="shrink-0 rounded-full"
            disabled={busy}
            onClick={() => void refresh()}
            aria-label={t("refresh")}
          >
            <RefreshCw
              className={loadingStatus ? "size-4 animate-spin" : "size-4"}
            />
          </Button>
        </div>

        <p className="text-sm tabular-nums text-foreground">
          {loadingStatus && migrate === null
            ? t("checking")
            : pending.length
              ? t("pending", { count: pending.length })
              : t("applied", { count: migrate?.applied.length ?? 0 })}
        </p>

        <div className="flex flex-wrap gap-2">
          <Button
            type="button"
            className="rounded-full"
            disabled={busy}
            onClick={() => void runMigrate()}
          >
            {migrating ? (
              <Loader2 className="size-4 animate-spin" />
            ) : (
              <Workflow className="size-4" />
            )}
            {migrating
              ? t("migrating")
              : pending.length
                ? t("runMigrate")
                : t("recheck")}
          </Button>
        </div>
      </div>

      <div className="flex flex-col gap-3 rounded-xl bg-secondary/60 p-5">
        <div className="flex flex-col gap-1">
          <Label>{t("vocabulary")}</Label>
        </div>

        <p className="text-sm tabular-nums text-foreground">
          {loadingStatus && status === null
            ? t("counting")
            : t("wordCount", { count: words ?? 0 })}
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
              {seeding ? t("seeding") : t("seed")}
            </Button>
            <Button
              type="button"
              variant="outline"
              className="rounded-full"
              disabled={!seedEnabled}
              onClick={() => {
                if (!window.confirm(t("replaceConfirm"))) {
                  return;
                }
                void runSeed(true);
              }}
            >
              {t("replaceAll")}
            </Button>
          </div>
        ) : null}
      </div>

      <div className="flex flex-col gap-3 rounded-xl bg-secondary/60 p-5">
        <div className="flex flex-col gap-1">
          <Label>{t("wordnet")}</Label>
        </div>

        <p className="text-sm tabular-nums text-foreground">
          {loadingStatus && wordnet === null
            ? t("counting")
            : t("wordnetCount", {
                entries: wordnet?.entries ?? 0,
                synsets: wordnet?.synsets ?? 0,
              })}
        </p>

        {canSeed || wordnet?.canSeed ? (
          <div className="flex flex-wrap gap-2">
            <Button
              type="button"
              className="rounded-full"
              disabled={!wordnetEnabled}
              onClick={() => void runWordnetSeed(false)}
            >
              {seedingWordnet ? (
                <Loader2 className="size-4 animate-spin" />
              ) : (
                <BookOpen className="size-4" />
              )}
              {seedingWordnet ? t("seedingWordnet") : t("seedWordnet")}
            </Button>
            <Button
              type="button"
              variant="outline"
              className="rounded-full"
              disabled={!wordnetEnabled}
              onClick={() => {
                if (!window.confirm(t("replaceWordnetConfirm"))) {
                  return;
                }
                void runWordnetSeed(true);
              }}
            >
              {t("replaceAll")}
            </Button>
          </div>
        ) : null}
      </div>
    </div>
  );
}
