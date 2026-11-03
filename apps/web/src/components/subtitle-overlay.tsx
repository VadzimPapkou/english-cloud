"use client";

import {
  useEffect,
  useMemo,
  useRef,
  useState,
  type CSSProperties,
  type MouseEvent,
  type PointerEvent,
} from "react";
import { usePlayer } from "@videojs/react/video";
import { usePlaybackHold } from "@/components/playback-hold";
import { tokenizeLine } from "@/lib/lemma";
import type { LookupResult } from "@/lib/types";
import { getContainContentBox } from "@/lib/video-content-box";
import type { VttCue } from "@/lib/vtt";
import { WordToken, type WordActions } from "@/components/word-token";

type CueContext = Pick<VttCue, "text" | "startSec" | "endSec">;

type Props = {
  cues: VttCue[];
  lookup: Record<string, LookupResult>;
  makeActions: (lemma: string, cue: CueContext) => WordActions;
  visible?: boolean;
};

function findActiveCue(cues: VttCue[], t: number): VttCue | null {
  for (const c of cues) {
    if (t >= c.startSec && t <= c.endSec) return c;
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

export function SubtitleOverlay({
  cues,
  lookup,
  makeActions,
  visible = true,
}: Props) {
  const store = usePlayer();
  const currentTime = usePlayer((s) => s.currentTime ?? 0);
  const cue = useMemo(
    () => findActiveCue(cues, currentTime),
    [cues, currentTime],
  );
  const hold = usePlaybackHold();
  const holding = useRef(false);
  const overlayRef = useRef<HTMLDivElement>(null);
  const [overlayStyle, setOverlayStyle] = useState<CSSProperties | undefined>();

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

  // Anchor the cue band to the object-fit: contain picture (not the letterbox).
  useEffect(() => {
    if (!visible) {
      setOverlayStyle(undefined);
      return;
    }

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
      const box = getContainContentBox(
        skin.clientWidth,
        skin.clientHeight,
        video.videoWidth,
        video.videoHeight,
      );
      if (!box) {
        setOverlayStyle(undefined);
        return;
      }
      const inset = captionInsetPx(box.height);
      const pictureEdge = box.bottom + inset;
      // Lift above the real control bar when it would cover the cue.
      const controlsOn = skin.hasAttribute("data-controls-visible");
      const bottom = controlsOn
        ? Math.max(pictureEdge, controlsClearancePx(skin))
        : pictureEdge;
      setOverlayStyle({
        left: box.left,
        width: box.width,
        right: "auto",
        bottom,
      });
    };

    const bindVideo = (el: HTMLVideoElement) => {
      video = el;
      el.addEventListener("loadedmetadata", apply);
      apply();
      ro?.disconnect();
      ro = new ResizeObserver(apply);
      ro.observe(skin);
      ro.observe(el);
    };

    // data-controls-visible toggles on the skin — re-clamp after layout.
    const controlsMo = new MutationObserver(() => {
      apply();
      requestAnimationFrame(apply);
    });
    controlsMo.observe(skin, {
      attributes: true,
      attributeFilter: ["data-controls-visible"],
    });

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
      controlsMo.disconnect();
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
      style={overlayStyle}
      aria-live="polite"
      onContextMenu={(e) => {
        // Keep Video.js / media-chrome from eating word context menus.
        e.stopPropagation();
      }}
    >
      {cue?.text ? (
        <div className="subtitle-cue-wrap">
          <p
            className="subtitle-cue"
            data-interactive=""
            onPointerEnter={beginHold}
            onPointerLeave={releaseHold}
            onPointerDown={stopPlayerGesture}
            onPointerUp={stopPlayerGesture}
            onClick={stopPlayerGesture}
            onDoubleClick={(e) => {
              stopPlayerGesture(e);
              void store.seek(cue.startSec + 0.01);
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
