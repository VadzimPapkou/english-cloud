"use client";

import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { useTranslations } from "next-intl";
import {
  AudioTrackRadioGroup,
  Menu,
  PlaybackRateRadioGroup,
  QualityRadioGroup,
  Tooltip,
} from "@videojs/react";
import {
  Check,
  ChevronLeft,
  ChevronRight,
  CircleGauge,
  Settings,
  SlidersHorizontal,
  Timer,
  Volume2,
} from "lucide-react";
import { cn } from "@/lib/utils";

/** Milliseconds added to cue times (positive = delay subs). */
export type SubtitleOffsetMs = number;

/** Per-anime (or upload) map: `{ [title]: ms }`. */
const STORAGE_KEY = "ec-subtitle-offset-ms-by-title";
/** Pre-title global ms value — migrate into the map once. */
const LEGACY_GLOBAL_MS_KEY = "ec-subtitle-offset-ms";
/** Oldest key stored seconds — migrate once. */
const LEGACY_GLOBAL_SEC_KEY = "ec-subtitle-offset";

function normalizeSubtitleOffsetMs(ms: number): SubtitleOffsetMs {
  if (!Number.isFinite(ms)) return 0;
  return Math.round(ms);
}

function normalizeTitleKey(title: string | undefined): string | null {
  const key = title?.trim();
  return key ? key : null;
}

/** Old keys were `"Anime · E1 (dub)"` — fold them into the anime title key. */
function migrateEpisodeKeyedOffsets(
  map: Record<string, number>,
  animeKey: string,
): SubtitleOffsetMs | null {
  const prefix = `${animeKey} · E`;
  let migrated: SubtitleOffsetMs | null = null;
  let touched = false;
  for (const [k, v] of Object.entries(map)) {
    if (!k.startsWith(prefix)) continue;
    if (migrated == null) migrated = normalizeSubtitleOffsetMs(v);
    delete map[k];
    touched = true;
  }
  if (migrated != null && map[animeKey] == null) {
    map[animeKey] = migrated;
    touched = true;
  }
  if (touched) writeOffsetMap(map);
  return migrated;
}

function readOffsetMap(): Record<string, number> {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw) as unknown;
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
      return {};
    }
    const out: Record<string, number> = {};
    for (const [k, v] of Object.entries(parsed as Record<string, unknown>)) {
      const n = Number(v);
      if (k && Number.isFinite(n)) out[k] = normalizeSubtitleOffsetMs(n);
    }
    return out;
  } catch {
    return {};
  }
}

function writeOffsetMap(map: Record<string, number>) {
  localStorage.setItem(STORAGE_KEY, JSON.stringify(map));
}

/** One-shot: fold old global keys into the per-title map (under ""). */
function migrateLegacyGlobalOffset(): SubtitleOffsetMs | null {
  try {
    const msRaw = localStorage.getItem(LEGACY_GLOBAL_MS_KEY);
    if (msRaw != null) {
      const n = Number(msRaw);
      localStorage.removeItem(LEGACY_GLOBAL_MS_KEY);
      if (Number.isFinite(n)) return normalizeSubtitleOffsetMs(n);
    }
    const secRaw = localStorage.getItem(LEGACY_GLOBAL_SEC_KEY);
    if (secRaw != null) {
      const sec = Number(secRaw);
      localStorage.removeItem(LEGACY_GLOBAL_SEC_KEY);
      if (Number.isFinite(sec)) return normalizeSubtitleOffsetMs(sec * 1000);
    }
  } catch {
    /* ignore */
  }
  return null;
}

/** Player / cue math uses seconds. */
export function subtitleOffsetMsToSec(ms: SubtitleOffsetMs): number {
  return normalizeSubtitleOffsetMs(ms) / 1000;
}

export function formatSubtitleOffset(
  ms: number,
  offLabel = "Off",
): string {
  const n = normalizeSubtitleOffsetMs(ms);
  if (n === 0) return offLabel;
  const sign = n > 0 ? "+" : "";
  return `${sign}${n}ms`;
}

