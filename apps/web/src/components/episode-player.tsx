"use client";

import { useEffect, useRef, useState, type CSSProperties } from "react";
import { createPortal } from "react-dom";
import "@videojs/react/video/skin.css";
import { Hotkey, Tooltip } from "@videojs/react";
import { Video, VideoPlayer, VideoSkin, usePlayer } from "@videojs/react/video";
import { HlsJsVideo } from "@videojs/react/media/hlsjs-video";
import { Captions, CaptionsOff } from "lucide-react";
import { PlaybackHoldProvider } from "@/components/playback-hold";
import {
  HighlightFocusProvider,
  useHighlightFocus,
} from "@/components/highlight-focus";
import {
  CueContextMenu,
  cueRowClassName,
} from "@/components/cue-context-menu";
import { SubtitleOverlay } from "@/components/subtitle-overlay";
import { ScrollArea } from "@/components/ui/scroll-area";
import type { LookupResult } from "@/lib/types";
import { formatCueTime, type VttCue } from "@/lib/vtt";
import { tokenizeLine } from "@/lib/lemma";
import { WordToken, type WordActions } from "@/components/word-token";
import { cn } from "@/lib/utils";

type CueContext = Pick<VttCue, "text" | "startSec" | "endSec">;

type Props = {
  src: string;
  title?: string;
  cues: VttCue[];
  lookup: Record<string, LookupResult>;
  makeActions: (lemma: string, cue: CueContext) => WordActions;
  /** Fires once when media has enough data to start playback. */
  onMediaReady?: () => void;
  /** When false, keep buffering but don't autoplay / page hotkeys yet. */
  revealed?: boolean;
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

const SEEK_STEP_SEC = 5;

/** Notify parent once media can play; start playback only after UI reveal. */
function MediaReadyController({
  revealed,
  onMediaReady,
}: {
  revealed: boolean;
  onMediaReady?: () => void;
}) {
  const store = usePlayer();
  const canPlay = usePlayer((s) => Boolean(s.canPlay));
  const notified = useRef(false);
  const playAttempted = useRef(false);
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

  useEffect(() => {
    if (!revealed || playAttempted.current) return;
    playAttempted.current = true;
    void store.play().catch(() => {
      // Autoplay blocked by the browser — user can press play.
      playAttempted.current = false;
    });
  }, [revealed, store]);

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
  onToggleSubtitles,
}: {
  cues: VttCue[];
  onToggleSubtitles: () => void;
}) {
  const store = usePlayer();
  const cuesRef = useRef(cues);
  cuesRef.current = cues;
  const toggleSubsRef = useRef(onToggleSubtitles);
  toggleSubsRef.current = onToggleSubtitles;

  useEffect(() => {
    const seekToCue = (cue: VttCue) => {
      void store.seek(cue.startSec + 0.01);
      void store.play();
    };

    const onKeyDown = (e: KeyboardEvent) => {
      if (e.metaKey || e.ctrlKey || e.altKey) return;
      if (isEditableKeyboardTarget(e.target)) return;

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
  const { showAllStatuses, setShowAllStatuses } = useHighlightFocus();
  return (
    <div className="flex flex-wrap items-center gap-x-3 gap-y-1 px-3 pb-2 text-[11px] text-muted-foreground">
      <span className="inline-flex items-center gap-1">
        <span className="hl-swatch hl-swatch-unknown" aria-hidden />
        unknown
      </span>
      <span className="inline-flex items-center gap-1">
        <span className="hl-swatch hl-swatch-learning" aria-hidden />
        learning
      </span>
      <span className="inline-flex items-center gap-1">
        <span className="hl-swatch hl-swatch-known" aria-hidden />
        known
      </span>
      <span className="inline-flex items-center gap-1">
        <span className="hl-swatch hl-swatch-ignored" aria-hidden />
        ignored
      </span>
      <button
        type="button"
        className="ml-auto text-[11px] underline-offset-2 hover:text-foreground hover:underline"
        onClick={() => setShowAllStatuses(!showAllStatuses)}
      >
        {showAllStatuses ? "Focus unknown" : "Show all statuses"}
      </button>
    </div>
  );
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

  if (!host) return null;

  const label = enabled ? "Hide subtitles" : "Show subtitles";

  return createPortal(
    <Tooltip.Root side="top">
      <Tooltip.Trigger
        render={
          <button
            type="button"
            className={cn(
              "media-button media-captions-button episode-subtitles-button",
              enabled && "is-active",
            )}
            aria-label={label}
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
        <Tooltip.Label>{label}</Tooltip.Label>
        <Tooltip.Shortcut className="media-tooltip-shortcut">
          c
        </Tooltip.Shortcut>
      </Tooltip.Popup>
    </Tooltip.Root>,
    host,
  );
}

function CueSidebar({
  cues,
  lookup,
  makeActions,
  heightPx,
}: {
  cues: VttCue[];
  lookup: Record<string, LookupResult>;
  makeActions: (lemma: string, cue: CueContext) => WordActions;
  heightPx: number | null;
}) {
  const store = usePlayer();
  // Indices only — avoid re-rendering the whole transcript on every timeupdate.
  const activeIdx = usePlayer((s) => {
    const t = Number(s.currentTime ?? 0);
    const idx = findCueNavIndex(cues, t);
    return idx < 0 ? null : idx;
  });
  const playingIdx = usePlayer((s) =>
    findActiveCueIndex(cues, Number(s.currentTime ?? 0)),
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
    <div
      className="flex flex-col overflow-hidden rounded-xl bg-card lg:sticky lg:top-[calc(var(--yt-header-h)+12px)]"
      style={
        heightPx
          ? ({
              height: heightPx,
              "--transcript-h": `${heightPx}px`,
            } as CSSProperties)
          : undefined
      }
    >
      <div className="shrink-0 border-b px-3 py-2.5 text-sm font-medium">
        Transcript · click a word
      </div>
      <div className="shrink-0">
        <TranscriptLegend />
      </div>
      <ScrollArea
        className={cn(
          "min-h-0 flex-1",
          !heightPx && "h-[min(70vh,calc(100vh-var(--yt-header-h)-96px))]",
        )}
      >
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
                void store.seek(cue.startSec + 0.01);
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
            <p className="p-4 text-sm text-muted-foreground">No cues loaded.</p>
          ) : null}
        </div>
      </ScrollArea>
    </div>
  );
}

function EpisodePlayerInner({
  src,
  title,
  cues,
  lookup,
  makeActions,
  onMediaReady,
  revealed = true,
}: Props) {
  const videoBoxRef = useRef<HTMLDivElement>(null);
  const [videoHeight, setVideoHeight] = useState<number | null>(null);
  const [skinEl, setSkinEl] = useState<HTMLElement | null>(null);
  const [subtitlesOn, setSubtitlesOn] = useState(true);
  /** Native media ratio — YouTube sizes the player to the video, not a fixed 16:9. */
  const [videoAspect, setVideoAspect] = useState<string | null>(null);

  useEffect(() => {
    const el = videoBoxRef.current;
    if (!el || typeof ResizeObserver === "undefined") return;

    const sync = () => {
      // While the skin is in browser fullscreen its box is the monitor — keep the last layout height.
      const fs = document.fullscreenElement;
      if (fs && (fs === el || el.contains(fs))) return;
      const h = el.getBoundingClientRect().height;
      if (h > 0) setVideoHeight(Math.round(h));
    };

    const ro = new ResizeObserver(sync);
    ro.observe(el);
    document.addEventListener("fullscreenchange", sync);
    sync();
    return () => {
      ro.disconnect();
      document.removeEventListener("fullscreenchange", sync);
    };
  }, []);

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

  // Match the player frame to the video’s intrinsic aspect (YouTube in-page behavior).
  useEffect(() => {
    const box = videoBoxRef.current;
    if (!box) return;

    setVideoAspect(null);

    let video: HTMLVideoElement | null = null;
    let mo: MutationObserver | null = null;

    const readAspect = () => {
      if (!video || video.videoWidth <= 0 || video.videoHeight <= 0) return;
      setVideoAspect(`${video.videoWidth} / ${video.videoHeight}`);
    };

    const bind = (el: HTMLVideoElement) => {
      video = el;
      el.addEventListener("loadedmetadata", readAspect);
      readAspect();
    };

    const existing = box.querySelector("video") as HTMLVideoElement | null;
    if (existing) {
      bind(existing);
    } else {
      mo = new MutationObserver(() => {
        const found = box.querySelector("video") as HTMLVideoElement | null;
        if (!found) return;
        mo?.disconnect();
        mo = null;
        bind(found);
      });
      mo.observe(box, { childList: true, subtree: true });
    }

    return () => {
      mo?.disconnect();
      video?.removeEventListener("loadedmetadata", readAspect);
    };
  }, [src]);

  return (
    <VideoPlayer>
      <PlaybackHoldProvider>
        <MediaReadyController
          revealed={revealed}
          onMediaReady={onMediaReady}
        />
        {revealed ? (
          <>
            {/* Space / f / m / arrows anywhere on the page; A/S/D cue nav; C toggles overlay. */}
            <Hotkey keys="Space" action="togglePaused" target="document" />
            <PlayerPageHotkeys
              cues={cues}
              onToggleSubtitles={() => setSubtitlesOn((v) => !v)}
            />
          </>
        ) : null}
        <div className="grid items-start gap-4 xl:grid-cols-[minmax(0,1fr)_var(--yt-secondary)] xl:gap-6">
          <div className="min-w-0">
            <div
              ref={videoBoxRef}
              className="overflow-hidden rounded-xl bg-black"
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
                      "var(--font-roboto), Roboto, Arial, Helvetica, sans-serif",
                    ...(videoAspect
                      ? { "--episode-video-aspect": videoAspect }
                      : null),
                  } as CSSProperties
                }
              >
                {/\/api\/anime\/cache\/\d+\/video(?:\?|$)/.test(src) ? (
                  <HlsJsVideo src={src} playsInline preload="auto" />
                ) : (
                  <Video src={src} playsInline preload="auto" />
                )}
                <SubtitleOverlay
                  cues={cues}
                  lookup={lookup}
                  makeActions={makeActions}
                  visible={subtitlesOn}
                />
                <SubtitlesControlButton
                  skinEl={skinEl}
                  enabled={subtitlesOn}
                  onToggle={() => setSubtitlesOn((v) => !v)}
                />
              </VideoSkin>
            </div>
            {title ? (
              <div className="mt-3 px-0.5">
                <h2 className="text-xl font-medium leading-snug tracking-tight">
                  {title}
                </h2>
                <p className="mt-1 text-sm text-muted-foreground">
                  Hover overlay to pause · click a word for the menu
                </p>
              </div>
            ) : null}
          </div>
          <div className="min-w-0">
            <CueSidebar
              cues={cues}
              lookup={lookup}
              makeActions={makeActions}
              heightPx={videoHeight}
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
      <EpisodePlayerInner {...props} />
    </HighlightFocusProvider>
  );
}
