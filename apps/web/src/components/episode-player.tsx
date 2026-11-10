"use client";

import {
  useEffect,
  useMemo,
  useRef,
  useState,
  type CSSProperties,
} from "react";
import { createPortal } from "react-dom";
import { useTranslations } from "next-intl";
import "@videojs/react/video/skin.css";
import { Hotkey, Tooltip, useDoubleTapGesture } from "@videojs/react";
import { Video, VideoPlayer, VideoSkin, usePlayer } from "@videojs/react/video";
import { HlsJsVideo } from "@videojs/react/media/hlsjs-video";
import {
  Asterisk,
  Captions,
  CaptionsOff,
  ChevronRight,
  createLucideIcon,
} from "lucide-react";

/** Lucide-compatible “A” — same box/stroke as Captions / Asterisk. */
const LetterA = createLucideIcon("letter-a", [
  ["path", { d: "m6 18 6-12 6 12", key: "a1" }],
  ["path", { d: "M8.5 13h7", key: "a2" }],
]);
import { PlaybackHoldProvider } from "@/components/playback-hold";
import {
  FamiliarMaskProvider,
  useFamiliarMask,
} from "@/components/familiar-mask";
import {
  HighlightFocusProvider,
  useHighlightFocus,
} from "@/components/highlight-focus";
import {
  CueContextMenu,
  cueRowClassName,
} from "@/components/cue-context-menu";
import { SubtitleOverlay } from "@/components/subtitle-overlay";
import {
  EpisodeSettingsMenu,
  readStoredSubtitleOffset,
  storeSubtitleOffset,
  subtitleOffsetMsToSec,
  type SubtitleOffsetMs,
} from "@/components/episode-settings-menu";
import { EpisodeVolumeControl } from "@/components/episode-volume-control";
import { ScrollArea } from "@/components/ui/scroll-area";
import {
  CueTranslationsProvider,
  useCueTranslations,
} from "@/hooks/use-cue-translations";
import type { LookupResult } from "@/lib/types";
import {
  clearResumeTime,
  persistResumePosition,
  readResumeTime,
  RESUME_END_GUARD_SEC,
  shouldResumeAt,
} from "@/lib/playback-resume";
import { formatCueTime, type VttCue } from "@/lib/vtt";
import { tokenizeLine } from "@/lib/lemma";
import { WordToken, type WordActions } from "@/components/word-token";
import { cn } from "@/lib/utils";

type CueContext = Pick<VttCue, "index" | "text" | "startSec" | "endSec">;

/** Show "Next" this many seconds before the end. */
const NEXT_EPISODE_PROMPT_SEC = 60;

type Props = {
  src: string;
  title?: string;
  /**
   * localStorage key for subtitle sync — anime / show title, not episode.
   * Defaults to `title` (local uploads).
   */
  subtitleOffsetKey?: string;
  cues: VttCue[];
  lookup: Record<string, LookupResult>;
  makeActions: (lemma: string, cue: CueContext) => WordActions;
  /** Shown in the transcript sidebar when there are no cues. */
  emptyTranscriptMessage?: string;
  /** Fires once when media has enough data to start playback. */
  onMediaReady?: () => void;
  /** When false, keep buffering but don't enable page hotkeys yet. */
  revealed?: boolean;
  /**
   * Namespaced browser storage key for resume position
   * (e.g. `anime:slug:e1:sub` / `local:upload-id`).
   */
  resumeKey?: string;
  /** When set, last-minute Next button + auto-advance on ended. */
  onNextEpisode?: () => void;
};

function findActiveCueIndex(cues: VttCue[], t: number): number | null {
  for (let i = 0; i < cues.length; i++) {
    const c = cues[i]!;
    if (t >= c.startSec && t <= c.endSec) return i;
    if (t < c.startSec) return null;
  }
  return null;
}

/** Current cue, or the last one that already started (for A/S/D nav). */
function findCueNavIndex(cues: VttCue[], t: number): number {
  let idx = -1;
  for (let i = 0; i < cues.length; i++) {
    const c = cues[i]!;
    if (t >= c.startSec && t <= c.endSec) return i;
    if (t < c.startSec) break;
    idx = i;
  }
  return idx;
}

function isEditableKeyboardTarget(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false;
  return (
    target.isContentEditable ||
    Boolean(
      target.closest("input, textarea, select, [contenteditable='true']"),
    )
  );
}

