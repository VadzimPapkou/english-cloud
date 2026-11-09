"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { useLocale, useTranslations } from "next-intl";
import { toast } from "sonner";
import { Label } from "@/components/ui/label";
import {
  normalizeAppLocale,
  type AppLocale,
} from "@/i18n/config";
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
import { translateIgnorableTag } from "@/lib/i18n/dictionary-labels";
import { writeUiLocaleCookie } from "@/lib/ui-locale-cookie";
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
  uiLocale?: string;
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
  uiLocale: initialLocale,
}: {
  baseLevel: CefrLevel;
  fdIgnoredTags: string[];
  uiLocale: AppLocale;
}) {
  const router = useRouter();
  const t = useTranslations("settings");
  const locale = normalizeAppLocale(useLocale());
  const [baseLevel, setBaseLevel] = useState<CefrLevel>(initialLevel);
  const [ignoredTags, setIgnoredTags] = useState<string[]>(() =>
    normalizeFdIgnoredTags(initialTags),
  );
  const [uiLocale, setUiLocale] = useState<AppLocale>(initialLocale);
  const [savingLevel, setSavingLevel] = useState(false);
  const [savingTags, setSavingTags] = useState(false);
  const [savingLocale, setSavingLocale] = useState(false);

  useEffect(() => {
    setBaseLevel(initialLevel);
  }, [initialLevel]);

  useEffect(() => {
    setIgnoredTags(normalizeFdIgnoredTags(initialTags));
  }, [initialTags]);

  useEffect(() => {
    setUiLocale(initialLocale);
  }, [initialLocale]);

  async function saveLocale(next: AppLocale) {
    if (next === uiLocale || savingLocale) return;
    const previous = uiLocale;
    setUiLocale(next);
    setSavingLocale(true);
    try {
      const res = await fetch("/api/settings", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ uiLocale: next }),
      });
      const data = await readJson(res);
      if (!res.ok || !data?.ok) {
        setUiLocale(previous);
        toast.error(
          data?.error || t("localeFailed", { status: res.status }),
        );
        return;
      }
      const saved = normalizeAppLocale(data.uiLocale ?? next);
      setUiLocale(saved);
      writeUiLocaleCookie(saved);
      const language = saved === "ru" ? t("russian") : t("english");
      toast.success(t("localeSaved", { language }));
      router.refresh();
    } catch (err) {
      setUiLocale(previous);
      toast.error(err instanceof Error ? err.message : String(err));
    } finally {
      setSavingLocale(false);
    }
  }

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
        toast.error(
          data?.error || t("levelFailed", { status: res.status }),
        );
        return;
      }
      toast.success(t("levelSaved", { level: next }));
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
        toast.error(
          data?.error || t("fdTagsFailed", { status: res.status }),
        );
        return;
      }
      const saved = normalizeFdIgnoredTags(data.fdIgnoredTags ?? normalized);
      setIgnoredTags(saved);
      bumpFdLookupCache();
      toast.success(t("fdTagsSaved"));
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
  const locales: { value: AppLocale; label: string }[] = [
    { value: "en", label: t("english") },
    { value: "ru", label: t("russian") },
  ];

  return (
    <div className="mt-4 flex flex-col gap-6">
      <div className="flex flex-col gap-3 rounded-xl bg-secondary/60 p-5">
        <div className="flex flex-col gap-1">
          <Label>{t("uiLanguage")}</Label>
          <p className="text-sm text-muted-foreground">{t("uiLanguageHint")}</p>
        </div>
        <div
          className="grid grid-cols-2 gap-1 rounded-xl bg-background/70 p-1"
          role="radiogroup"
          aria-label={t("uiLanguageAria")}
          aria-disabled={savingLocale}
        >
          {locales.map(({ value, label }) => {
            const selected = value === uiLocale;
            return (
              <button
                key={value}
                type="button"
                role="radio"
                aria-checked={selected}
                disabled={savingLocale}
                onClick={() => void saveLocale(value)}
                className={cn(
                  "h-10 rounded-lg text-sm font-semibold tracking-wide transition-colors",
                  "outline-none focus-visible:ring-3 focus-visible:ring-ring/50",
                  "disabled:pointer-events-none disabled:opacity-60",
                  selected
                    ? "bg-background text-foreground shadow-sm ring-1 ring-foreground/20"
                    : "text-muted-foreground hover:bg-secondary hover:text-foreground",
                )}
              >
                {label}
              </button>
            );
          })}
        </div>
      </div>

      <div className="flex flex-col gap-3 rounded-xl bg-secondary/60 p-5">
        <div className="flex flex-col gap-1">
          <Label>{t("baseLevel")}</Label>
          <p className="text-sm text-muted-foreground">{t("baseLevelHint")}</p>
          <p className="mt-1 flex items-center gap-1.5 text-sm text-muted-foreground">
            <span>{t("current")}</span>
            <span className={cefrLevelColor(baseLevel)?.badge ?? "cefr-badge"}>
              {baseLevel}
            </span>
          </p>
        </div>
        <div
          className="grid grid-cols-3 gap-1 rounded-xl bg-background/70 p-1 sm:grid-cols-6"
          role="radiogroup"
          aria-label={t("baseLevelAria")}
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
          <Label>{t("fdIgnoredTags")}</Label>
          <p className="text-sm text-muted-foreground">
            {t("fdIgnoredTagsHint")}
          </p>
        </div>
        <div
          className="flex flex-wrap gap-2"
          role="group"
          aria-label={t("fdIgnoredTagsAria")}
          aria-disabled={savingTags}
        >
          {FD_IGNORABLE_TAGS.map((tag) => {
            const selected = ignoredSet.has(tag);
            const label = translateIgnorableTag(tag, locale);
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
            {t("resetDefault")}
          </button>
          <span className="text-xs text-muted-foreground">
            {t("defaultTags", { tags: DEFAULT_FD_IGNORED_TAGS.join(", ") })}
          </span>
        </div>
      </div>
    </div>
  );
}