export function readStoredSubtitleOffset(
  title?: string,
): SubtitleOffsetMs {
  try {
    const key = normalizeTitleKey(title);
    const map = readOffsetMap();
    const legacy = migrateLegacyGlobalOffset();
    if (legacy != null && legacy !== 0) {
      // Keep a fallback for untitled players; titled ones start clean unless set.
      if (map[""] == null) map[""] = legacy;
      writeOffsetMap(map);
    }
    if (key != null && map[key] != null) return map[key]!;
    if (key != null) {
      const fromEpisode = migrateEpisodeKeyedOffsets(map, key);
      if (fromEpisode != null) return fromEpisode;
    }
    if (key == null && map[""] != null) return map[""]!;
  } catch {
    /* ignore */
  }
  return 0;
}

export function storeSubtitleOffset(
  ms: SubtitleOffsetMs,
  title?: string,
) {
  try {
    const key = normalizeTitleKey(title) ?? "";
    const map = readOffsetMap();
    const next = normalizeSubtitleOffsetMs(ms);
    if (next === 0) delete map[key];
    else map[key] = next;
    writeOffsetMap(map);
    // Drop leftover global keys if any still linger.
    localStorage.removeItem(LEGACY_GLOBAL_MS_KEY);
    localStorage.removeItem(LEGACY_GLOBAL_SEC_KEY);
  } catch {
    /* ignore */
  }
}

function MenuCheck() {
  return (
    <Menu.ItemIndicator forceMount className="media-menu-item-indicator">
      <Check className="media-menu-radio-item-icon" aria-hidden />
    </Menu.ItemIndicator>
  );
}

function ForwardChevron() {
  return <ChevronRight className="media-menu-forward-chevron" aria-hidden />;
}

function BackChevron() {
  return <ChevronLeft className="media-menu-back-chevron" aria-hidden />;
}

function QualitySubmenu() {
  const t = useTranslations("player");
  return (
    <Menu.Root>
      <QualityRadioGroup.Root>
        <Menu.Trigger className="media-menu-trigger-item">
          <SlidersHorizontal
            className="media-menu-trigger-item-icon"
            aria-hidden
          />
          {t("quality")}
          <span className="media-menu-hint">
            <QualityRadioGroup.Value className="media-menu-hint-label" />
            <ForwardChevron />
          </span>
        </Menu.Trigger>
        <Menu.Content className="media-menu-content">
          <Menu.Item className="media-menu-back-item">
            <BackChevron />
            {t("quality")}
          </Menu.Item>
          <Menu.Separator className="media-menu-separator" />
          <QualityRadioGroup.Options
            className="media-menu-radio-group"
            renderItem={(props, item) => (
              <Menu.RadioItem {...props} className="media-menu-radio-item">
                <span>{item.label}</span>
                <MenuCheck />
              </Menu.RadioItem>
            )}
          />
        </Menu.Content>
      </QualityRadioGroup.Root>
    </Menu.Root>
  );
}

function AudioSubmenu() {
  const t = useTranslations("player");
  return (
    <Menu.Root>
      <AudioTrackRadioGroup.Root>
        <Menu.Trigger className="media-menu-trigger-item">
          <Volume2 className="media-menu-trigger-item-icon" aria-hidden />
          {t("audio")}
          <span className="media-menu-hint">
            <AudioTrackRadioGroup.Value className="media-menu-hint-label" />
            <ForwardChevron />
          </span>
        </Menu.Trigger>
        <Menu.Content className="media-menu-content">
          <Menu.Item className="media-menu-back-item">
            <BackChevron />
            {t("audio")}
          </Menu.Item>
          <Menu.Separator className="media-menu-separator" />
          <AudioTrackRadioGroup.Options
            className="media-menu-radio-group"
            renderItem={(props, item) => (
              <Menu.RadioItem {...props} className="media-menu-radio-item">
                <span>{item.label}</span>
                <MenuCheck />
              </Menu.RadioItem>
            )}
          />
        </Menu.Content>
      </AudioTrackRadioGroup.Root>
    </Menu.Root>
  );
}