/** First unknown lemma in cue order (left → right). */
function findFirstUnknownLemma(
  cueText: string,
  lookup: Record<string, LookupResult>,
): string | null {
  for (const tok of tokenizeLine(cueText)) {
    if (!(tok.isWord && tok.lemma)) continue;
    if ((lookup[tok.lemma]?.highlight ?? "neutral") === "unknown") {
      return tok.lemma;
    }
  }
  return null;
}

/** Menus / popovers where Space must not toggle playback. */
function isMenuKeyboardTarget(target: EventTarget | null): boolean {
  if (!(target instanceof Element)) return false;
  return Boolean(
    target.closest(
      [
        '[role="menu"]',
        '[role="menuitem"]',
        '[role="menuitemcheckbox"]',
        '[role="menuitemradio"]',
        '[role="listbox"]',
        '[role="option"]',
        "[data-slot='context-menu-content']",
        "[data-slot='dropdown-menu-content']",
        ".media-menu-popup",
        ".media-menu-content",
      ].join(", "),
    ),
  );
}

/**
 * Video.js skips Space on focused buttons/links (`isInteractiveActivation`).
 * After clicking fullscreen / controls, focus stays on the button and Space
 * stops toggling playback — rescue those cases ourselves.
 */
function isActivatableKeyboardTarget(target: EventTarget | null): boolean {
  if (!(target instanceof Element)) return false;
  return target.matches(
    'button, a[href], [role="button"], [role="slider"]',
  );
}

function focusPlayerSkin(from: EventTarget | null) {
  if (!(from instanceof Element)) return;
  const skin =
    (from.closest(".media-skin") as HTMLElement | null) ??
    (document.fullscreenElement instanceof HTMLElement &&
    document.fullscreenElement.classList.contains("media-skin")
      ? document.fullscreenElement
      : null) ??
    (document.querySelector(
      ".episode-video-skin.media-skin",
    ) as HTMLElement | null);
  skin?.focus({ preventScroll: true });
}

const SEEK_STEP_SEC = 5;

/**
 * Skin double-tap seek (±10s on left/right) accepts any pointer. Register a
 * no-op mouse binding first (children mount before VideoGestures) so edge
 * double-clicks do nothing; touch double-tap seek still reaches the skin.
 */
function BlockMouseEdgeSeek() {
  useDoubleTapGesture(() => {}, { pointer: "mouse", region: "left" });
  useDoubleTapGesture(() => {}, { pointer: "mouse", region: "right" });
  return null;
}

/** Notify parent once media has enough data to start playback. */
function MediaReadyController({
  onMediaReady,
}: {
  onMediaReady?: () => void;
}) {
  const canPlay = usePlayer((s) => Boolean(s.canPlay));
  const notified = useRef(false);
  const onReadyRef = useRef(onMediaReady);
  onReadyRef.current = onMediaReady;

  useEffect(() => {
    if (!canPlay || notified.current) return;
    notified.current = true;
    onReadyRef.current?.();
  }, [canPlay]);

  // Don't leave the skeleton forever if canPlay never arrives (bad stream, etc.).
  useEffect(() => {
    const t = window.setTimeout(() => {
      if (notified.current) return;
      notified.current = true;
      onReadyRef.current?.();
    }, 15_000);
    return () => window.clearTimeout(t);
  }, []);

  return null;
}

const RESUME_WRITE_MS = 4000;

/**
 * Last-minute Next button (bottom-right) + auto-advance when playback ends.
 */
function NextEpisodeController({ onNext }: { onNext: () => void }) {
  const store = usePlayer();
  const ended = usePlayer((s) => Boolean(s.ended));
  const [show, setShow] = useState(false);
  const advancedRef = useRef(false);
  const onNextRef = useRef(onNext);
  onNextRef.current = onNext;
  const t = useTranslations("player");

  useEffect(() => {
    advancedRef.current = false;
    setShow(false);
  }, [onNext]);

  useEffect(() => {
    const tick = () => {
      const duration = Number(store.duration ?? 0);
      const current = Number(store.currentTime ?? 0);
      if (!Number.isFinite(duration) || duration <= 0) {
        setShow(false);
        return;
      }
      const remaining = duration - current;
      setShow(remaining <= NEXT_EPISODE_PROMPT_SEC);
    };
    tick();
    const id = window.setInterval(tick, 500);
    return () => window.clearInterval(id);
  }, [store]);

  useEffect(() => {
    if (!ended || advancedRef.current) return;
    advancedRef.current = true;
    onNextRef.current();
  }, [ended]);

  if (!show) return null;

  return (
    <button
      type="button"
      className="episode-next-episode-button"
      aria-label={t("nextEpisodeAria")}
      onClick={(e) => {
        e.preventDefault();
        e.stopPropagation();
        if (advancedRef.current) return;
        advancedRef.current = true;
        onNext();
      }}
      onPointerDown={(e) => e.stopPropagation()}
    >
      <span>{t("nextEpisode")}</span>
      <ChevronRight className="size-4 shrink-0" aria-hidden />
    </button>
  );
}

