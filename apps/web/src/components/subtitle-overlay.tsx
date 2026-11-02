"use client";

import {
  useEffect,
  useMemo,
  useRef,
  type MouseEvent,
  type PointerEvent,
} from "react";
import { usePlayer } from "@videojs/react/video";
import { usePlaybackHold } from "@/components/playback-hold";
import { tokenizeLine } from "@/lib/lemma";
import type { LookupResult } from "@/lib/types";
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

export function SubtitleOverlay({
  cues,
  lookup,
  makeActions,
  visible = true,
}: Props) {
  const currentTime = usePlayer((s) => s.currentTime ?? 0);
  const cue = useMemo(
    () => findActiveCue(cues, currentTime),
    [cues, currentTime],
  );
  const hold = usePlaybackHold();
  const holding = useRef(false);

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

  if (!visible || !cue?.text) return null;

  const stopPlayerGesture = (e: MouseEvent | PointerEvent) => {
    // Keep Video.js tap-to-pause from firing under the cue strip.
    e.stopPropagation();
  };

  return (
    <div
      className="subtitle-overlay"
      aria-live="polite"
      onContextMenu={(e) => {
        // Keep Video.js / media-chrome from eating word context menus.
        e.stopPropagation();
      }}
    >
      <div className="subtitle-cue-wrap">
        <p
          className="subtitle-cue"
          data-interactive=""
          onPointerEnter={beginHold}
          onPointerLeave={releaseHold}
          onPointerDown={stopPlayerGesture}
          onPointerUp={stopPlayerGesture}
          onClick={stopPlayerGesture}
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
    </div>
  );
}
