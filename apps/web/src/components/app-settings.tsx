"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { Label } from "@/components/ui/label";
import {
  CEFR_LEVELS,
  cefrLevelColor,
  type CefrLevel,
} from "@/lib/cefr";
import {
  DEFAULT_FD_IGNORED_TAGS,
  FD_IGNORABLE_TAGS,
  normalizeFdIgnoredTags,
} from "@/lib/fd-ignored-tags";
import { cn } from "@/lib/utils";

const LEVEL_SELECTED: Record<CefrLevel, string> = {
  A1: "bg-emerald-500/15 text-emerald-700 ring-1 ring-emerald-500/40 dark:text-emerald-300",
  A2: "bg-teal-500/15 text-teal-700 ring-1 ring-teal-500/40 dark:text-teal-300",
  B1: "bg-sky-500/15 text-sky-700 ring-1 ring-sky-500/40 dark:text-sky-300",
  B2: "bg-indigo-500/15 text-indigo-700 ring-1 ring-indigo-500/40 dark:text-indigo-300",
  C1: "bg-violet-500/15 text-violet-700 ring-1 ring-violet-500/40 dark:text-violet-300",
  C2: "bg-rose-500/15 text-rose-700 ring-1 ring-rose-500/40 dark:text-rose-300",
};

/** Bumped when ignored-tag prefs change so word-menu FD cache invalidates. */
export const FD_IGNORED_TAGS_REV_KEY = "fd-ignored-tags-rev";

function bumpFdLookupCache() {
  try {
    localStorage.setItem(FD_IGNORED_TAGS_REV_KEY, String(Date.now()));
  } catch {
    /* private mode */
  }
}

type SettingsPayload = {
  ok?: boolean;
  error?: string;
  baseLevel?: string;
  fdIgnoredTags?: string[];
};

async function readJson(res: Response): Promise<SettingsPayload | null> {
  const text = await res.text();
  if (!text) return null;
  try {
    return JSON.parse(text) as SettingsPayload;
  } catch {
    return null;
  }
}

export function AppSettings({
  baseLevel: initialLevel,
  fdIgnoredTags: initialTags,
}: {
  baseLevel: CefrLevel;
  fdIgnoredTags: string[];
}) {
  const router = useRouter();
  const [baseLevel, setBaseLevel] = useState<CefrLevel>(initialLevel);
  const [ignoredTags, setIgnoredTags] = useState<string[]>(() =>
    normalizeFdIgnoredTags(initialTags),
  );
  const [savingLevel, setSavingLevel] = useState(false);
  const [savingTags, setSavingTags] = useState(false);

  useEffect(() => {
    setBaseLevel(initialLevel);
  }, [initialLevel]);

  useEffect(() => {
    setIgnoredTags(normalizeFdIgnoredTags(initialTags));
  }, [initialTags]);

  async function saveLevel(next: CefrLevel) {
    if (next === baseLevel || savingLevel) return;
    const previous = baseLevel;
    setBaseLevel(next);
    setSavingLevel(true);
    try {
      const res = await fetch("/api/settings", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ baseLevel: next }),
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
      setSavingLevel(false);
    }
  }

  async function saveIgnoredTags(next: string[]) {
    const normalized = normalizeFdIgnoredTags(next);
    const previous = ignoredTags;
    setIgnoredTags(normalized);
    setSavingTags(true);
    try {
      const res = await fetch("/api/settings", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ fdIgnoredTags: normalized }),
      });
      const data = await readJson(res);
      if (!res.ok || !data?.ok) {
        setIgnoredTags(previous);
        toast.error(data?.error || `failed to update tags (${res.status})`);
        return;
      }
      const saved = normalizeFdIgnoredTags(data.fdIgnoredTags ?? normalized);
      setIgnoredTags(saved);
      bumpFdLookupCache();
      toast.success("FreeDictionary tag filters saved");
      router.refresh();
    } catch (err) {
      setIgnoredTags(previous);
      toast.error(err instanceof Error ? err.message : String(err));
    } finally {
      setSavingTags(false);
    }
  }

  function toggleTag(tag: string) {
    if (savingTags) return;
    const key = tag.toLowerCase();
    const has = ignoredTags.includes(key);
    const next = has
      ? ignoredTags.filter((t) => t !== key)
      : [...ignoredTags, key];
    void saveIgnoredTags(next);
  }

  function resetTags() {
    if (savingTags) return;
    void saveIgnoredTags([...DEFAULT_FD_IGNORED_TAGS]);
  }

  const ignoredSet = new Set(ignoredTags);

  return (
    <div className="mt-4 flex flex-col gap-6">
      <div className="flex flex-col gap-3 rounded-xl bg-secondary/60 p-5">
        <div className="flex flex-col gap-1">
          <Label>Base language level</Label>
          <p className="text-sm text-muted-foreground">
            Words at or below this CEFR level are treated as familiar while
            watching.
          </p>
          <p className="mt-1 flex items-center gap-1.5 text-sm text-muted-foreground">
            <span>Current</span>
            <span className={cefrLevelColor(baseLevel)?.badge ?? "cefr-badge"}>
              {baseLevel}
            </span>
          </p>
        </div>
        <div
          className="grid grid-cols-3 gap-1 rounded-xl bg-background/70 p-1 sm:grid-cols-6"
          role="radiogroup"
          aria-label="Base language level"
          aria-disabled={savingLevel}
        >
          {CEFR_LEVELS.map((level) => {
            const selected = level === baseLevel;
            return (
              <button
                key={level}
                type="button"
                role="radio"
                aria-checked={selected}
                disabled={savingLevel}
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
          <Label>FreeDictionary ignored tags</Label>
          <p className="text-sm text-muted-foreground">
            Hide senses and Russian translations marked with these Wiktionary
            tags in word lookup and Anki cards.
          </p>
        </div>
        <div
          className="flex flex-wrap gap-2"
          role="group"
          aria-label="Ignored FreeDictionary tags"
          aria-disabled={savingTags}
        >
          {FD_IGNORABLE_TAGS.map((tag) => {
            const selected = ignoredSet.has(tag);
            const label =
              tag === "uk" || tag === "us"
                ? tag.toUpperCase()
                : tag.replace(/\b\w/g, (c) => c.toUpperCase());
            return (
              <button
                key={tag}
                type="button"
                disabled={savingTags}
                aria-pressed={selected}
                onClick={() => toggleTag(tag)}
                className={cn(
                  "rounded-full px-3 py-1.5 text-sm transition-colors",
                  "ring-1 outline-none focus-visible:ring-3 focus-visible:ring-ring/50",
                  "disabled:pointer-events-none disabled:opacity-60",
                  selected
                    ? "bg-background text-foreground ring-foreground/25"
                    : "text-muted-foreground ring-border/60 hover:bg-background/70 hover:text-foreground",
                )}
              >
                {label}
              </button>
            );
          })}
        </div>
        <div className="flex flex-wrap items-center gap-3">
          <button
            type="button"
            disabled={savingTags}
            onClick={resetTags}
            className={cn(
              "text-sm text-muted-foreground underline-offset-4 hover:text-foreground hover:underline",
              "outline-none focus-visible:ring-3 focus-visible:ring-ring/50",
              "disabled:pointer-events-none disabled:opacity-60",
            )}
          >
            Reset to default
          </button>
          <span className="text-xs text-muted-foreground">
            Default: {DEFAULT_FD_IGNORED_TAGS.join(", ")}
          </span>
        </div>
      </div>
    </div>
  );
}