/** Restore + persist per-episode playback position in the browser. */
function PlaybackResumeController({ resumeKey }: { resumeKey?: string }) {
  const store = usePlayer();
  const canPlay = usePlayer((s) => Boolean(s.canPlay));
  const paused = usePlayer((s) => Boolean(s.paused));
  const didResume = useRef(false);
  const lastWriteAt = useRef(0);
  const keyRef = useRef(resumeKey);
  keyRef.current = resumeKey;
  const storeRef = useRef(store);
  storeRef.current = store;

  const flush = () => {
    const key = keyRef.current?.trim();
    if (!key) return;
    const s = storeRef.current;
    persistResumePosition(
      key,
      Number(s.currentTime ?? 0),
      Number(s.duration ?? 0),
    );
  };

  useEffect(() => {
    didResume.current = false;
    lastWriteAt.current = 0;
  }, [resumeKey]);

  useEffect(() => {
    const key = resumeKey?.trim();
    if (!key || !canPlay || didResume.current) return;

    const saved = readResumeTime(key);
    didResume.current = true;
    if (saved == null) return;

    const s = storeRef.current;
    const duration = Number(s.duration ?? 0);
    if (!shouldResumeAt(saved, duration)) {
      if (
        Number.isFinite(duration) &&
        duration > 0 &&
        saved >= duration - RESUME_END_GUARD_SEC
      ) {
        clearResumeTime(key);
      }
      return;
    }
    void s.seek(saved);
  }, [canPlay, resumeKey]);

  // Flush when the user pauses (after resume attempt; skip t≈0 no-ops).
  useEffect(() => {
    if (!resumeKey?.trim() || !didResume.current || !paused) return;
    const t = Number(storeRef.current.currentTime ?? 0);
    if (t < 1) return;
    flush();
  }, [paused, resumeKey]);

  useEffect(() => {
    const key = resumeKey?.trim();
    if (!key) return;

    const onHide = () => flush();
    const onVis = () => {
      if (document.visibilityState === "hidden") flush();
    };
    window.addEventListener("pagehide", onHide);
    document.addEventListener("visibilitychange", onVis);

    const id = window.setInterval(() => {
      if (storeRef.current.paused) return;
      const now = Date.now();
      if (now - lastWriteAt.current < RESUME_WRITE_MS) return;
      lastWriteAt.current = now;
      flush();
    }, RESUME_WRITE_MS);

    return () => {
      flush();
      window.clearInterval(id);
      window.removeEventListener("pagehide", onHide);
      document.removeEventListener("visibilitychange", onVis);
    };
  }, [resumeKey]);

  return null;
}

/**
 * Page-wide player shortcuts (YouTube-like + subtitle nav).
 * Skin already binds the same keys while the player is focused; document
 * target covers transcript / page chrome. Arrow seek uses capture so the
 * step stays ±5s even when the skin’s ±10s binding would otherwise win.
 */
