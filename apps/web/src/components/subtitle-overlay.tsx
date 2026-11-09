"use client";

import {
  useEffect,
  useRef,
  useState,
  type MouseEvent,
  type PointerEvent,
} from "react";
import { usePlayer } from "@videojs/react/video";
import { useFamiliarMask } from "@/components/familiar-mask";
import { usePlaybackHold } from "@/components/playback-hold";
import { useCueTranslations } from "@/hooks/use-cue-translations";
import { tokenizeLine } from "@/lib/lemma";
import type { LookupResult } from "@/lib/types";
import { getContainContentBox } from "@/lib/video-content-box";
import type { VttCue } from "@/lib/vtt";
import { WordToken, type WordActions } from "@/components/word-token";

type CueContext = Pick<VttCue, "index" | "text" | "startSec" | "endSec">;

type Props = {
  cues: VttCue[];
  lookup: Record<string, LookupResult>;
  makeActions: (lemma: string, cue: CueContext) => WordActions;
  visible?: boolean;
};

function findActiveCueIndex(cues: VttCue[], t: number): number | null {
  for (let i = 0; i < cues.length; i++) {
    const c = cues[i]!;
    if (t >= c.startSec && t <= c.endSec) return i;
    if (t < c.startSec) return null;
  }
  return null;
}

/** Tight inset from the bottom of the painted picture (~YouTube rest position). */
function captionInsetPx(contentHeight: number): number {
  return Math.max(8, Math.round(contentHeight * 0.012));
}

/** Gap between the top of the control chrome and the cue band. */
const CONTROLS_GAP_PX = 10;

/** Distance from player bottom that keeps cues clear of the visible control bar. */
function controlsClearancePx(skin: HTMLElement): number {
  const bar = skin.querySelector(
    ".video-controls-content",
  ) as HTMLElement | null;
  if (bar) {
    const skinRect = skin.getBoundingClientRect();
    const barRect = bar.getBoundingClientRect();
    const fromBottom = skinRect.bottom - barRect.top;
    if (fromBottom > 0) return Math.ceil(fromBottom) + CONTROLS_GAP_PX;
  }
  // Fallback ≈ skin’s --media-caption-controls-y (spacing * 16).
  const spacing =
    parseFloat(getComputedStyle(skin).getPropertyValue("--media-spacing")) || 4;
  return Math.round(spacing * 16) + CONTROLS_GAP_PX;
}

/**
 * Anchor the cue band to the object-fit: contain picture.
 * Lift is driven by CSS (`data-controls-visible` → translateY) so it stays on
 * the compositor with the control fade — no React setState on hover.
 */
function applyOverlayGeometry(
  overlay: HTMLElement,
  skin: HTMLElement,
  video: HTMLVideoElement,
) {
  const box = getContainContentBox(
    skin.clientWidth,
    skin.clientHeight,
    video.videoWidth,
    video.videoHeight,
  );
  if (!box) {
    overlay.style.removeProperty("left");
    overlay.style.removeProperty("width");
    overlay.style.removeProperty("right");
    overlay.style.removeProperty("--subtitle-rest-bottom");
    overlay.style.removeProperty("--subtitle-controls-lift");
    return;
  }

  const inset = captionInsetPx(box.height);
  const restBottom = box.bottom + inset;
  const lift = Math.max(0, controlsClearancePx(skin) - restBottom);

  overlay.style.left = `${box.left}px`;
  overlay.style.width = `${box.width}px`;
  overlay.style.right = "auto";
  overlay.style.setProperty("--subtitle-rest-bottom", `${restBottom}px`);
  overlay.style.setProperty("--subtitle-controls-lift", `${lift}px`);
}

