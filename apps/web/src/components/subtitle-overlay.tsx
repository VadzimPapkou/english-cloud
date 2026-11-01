"use client";

import { useMemo } from "react";
import { usePlayer } from "@videojs/react/video";
import { tokenizeLine } from "@/lib/lemma";
import type { LookupResult } from "@/lib/types";
import type { VttCue } from "@/lib/vtt";
import { WordToken, type WordActions } from "@/components/word-token";

type Props = {
  cues: VttCue[];
  lookup: Record<string, LookupResult>;
  makeActions: (lemma: string, context: string) => WordActions;
};

function findActiveCue(cues: VttCue[], t: number): VttCue | null {
  for (const c of cues) {
    if (t >= c.startSec && t <= c.endSec) return c;
    if (t < c.startSec) return null;
  }
  return null;
}

export function SubtitleOverlay({ cues, lookup, makeActions }: Props) {
  const currentTime = usePlayer((s) => s.currentTime ?? 0);
  const cue = useMemo(
    () => findActiveCue(cues, currentTime),
    [cues, currentTime],
  );

  if (!cue?.text) return null;

  return (
    <div
      className="subtitle-overlay"
      aria-live="polite"
      onContextMenu={(e) => {
        // Keep Video.js / media-chrome from eating word context menus.
        e.stopPropagation();
      }}
    >
      <p className="subtitle-cue">
        {tokenizeLine(cue.text).map((tok, ti) =>
          tok.isWord && tok.lemma ? (
            <WordToken
              key={`${cue.index}-${ti}`}
              text={tok.text}
              lemma={tok.lemma}
              info={lookup[tok.lemma]}
              actions={makeActions(tok.lemma, cue.text)}
              pauseOnHover
            />
          ) : (
            <span key={`${cue.index}-${ti}`}>{tok.text}</span>
          ),
        )}
      </p>
    </div>
  );
}