function PlayerPageHotkeys({
  cues,
  lookup,
  makeActions,
  onToggleSubtitles,
  onToggleMaskFamiliar,
  onToggleCueTranslations,
}: {
  cues: VttCue[];
  lookup: Record<string, LookupResult>;
  makeActions: (lemma: string, cue: CueContext) => WordActions;
  onToggleSubtitles: () => void;
  onToggleMaskFamiliar: () => void;
  onToggleCueTranslations: () => void;
}) {
  const store = usePlayer();
  const cuesRef = useRef(cues);
  cuesRef.current = cues;
  const lookupRef = useRef(lookup);
  lookupRef.current = lookup;
  const makeActionsRef = useRef(makeActions);
  makeActionsRef.current = makeActions;
  const toggleSubsRef = useRef(onToggleSubtitles);
  toggleSubsRef.current = onToggleSubtitles;
  const toggleMaskRef = useRef(onToggleMaskFamiliar);
  toggleMaskRef.current = onToggleMaskFamiliar;
  const toggleCueRuRef = useRef(onToggleCueTranslations);
  toggleCueRuRef.current = onToggleCueTranslations;

  useEffect(() => {
    const seekToCue = (cue: VttCue) => {
      void store.seek(Math.max(0, cue.startSec + 0.01));
      void store.play();
    };

    const withFirstUnknown = (
      run: (actions: WordActions) => void,
    ): boolean => {
      const list = cuesRef.current;
      if (list.length === 0) return false;
      // Same “current cue” as A/S/D / transcript highlight (last started).
      const idx = findCueNavIndex(list, Number(store.currentTime ?? 0));
      if (idx < 0) return false;
      const cue = list[idx]!;
      const lemma = findFirstUnknownLemma(cue.text, lookupRef.current);
      if (!lemma) return false;
      run(makeActionsRef.current(lemma, cue));
      return true;
    };

    const onKeyDown = (e: KeyboardEvent) => {
      if (e.metaKey || e.ctrlKey || e.altKey) return;
      if (isEditableKeyboardTarget(e.target)) return;
      if (isMenuKeyboardTarget(e.target)) return;

      const currentTime = Number(store.currentTime ?? 0);
      // Physical key — works the same on EN/RU layouts (e.key would be "а"/"ь"/…).
      const code = e.code;

      // ±5s seek — capture so we override the skin’s default ±10s.
      if (code === "ArrowLeft" || code === "ArrowRight") {
        e.preventDefault();
        const delta = code === "ArrowLeft" ? -SEEK_STEP_SEC : SEEK_STEP_SEC;
        void store.seek(Math.max(0, currentTime + delta));
        return;
      }

      // Volume ↑/↓: only when the player is focused (skin’s player-scoped hotkeys).

      if (e.repeat) return;

      // Space: Video.js ignores it while a control button holds focus (common
      // after fullscreen). Rescue those presses; otherwise leave the document
      // Hotkey alone so the center play/pause bezel still fires.
      if (code === "Space") {
        if (!isActivatableKeyboardTarget(e.target)) return;
        e.preventDefault();
        e.stopImmediatePropagation();
        if (store.paused) void store.play();
        else void store.pause();
        focusPlayerSkin(e.target);
        return;
      }

      if (code === "KeyF") {
        e.preventDefault();
        if (store.isFullscreen) void store.exitFullscreen();
        else void store.requestFullscreen();
        return;
      }

      if (code === "KeyM") {
        e.preventDefault();
        const muted = Boolean(store.muted);
        const volume = Number(store.volume ?? 1);
        store.setMuted(!(muted || volume === 0));
        return;
      }

      if (code === "KeyC") {
        e.preventDefault();
        toggleSubsRef.current();
        return;
      }

      // H — hide/show familiar letters on the video overlay (listen mode).
      if (code === "KeyH") {
        e.preventDefault();
        toggleMaskRef.current();
        return;
      }

      // T — show/hide Russian cue translations above English overlay.
      if (code === "KeyT") {
        e.preventDefault();
        toggleCueRuRef.current();
        return;
      }

      // K / I / L — first unknown in the active cue → known / ignored / create card.
      if (code === "KeyK" || code === "KeyI" || code === "KeyL") {
        const ok =
          code === "KeyL"
            ? withFirstUnknown((a) => a.onCreateCard())
            : withFirstUnknown((a) =>
                code === "KeyK" ? a.onMarkKnown() : a.onIgnore(),
              );
        if (ok) e.preventDefault();
        return;
      }

      if (code === "KeyA" || code === "KeyS" || code === "KeyD") {
        const list = cuesRef.current;
        if (list.length === 0) return;

        e.preventDefault();
        const idx = findCueNavIndex(list, currentTime);

        if (code === "KeyA") {
          const target = list[idx <= 0 ? 0 : idx - 1];
          if (target) seekToCue(target);
          return;
        }

        if (code === "KeyS") {
          const target = list[idx < 0 ? 0 : idx];
          if (target) seekToCue(target);
          return;
        }

        // KeyD — next cue
        if (idx < 0) {
          seekToCue(list[0]!);
          return;
        }
        if (idx >= list.length - 1) return;
        seekToCue(list[idx + 1]!);
      }
    };

    document.addEventListener("keydown", onKeyDown, true);
    return () => document.removeEventListener("keydown", onKeyDown, true);
  }, [store]);

  return null;
}