export function SubtitleOverlay({
  cues,
  lookup,
  makeActions,
  visible = true,
}: Props) {
  const store = usePlayer();
  // currentTime updates every RAF — select cue index so we only re-render when
  // the active line changes (cuesRef keeps subtitle-offset updates fresh).
  const cuesRef = useRef(cues);
  cuesRef.current = cues;
  const cueIndex = usePlayer((s) =>
    findActiveCueIndex(cuesRef.current, Number(s.currentTime ?? 0)),
  );
  const cue = cueIndex == null ? null : (cues[cueIndex] ?? null);
  const { maskFamiliar } = useFamiliarMask();
  const { getTranslation, showOverlayRu } = useCueTranslations();
  const cueRu =
    showOverlayRu && cue?.text ? getTranslation(cue.text) : undefined;
  const [cueHovered, setCueHovered] = useState(false);
  const hold = usePlaybackHold();
  const holding = useRef(false);
  const overlayRef = useRef<HTMLDivElement>(null);

  const beginHold = () => {
    if (holding.current) return;
    holding.current = true;
    hold.start();
  };

  const releaseHold = () => {
    if (!holding.current) return;
    holding.current = false;
    hold.end();
  };

  // New cue / hide overlay — drop hover reveal so the next line starts masked.
  useEffect(() => {
    setCueHovered(false);
  }, [cue?.text, visible]);

  useEffect(() => {
    return () => {
      if (holding.current) {
        holding.current = false;
        hold.end();
      }
    };
  }, [hold]);

  // Cue gaps / hidden overlay unmount the strip without pointerleave — drop the hold.
  useEffect(() => {
    if (!visible || !cue?.text) releaseHold();
    // eslint-disable-next-line react-hooks/exhaustive-deps -- only when cue or visibility drops
  }, [cue?.text, visible]);

  useEffect(() => {
    if (!visible) return;

    const overlay = overlayRef.current;
    if (!overlay) return;

    const skin = overlay.closest(".media-skin") as HTMLElement | null;
    if (!skin) return;

    let video = skin.querySelector("video") as HTMLVideoElement | null;
    let cancelled = false;
    let ro: ResizeObserver | null = null;
    let mo: MutationObserver | null = null;

    const apply = () => {
      if (cancelled || !video) return;
      applyOverlayGeometry(overlay, skin, video);
    };

    const bindVideo = (el: HTMLVideoElement) => {
      video = el;
      el.addEventListener("loadedmetadata", apply);
      apply();
      ro?.disconnect();
      ro = new ResizeObserver(apply);
      ro.observe(skin);
      ro.observe(el);
      const bar = skin.querySelector(".video-controls-content");
      if (bar) ro.observe(bar);
    };

    if (video) {
      bindVideo(video);
    } else {
      mo = new MutationObserver(() => {
        const found = skin.querySelector("video") as HTMLVideoElement | null;
        if (!found) return;
        mo?.disconnect();
        mo = null;
        bindVideo(found);
      });
      mo.observe(skin, { childList: true, subtree: true });
    }

    return () => {
      cancelled = true;
      mo?.disconnect();
      ro?.disconnect();
      video?.removeEventListener("loadedmetadata", apply);
    };
  }, [visible]);

  if (!visible) return null;

  const stopPlayerGesture = (e: MouseEvent | PointerEvent) => {
    // Keep Video.js tap-to-pause from firing under the cue strip.
    e.stopPropagation();
  };

  return (
    <div
      ref={overlayRef}
      className="subtitle-overlay"
      aria-live="polite"
      onContextMenu={(e) => {
        // Keep Video.js / media-chrome from eating word context menus.
        e.stopPropagation();
      }}
    >
      {cue?.text ? (
        <div className="subtitle-cue-wrap">
          {cueRu ? (
            <p className="subtitle-cue-ru" aria-hidden={false}>
              {cueRu}
            </p>
          ) : null}
          <p
            className="subtitle-cue"
            data-interactive=""
            onPointerEnter={() => {
              setCueHovered(true);
              beginHold();
            }}
            onPointerLeave={() => {
              setCueHovered(false);
              releaseHold();
            }}
            onPointerDown={stopPlayerGesture}
            onPointerUp={stopPlayerGesture}
            onClick={stopPlayerGesture}
            onDoubleClick={(e) => {
              stopPlayerGesture(e);
              // Portal menus bubble in React — ignore dblclicks from word UI.
              if (
                e.target instanceof Element &&
                e.target.closest(
                  ".subtitle-word, [data-slot='context-menu-content']",
                )
              ) {
                return;
              }
              void store.seek(Math.max(0, cue.startSec + 0.01));
              void store.play();
            }}
          >
            {tokenizeLine(cue.text).map((tok, ti) =>
              tok.isWord && tok.lemma ? (
                <WordToken
                  key={`${cue.index}-${ti}`}
                  text={tok.text}
                  lemma={tok.lemma}
                  info={lookup[tok.lemma]}
                  actions={makeActions(tok.lemma, cue)}
                  pauseOnHover
                  maskFamiliar={maskFamiliar && !cueHovered}
                />
              ) : (
                <span key={`${cue.index}-${ti}`}>{tok.text}</span>
              ),
            )}
          </p>
        </div>
      ) : null}
    </div>
  );
}