function SpeedSubmenu() {
  const t = useTranslations("player");
  return (
    <Menu.Root>
      <PlaybackRateRadioGroup.Root>
        <Menu.Trigger className="media-menu-trigger-item">
          <CircleGauge className="media-menu-trigger-item-icon" aria-hidden />
          {t("speed")}
          <span className="media-menu-hint">
            <PlaybackRateRadioGroup.Value className="media-menu-hint-label" />
            <ForwardChevron />
          </span>
        </Menu.Trigger>
        <Menu.Content className="media-menu-content">
          <Menu.Item className="media-menu-back-item">
            <BackChevron />
            {t("speed")}
          </Menu.Item>
          <Menu.Separator className="media-menu-separator" />
          <PlaybackRateRadioGroup.Options
            className="media-menu-radio-group"
            renderItem={(props, item) => (
              <Menu.RadioItem {...props} className="media-menu-radio-item">
                <span>{item.label}</span>
                <MenuCheck />
              </Menu.RadioItem>
            )}
          />
        </Menu.Content>
      </PlaybackRateRadioGroup.Root>
    </Menu.Root>
  );
}

const OFFSET_DRAFT_RE = /^-?\d*$/;

function parseOffsetDraft(draft: string, fallback: SubtitleOffsetMs): SubtitleOffsetMs {
  const trimmed = draft.trim();
  if (trimmed === "" || trimmed === "-" || trimmed === "+") return fallback;
  const n = Number(trimmed);
  if (!Number.isFinite(n)) return fallback;
  return normalizeSubtitleOffsetMs(n);
}

function SubtitleOffsetSubmenu({
  value,
  onChange,
}: {
  value: SubtitleOffsetMs;
  onChange: (next: SubtitleOffsetMs) => void;
}) {
  const t = useTranslations("player");
  const [draft, setDraft] = useState(() => String(value));
  const inputRef = useRef<HTMLInputElement>(null);
  const caretRef = useRef<number | null>(null);

  useEffect(() => {
    setDraft(String(value));
  }, [value]);

  useLayoutEffect(() => {
    const el = inputRef.current;
    const caret = caretRef.current;
    if (!el || caret == null) return;
    el.setSelectionRange(caret, caret);
    caretRef.current = null;
  }, [draft]);

  const commit = (raw = draft) => {
    const next = parseOffsetDraft(raw, value);
    setDraft(String(next));
    if (next !== value) onChange(next);
  };

  /**
   * Video.js Menu.Content calls preventDefault on every printable / arrow key
   * (typeahead + roving tabindex) during capture — the browser never inserts
   * text. Apply edits ourselves and stop the bubble so menu typeahead/selection
   * does not also run.
   */
  const onOffsetKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    e.stopPropagation();

    if (e.ctrlKey || e.metaKey || e.altKey) return;

    const el = e.currentTarget;
    const start = el.selectionStart ?? draft.length;
    const end = el.selectionEnd ?? draft.length;
    const key = e.key;

    const apply = (next: string, caret: number) => {
      caretRef.current = caret;
      setDraft(next);
    };

    if (key === "Enter") {
      e.preventDefault();
      commit();
      el.blur();
      return;
    }

    if (key === "Escape") return;

    if (key === "Backspace") {
      e.preventDefault();
      if (start !== end) apply(draft.slice(0, start) + draft.slice(end), start);
      else if (start > 0) apply(draft.slice(0, start - 1) + draft.slice(end), start - 1);
      return;
    }

    if (key === "Delete") {
      e.preventDefault();
      if (start !== end) apply(draft.slice(0, start) + draft.slice(end), start);
      else if (end < draft.length) {
        apply(draft.slice(0, start) + draft.slice(end + 1), start);
      }
      return;
    }

    if (key === "ArrowLeft") {
      e.preventDefault();
      const caret = start === end ? Math.max(0, start - 1) : start;
      el.setSelectionRange(caret, caret);
      return;
    }

    if (key === "ArrowRight") {
      e.preventDefault();
      const caret = start === end ? Math.min(draft.length, end + 1) : end;
      el.setSelectionRange(caret, caret);
      return;
    }

    if (key === "Home") {
      e.preventDefault();
      el.setSelectionRange(0, 0);
      return;
    }

    if (key === "End") {
      e.preventDefault();
      el.setSelectionRange(draft.length, draft.length);
      return;
    }

    if (key.length === 1) {
      const next = draft.slice(0, start) + key + draft.slice(end);
      if (!OFFSET_DRAFT_RE.test(next)) {
        e.preventDefault();
        return;
      }
      e.preventDefault();
      apply(next, start + 1);
    }
  };

  return (
    <Menu.Root>
      <Menu.Trigger className="media-menu-trigger-item">
        <Timer className="media-menu-trigger-item-icon" aria-hidden />
        {t("subtitleTiming")}
        <span className="media-menu-hint">
          <span className="media-menu-hint-label">
            {formatSubtitleOffset(value, t("offsetOff"))}
          </span>
          <ForwardChevron />
        </span>
      </Menu.Trigger>
      <Menu.Content className="media-menu-content">
        <Menu.Item className="media-menu-back-item">
          <BackChevron />
          {t("subtitleTiming")}
        </Menu.Item>
        <Menu.Separator className="media-menu-separator" />
        <label className="episode-subtitle-offset-field">
          <span className="episode-subtitle-offset-field-label">
            {t("offset")}
          </span>
          <input
            ref={inputRef}
            type="text"
            inputMode="numeric"
            autoComplete="off"
            spellCheck={false}
            className="episode-subtitle-offset-input"
            value={draft}
            aria-label={t("offsetAria")}
            onChange={(e) => {
              // Paste / autofill can still land here when default isn't blocked.
              const next = e.target.value;
              if (OFFSET_DRAFT_RE.test(next)) setDraft(next);
            }}
            onBlur={() => commit()}
            onKeyDown={onOffsetKeyDown}
          />
          <span className="episode-subtitle-offset-field-unit" aria-hidden>
            ms
          </span>
        </label>
        <p className="episode-subtitle-offset-hint">{t("offsetHint")}</p>
      </Menu.Content>
    </Menu.Root>
  );
}