function TranscriptLegend() {
  const t = useTranslations("player");
  const tStatus = useTranslations("status");
  const { showAllStatuses, setShowAllStatuses } = useHighlightFocus();
  return (
    <div className="flex flex-wrap items-center gap-x-3 gap-y-1 px-3 pb-2 text-[11px] text-muted-foreground">
      <span className="inline-flex items-center gap-1">
        <span className="hl-swatch hl-swatch-unknown" aria-hidden />
        {tStatus("unknown")}
      </span>
      <span className="inline-flex items-center gap-1">
        <span className="hl-swatch hl-swatch-learning" aria-hidden />
        {tStatus("learning")}
      </span>
      <span className="inline-flex items-center gap-1">
        <span className="hl-swatch hl-swatch-known" aria-hidden />
        {tStatus("known")}
      </span>
      <span className="inline-flex items-center gap-1">
        <span className="hl-swatch hl-swatch-ignored" aria-hidden />
        {tStatus("ignored")}
      </span>
      <button
        type="button"
        className="ml-auto text-[11px] underline-offset-2 hover:text-foreground hover:underline"
        onClick={() => setShowAllStatuses(!showAllStatuses)}
      >
        {showAllStatuses ? t("focusUnknown") : t("showAllStatuses")}
      </button>
    </div>
  );
}

