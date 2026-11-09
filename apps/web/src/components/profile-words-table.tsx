"use client";

import { useDeferredValue, useEffect, useMemo, useRef, useState } from "react";
import { useVirtualizer } from "@tanstack/react-virtual";
import { useTranslations } from "next-intl";
import { Download, Search } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  SegmentedControl,
  SegmentedControlItem,
} from "@/components/ui/segmented-control";
import { cefrLevelColor } from "@/lib/cefr";
import type { UserWordStatus } from "@/lib/types";
import { statusBadgeClass } from "@/lib/word-status";
import { cn } from "@/lib/utils";

type UserWordRow = {
  lemma: string;
  status: UserWordStatus;
  anki_note_id: number | null;
  anki_interval: number | null;
  cefr: string | null;
  updated_at: string;
};

type StatusFilter = "all" | UserWordStatus;

const ROW_HEIGHT = 40;
const TABLE_BODY_HEIGHT = "h-80";
/** Fixed tracks so status/CEFR line up across virtual rows. */
const COLS = "grid-cols-[minmax(0,1fr)_10.5rem_2.75rem]";

function csvEscape(value: string) {
  if (/[",\n\r]/.test(value)) return `"${value.replaceAll('"', '""')}"`;
  return value;
}

function exportWordsCsv(rows: UserWordRow[]) {
  const header = ["lemma", "status", "cefr", "anki_note_id", "updated_at"];
  const lines = [
    header.join(","),
    ...rows.map((row) =>
      [
        csvEscape(row.lemma),
        csvEscape(row.status),
        csvEscape(row.cefr ?? ""),
        csvEscape(row.anki_note_id != null ? String(row.anki_note_id) : ""),
        csvEscape(row.updated_at),
      ].join(","),
    ),
  ];
  const blob = new Blob([lines.join("\n")], {
    type: "text/csv;charset=utf-8",
  });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = `words-${new Date().toISOString().slice(0, 10)}.csv`;
  a.click();
  URL.revokeObjectURL(url);
}

export function ProfileWordsTable() {
  const t = useTranslations("words");
  const tStatus = useTranslations("status");
  const tCommon = useTranslations("common");
  const [words, setWords] = useState<UserWordRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [query, setQuery] = useState("");
  const [statusFilter, setStatusFilter] = useState<StatusFilter>("all");
  const deferredQuery = useDeferredValue(query);
  const parentRef = useRef<HTMLDivElement>(null);

  const statusFilters: { value: StatusFilter; label: string }[] = [
    { value: "all", label: t("all") },
    { value: "learning", label: t("learning") },
    { value: "known", label: t("known") },
    { value: "ignored", label: t("ignored") },
  ];

  useEffect(() => {
    let cancelled = false;
    void (async () => {
      setLoading(true);
      try {
        const res = await fetch("/api/words/list");
        const text = await res.text();
        const data = text
          ? (JSON.parse(text) as {
              ok?: boolean;
              words?: UserWordRow[];
              error?: string;
            })
          : null;
        if (!res.ok || !data?.ok) {
          throw new Error(
            data?.error || t("loadFailed", { status: res.status }),
          );
        }
        if (!cancelled) setWords(data.words ?? []);
      } catch (err) {
        if (!cancelled) {
          toast.error(err instanceof Error ? err.message : String(err));
          setWords([]);
        }
      } finally {
        if (!cancelled) setLoading(false);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [t]);

  const filtered = useMemo(() => {
    const q = deferredQuery.trim().toLowerCase();
    return words.filter((row) => {
      if (statusFilter !== "all" && row.status !== statusFilter) return false;
      if (q && !row.lemma.includes(q)) return false;
      return true;
    });
  }, [words, deferredQuery, statusFilter]);

  const virtualizer = useVirtualizer({
    count: filtered.length,
    getScrollElement: () => parentRef.current,
    estimateSize: () => ROW_HEIGHT,
    overscan: 12,
  });

  function statusLabel(status: UserWordStatus) {
    if (status === "learning") return tStatus("learning");
    if (status === "known") return tStatus("known");
    if (status === "ignored") return tStatus("ignored");
    return status;
  }

  return (
    <div className="flex flex-col gap-3 rounded-xl bg-secondary/60 p-5">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="flex min-w-0 flex-col gap-1">
          <Label>{t("title")}</Label>
          <p className="text-sm text-muted-foreground">
            {loading ? tCommon("loading") : t("hint")}
          </p>
        </div>
        <Button
          type="button"
          variant="outline"
          className="rounded-full"
          disabled={loading || filtered.length === 0}
          onClick={() => {
            exportWordsCsv(filtered);
            toast.success(t("export"));
          }}
        >
          <Download className="size-4" />
          {t("export")}
        </Button>
      </div>

      <div className="flex flex-col gap-2 sm:flex-row sm:items-center">
        <div className="relative min-w-0 flex-1">
          <Search
            className="pointer-events-none absolute top-1/2 left-2.5 size-3.5 -translate-y-1/2 text-muted-foreground"
            aria-hidden
          />
          <Input
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder={t("search")}
            className="bg-background/70 pl-8"
            aria-label={t("search")}
          />
        </div>
        <SegmentedControl
          aria-label={t("status")}
          className="w-full sm:w-auto sm:shrink-0"
        >
          {statusFilters.map((opt) => (
            <SegmentedControlItem
              key={opt.value}
              selected={opt.value === statusFilter}
              onClick={() => setStatusFilter(opt.value)}
              className="min-w-[4.75rem] px-3.5 text-sm"
            >
              {opt.label}
            </SegmentedControlItem>
          ))}
        </SegmentedControl>
      </div>

      <div className="overflow-hidden rounded-xl bg-background/70">
        <div
          className={cn(
            "grid gap-2 border-b border-border/60 px-3 py-2 text-xs font-medium tracking-wide text-muted-foreground uppercase",
            COLS,
          )}
        >
          <span>{t("lemma")}</span>
          <span>{t("status")}</span>
          <span className="text-right">{t("cefr")}</span>
        </div>

        {loading || filtered.length === 0 ? (
          <div
            className={cn(
              TABLE_BODY_HEIGHT,
              "flex items-center justify-center px-3 text-center text-sm text-muted-foreground",
            )}
          >
            {loading
              ? tCommon("loading")
              : words.length === 0
                ? t("empty")
                : t("noneMatch")}
          </div>
        ) : (
          <div
            ref={parentRef}
            className={cn(TABLE_BODY_HEIGHT, "overflow-auto")}
            role="table"
            aria-label={t("title")}
          >
            <div
              className="relative w-full"
              style={{ height: virtualizer.getTotalSize() }}
            >
              {virtualizer.getVirtualItems().map((item) => {
                const row = filtered[item.index]!;
                const label = statusLabel(row.status);
                return (
                  <div
                    key={row.lemma}
                    role="row"
                    className={cn(
                      "absolute top-0 left-0 grid w-full items-center gap-2 border-b border-border/40 px-3 text-sm last:border-b-0",
                      COLS,
                    )}
                    style={{
                      height: item.size,
                      transform: `translateY(${item.start}px)`,
                    }}
                  >
                    <span className="truncate font-mono font-medium tracking-tight">
                      {row.lemma}
                    </span>
                    <span
                      className={cn(
                        statusBadgeClass(row.status),
                        "w-fit max-w-full truncate",
                      )}
                    >
                      {label}
                    </span>
                    <span className="justify-self-end">
                      {row.cefr ? (
                        <span
                          className={
                            cefrLevelColor(row.cefr)?.badge ??
                            "cefr-badge bg-stone-100 text-stone-600"
                          }
                        >
                          {row.cefr}
                        </span>
                      ) : (
                        <span className="text-xs text-muted-foreground">—</span>
                      )}
                    </span>
                  </div>
                );
              })}
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