/**
 * Replaces the stock VideoSkin settings gear so we can add subtitle sync.
 * Mounts where `.video-controls-settings-button` sits (stock button is CSS-hidden).
 */
export function EpisodeSettingsMenu({
  skinEl,
  subtitleOffset,
  onSubtitleOffsetChange,
}: {
  skinEl: HTMLElement | null;
  subtitleOffset: SubtitleOffsetMs;
  onSubtitleOffsetChange: (next: SubtitleOffsetMs) => void;
}) {
  const t = useTranslations("player");
  const [host, setHost] = useState<HTMLElement | null>(null);

  useEffect(() => {
    if (!skinEl) return;

    let cancelled = false;
    let mount: HTMLElement | null = null;

    const place = () => {
      const stock = skinEl.querySelector(".video-controls-settings-button");
      if (!stock?.parentElement || cancelled) return;

      if (!mount) {
        mount = document.createElement("span");
        mount.dataset.episodeSettingsSlot = "";
        mount.style.display = "contents";
      }

      if (mount.nextElementSibling !== stock) {
        stock.parentElement.insertBefore(mount, stock);
      }

      setHost((prev) => (prev === mount ? prev : mount));
    };

    place();
    const observer = new MutationObserver(place);
    observer.observe(skinEl, { childList: true, subtree: true });

    return () => {
      cancelled = true;
      observer.disconnect();
      mount?.remove();
      setHost(null);
    };
  }, [skinEl]);

  if (!host) return null;

  return createPortal(
    <Menu.Root side="top" align="center">
      <Tooltip.Root side="top">
        <Tooltip.Trigger
          render={
            <Menu.Trigger
              className={cn(
                "media-button media-settings-menu-trigger",
                "episode-settings-menu-trigger",
              )}
              aria-label={t("settings")}
            >
              <Settings className="media-button-icon" aria-hidden />
            </Menu.Trigger>
          }
        />
        <Tooltip.Popup className="media-popup media-popup-safe-area media-popup-transition media-popup-surface media-tooltip">
          <Tooltip.Label>{t("settings")}</Tooltip.Label>
        </Tooltip.Popup>
      </Tooltip.Root>
      <Menu.Popup
        keepMounted
        className="media-popup media-popup-surface media-menu-popup media-menu-resizable-popup"
      >
        <Menu.Content className="media-menu-content">
          <QualitySubmenu />
          <AudioSubmenu />
          <SpeedSubmenu />
          <SubtitleOffsetSubmenu
            value={subtitleOffset}
            onChange={onSubtitleOffsetChange}
          />
        </Menu.Content>
      </Menu.Popup>
    </Menu.Root>,
    host,
  );
}