/** Shared mount point in the skin’s trailing controls (before fullscreen). */
function useEpisodeControlsHost(skinEl: HTMLElement | null) {
  const [host, setHost] = useState<HTMLElement | null>(null);

  useEffect(() => {
    if (!skinEl) return;

    let cancelled = false;
    let mount: HTMLElement | null = null;

    const place = () => {
      // Default skin: .video-controls-secondary; Neutral: .video-controls-trailing.
      const secondary =
        skinEl.querySelector(".video-controls-trailing") ??
        skinEl.querySelector(".video-controls-secondary");
      if (!secondary || cancelled) return;

      if (!mount) {
        mount = document.createElement("span");
        mount.dataset.episodeSubtitlesSlot = "";
        mount.style.display = "contents";
      }

      // Sit where PiP used to be — immediately before fullscreen.
      const fullscreen = secondary.querySelector(".media-fullscreen-button");
      if (fullscreen) {
        if (mount.nextElementSibling !== fullscreen) {
          secondary.insertBefore(mount, fullscreen);
        }
      } else if (!mount.isConnected) {
        secondary.appendChild(mount);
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

  return host;
}

function SubtitlesControlButton({
  skinEl,
  enabled,
  onToggle,
}: {
  skinEl: HTMLElement | null;
  enabled: boolean;
  onToggle: () => void;
}) {
  const t = useTranslations("player");
  const { maskFamiliar, toggleMaskFamiliar } = useFamiliarMask();
  const host = useEpisodeControlsHost(skinEl);

  if (!host) return null;

  const maskLabel = maskFamiliar
    ? t("showKnownLetters")
    : t("hideKnownLetters");
  const subsLabel = enabled ? t("hideSubtitles") : t("showSubtitles");

  return createPortal(
    <>
      <Tooltip.Root side="top">
        <Tooltip.Trigger
          render={
            <button
              type="button"
              className={cn(
                "media-button episode-mask-familiar-button",
                maskFamiliar && "is-active",
              )}
              aria-label={maskLabel}
              aria-pressed={maskFamiliar}
              data-active={maskFamiliar ? "" : undefined}
              onClick={(e) => {
                e.stopPropagation();
                toggleMaskFamiliar();
              }}
              onPointerDown={(e) => e.stopPropagation()}
            >
              {maskFamiliar ? (
                <Asterisk className="media-button-icon" aria-hidden />
              ) : (
                <LetterA className="media-button-icon" aria-hidden />
              )}
            </button>
          }
        />
        <Tooltip.Popup className="media-popup media-popup-safe-area media-popup-transition media-popup-surface media-tooltip">
          <Tooltip.Label>{maskLabel}</Tooltip.Label>
          <Tooltip.Shortcut className="media-tooltip-shortcut">
            h
          </Tooltip.Shortcut>
        </Tooltip.Popup>
      </Tooltip.Root>
      <Tooltip.Root side="top">
        <Tooltip.Trigger
          render={
            <button
              type="button"
              className={cn(
                "media-button media-captions-button episode-subtitles-button",
                enabled && "is-active",
              )}
              aria-label={subsLabel}
              aria-pressed={enabled}
              data-active={enabled ? "" : undefined}
              onClick={(e) => {
                e.stopPropagation();
                onToggle();
              }}
              onPointerDown={(e) => e.stopPropagation()}
            >
              {enabled ? (
                <Captions className="media-button-icon" aria-hidden />
              ) : (
                <CaptionsOff className="media-button-icon" aria-hidden />
              )}
            </button>
          }
        />
        <Tooltip.Popup className="media-popup media-popup-safe-area media-popup-transition media-popup-surface media-tooltip">
          <Tooltip.Label>{subsLabel}</Tooltip.Label>
          <Tooltip.Shortcut className="media-tooltip-shortcut">
            c
          </Tooltip.Shortcut>
        </Tooltip.Popup>
      </Tooltip.Root>
    </>,
    host,
  );
}

function CueSidebar({
  cues,
  lookup,
  makeActions,
  emptyMessage,
}: {
  cues: VttCue[];
  lookup: Record<string, LookupResult>;
  makeActions: (lemma: string, cue: CueContext) => WordActions;
  emptyMessage?: string;
}) {
  const t = useTranslations("player");
  const store = usePlayer();
  // Store currentTime ticks every animation frame while playing. Selecting the
  // raw time re-renders all cue rows (~hundreds of WordTokens) at display Hz
  // and starves the volume bezel / video. Only notify when the cue index moves.
  const cuesRef = useRef(cues);
  cuesRef.current = cues;
  const activeIdx = usePlayer((s) => {
    const navIdx = findCueNavIndex(cuesRef.current, Number(s.currentTime ?? 0));
    return navIdx < 0 ? null : navIdx;
  });
  const playingIdx = usePlayer((s) =>
    findActiveCueIndex(cuesRef.current, Number(s.currentTime ?? 0)),
  );
  const cueRefs = useRef<(HTMLDivElement | null)[]>([]);
  const lastScrolledIdx = useRef<number | null>(null);

  useEffect(() => {
    if (playingIdx == null || playingIdx === lastScrolledIdx.current) return;

    const el = cueRefs.current[playingIdx];
    if (!el) return;

    const viewport = el.closest(
      "[data-slot='scroll-area-viewport']",
    ) as HTMLElement | null;
    if (!viewport) return;

    const elRect = el.getBoundingClientRect();
    const vpRect = viewport.getBoundingClientRect();
    const fullyVisible =
      elRect.top >= vpRect.top - 1 && elRect.bottom <= vpRect.bottom + 1;

    lastScrolledIdx.current = playingIdx;
    if (fullyVisible) return;

    // Put the active cue at the top of the transcript viewport.
    const nextTop = viewport.scrollTop + (elRect.top - vpRect.top);
    viewport.scrollTo({ top: Math.max(0, nextTop), behavior: "smooth" });
  }, [playingIdx]);

  return (
    <div className="flex h-full min-h-0 flex-col overflow-hidden rounded-xl bg-card max-xl:h-[min(70vh,calc(100vh-var(--yt-header-h)-96px))]">
      <div className="shrink-0 border-b px-3 py-2.5 text-sm font-medium">
        Transcript · click a word
      </div>
      {cues.length > 0 ? (
        <div className="shrink-0">
          <TranscriptLegend />
        </div>
      ) : null}
      <ScrollArea className="min-h-0 flex-1">
        <div className="flex flex-col gap-0.5 p-1.5 pt-0">
          {cues.map((cue, i) => (
            <CueContextMenu
              key={cue.index}
              ref={(node) => {
                cueRefs.current[i] = node;
              }}
              text={cue.text}
              className={cueRowClassName(activeIdx === i)}
              onSeek={() => {
                void store.seek(Math.max(0, cue.startSec + 0.01));
                void store.play();
              }}
            >
              <time className="w-12 shrink-0 pt-0.5 font-mono text-xs text-muted-foreground">
                {formatCueTime(cue.start)}
              </time>
              <p className="min-w-0 flex-1">
                {tokenizeLine(cue.text).map((tok, ti) => {
                  if (!(tok.isWord && tok.lemma)) {
                    return <span key={`${cue.index}-${ti}`}>{tok.text}</span>;
                  }
                  return (
                    <WordToken
                      key={`${cue.index}-${ti}`}
                      text={tok.text}
                      lemma={tok.lemma}
                      info={lookup[tok.lemma]}
                      actions={makeActions(tok.lemma, cue)}
                    />
                  );
                })}
              </p>
            </CueContextMenu>
          ))}
          {cues.length === 0 ? (
            <div className="flex flex-col gap-2 p-4 text-sm text-muted-foreground">
              <p>{emptyMessage ?? t("noSubtitles")}</p>
            </div>
          ) : null}
        </div>
      </ScrollArea>
    </div>
  );
}

function EpisodePlayerInner({
  src,
  title,
  subtitleOffsetKey,
  cues,
  lookup,
  makeActions,
  emptyTranscriptMessage,
  onMediaReady,
  revealed = true,
  resumeKey,
  onNextEpisode,
}: Props) {
  const videoBoxRef = useRef<HTMLDivElement>(null);
  const [skinEl, setSkinEl] = useState<HTMLElement | null>(null);
  const [subtitlesOn, setSubtitlesOn] = useState(true);
  const { toggleMaskFamiliar } = useFamiliarMask();
  const { toggleOverlayRu } = useCueTranslations();
  const offsetStorageKey = subtitleOffsetKey ?? title;
  const [subtitleOffsetMs, setSubtitleOffsetMs] = useState<SubtitleOffsetMs>(
    () =>
      typeof window === "undefined"
        ? 0
        : readStoredSubtitleOffset(offsetStorageKey),
  );
  const subtitleOffsetSec = subtitleOffsetMsToSec(subtitleOffsetMs);
  /** Shift cue clocks so overlay / transcript / hotkeys stay in sync with the offset. */
  const timedCues = useMemo(() => {
    if (subtitleOffsetSec === 0) return cues;
    return cues.map((c) => ({
      ...c,
      startSec: c.startSec + subtitleOffsetSec,
      endSec: c.endSec + subtitleOffsetSec,
    }));
  }, [cues, subtitleOffsetSec]);

  // Timing is stored per anime / upload — reload when that key changes.
  useEffect(() => {
    setSubtitleOffsetMs(readStoredSubtitleOffset(offsetStorageKey));
  }, [offsetStorageKey]);

  const onSubtitleOffsetChange = (next: SubtitleOffsetMs) => {
    setSubtitleOffsetMs(next);
    storeSubtitleOffset(next, offsetStorageKey);
  };

  useEffect(() => {
    const box = videoBoxRef.current;
    if (!box) return;

    const findSkin = () =>
      (box.querySelector(".episode-video-skin") as HTMLElement | null) ??
      (box.querySelector(".media-skin") as HTMLElement | null);

    const existing = findSkin();
    if (existing) {
      setSkinEl(existing);
      return;
    }

    const observer = new MutationObserver(() => {
      const found = findSkin();
      if (found) {
        setSkinEl(found);
        observer.disconnect();
      }
    });
    observer.observe(box, { childList: true, subtree: true });
    return () => observer.disconnect();
  }, []);

  // Keep keyboard focus on the skin after control clicks / fullscreen so Space
  // reaches the player Hotkey (and shows the center play/pause bezel).
  useEffect(() => {
    const box = videoBoxRef.current;
    if (!box) return;

    const skinOf = () =>
      (box.querySelector(".episode-video-skin") as HTMLElement | null) ??
      (box.querySelector(".media-skin") as HTMLElement | null);

    const refocusSkin = () => {
      const skin = skinOf();
      if (!skin) return;
      if (skin.contains(document.activeElement)) {
        // Focus is on a control button — park it on the skin itself.
        const active = document.activeElement;
        if (
          active instanceof HTMLElement &&
          active !== skin &&
          active.matches('button, a[href], [role="button"], [role="slider"]')
        ) {
          skin.focus({ preventScroll: true });
        }
      } else if (document.fullscreenElement === skin) {
        skin.focus({ preventScroll: true });
      }
    };

    const onPointerUp = (e: PointerEvent) => {
      if (!(e.target instanceof Element) || !box.contains(e.target)) return;
      if (
        e.target.closest(
          '[role="menu"], input, textarea, select, [contenteditable="true"]',
        )
      ) {
        return;
      }
      if (!e.target.closest('button, a[href], [role="button"], [role="slider"]')) {
        return;
      }
      requestAnimationFrame(refocusSkin);
    };

    const onFsChange = () => {
      requestAnimationFrame(refocusSkin);
    };

    box.addEventListener("pointerup", onPointerUp, true);
    document.addEventListener("fullscreenchange", onFsChange);
    return () => {
      box.removeEventListener("pointerup", onPointerUp, true);
      document.removeEventListener("fullscreenchange", onFsChange);
    };
  }, []);

  return (
    <VideoPlayer>
      <PlaybackHoldProvider>
        <MediaReadyController onMediaReady={onMediaReady} />
        <PlaybackResumeController resumeKey={resumeKey} />
        {revealed ? (
          <>
            {/* Space / f / m / arrows; A/S/D cue nav; C overlay; H mask; T RU; K/I known/ignored. */}
            <Hotkey keys="Space" action="togglePaused" target="document" />
            <PlayerPageHotkeys
              cues={timedCues}
              lookup={lookup}
              makeActions={makeActions}
              onToggleSubtitles={() => setSubtitlesOn((v) => !v)}
              onToggleMaskFamiliar={toggleMaskFamiliar}
              onToggleCueTranslations={toggleOverlayRu}
            />
          </>
        ) : null}
        {/*
          xl: video + transcript share row 1 (equal height via stretch).
          Title sits in row 2 under the video only.
          Mobile stacks: video → title → transcript.
        */}
        <div className="grid gap-4 xl:grid-cols-[minmax(0,1fr)_var(--yt-secondary)] xl:gap-x-6 xl:gap-y-3">
          <div
            ref={videoBoxRef}
            className="min-w-0 overflow-hidden rounded-xl bg-black"
          >
            <VideoSkin
              className="episode-video-skin"
              style={
                {
                  "--media-accent-color": "var(--yt-red)",
                  "--media-accent-text-color": "#fff",
                  "--media-border-radius": "0px",
                  "--media-border-color": "transparent",
                  "--media-font-family":
                    'var(--font-google-sans), "Google Sans", Arial, Helvetica, sans-serif',
                } as CSSProperties
              }
            >
              {/\/api\/anime\/cache\/\d+\/video(?:\?|$)/.test(src) ? (
                <HlsJsVideo src={src} playsInline preload="auto" />
              ) : (
                <Video src={src} playsInline preload="auto" />
              )}
              <BlockMouseEdgeSeek />
              <SubtitleOverlay
                cues={timedCues}
                lookup={lookup}
                makeActions={makeActions}
                visible={subtitlesOn}
              />
              {onNextEpisode ? (
                <NextEpisodeController onNext={onNextEpisode} />
              ) : null}
              <SubtitlesControlButton
                skinEl={skinEl}
                enabled={subtitlesOn}
                onToggle={() => setSubtitlesOn((v) => !v)}
              />
              <EpisodeVolumeControl skinEl={skinEl} />
              <EpisodeSettingsMenu
                skinEl={skinEl}
                subtitleOffset={subtitleOffsetMs}
                onSubtitleOffsetChange={onSubtitleOffsetChange}
              />
            </VideoSkin>
          </div>
          {title ? (
            <div className="min-w-0 px-0.5 xl:col-start-1 xl:row-start-2">
              <h2 className="text-xl font-medium leading-snug tracking-tight">
                {title}
              </h2>
            </div>
          ) : null}
          {/*
            xl:h-0 + xl:min-h-full — row height comes from the video only;
            sidebar stretches to that height without expanding the row.
          */}
          <div className="min-h-0 min-w-0 xl:col-start-2 xl:row-start-1 xl:h-0 xl:min-h-full">
            <CueSidebar
              cues={timedCues}
              lookup={lookup}
              makeActions={makeActions}
              emptyMessage={emptyTranscriptMessage}
            />
          </div>
        </div>
      </PlaybackHoldProvider>
    </VideoPlayer>
  );
}

export function EpisodePlayer(props: Props) {
  return (
    <HighlightFocusProvider>
      <FamiliarMaskProvider>
        <CueTranslationsProvider cues={props.cues}>
          <EpisodePlayerInner {...props} />
        </CueTranslationsProvider>
      </FamiliarMaskProvider>
    </HighlightFocusProvider>
  );
}
