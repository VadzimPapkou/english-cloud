"use client";

import { type CSSProperties } from "react";
import "@videojs/react/video/skin.css";
import { Video, VideoPlayer, VideoSkin, usePlayer } from "@videojs/react/video";
import { PlaybackHoldProvider } from "@/components/playback-hold";
import {
  HighlightFocusProvider,
  useHighlightFocus,
} from "@/components/highlight-focus";
import { SubtitleOverlay } from "@/components/subtitle-overlay";
import { ScrollArea } from "@/components/ui/scroll-area";
import type { LookupResult } from "@/lib/types";
import { formatCueTime, type VttCue } from "@/lib/vtt";
import { tokenizeLine } from "@/lib/lemma";
import { WordToken, type WordActions } from "@/components/word-token";
import { cn } from "@/lib/utils";

type Props = {
  src: string;
  title?: string;
  cues: VttCue[];
  lookup: Record<string, LookupResult>;
  makeActions: (lemma: string, context: string) => WordActions;
};

function TranscriptLegend() {
  const { showAllStatuses, setShowAllStatuses } = useHighlightFocus();
  return (
    <div className="flex flex-wrap items-center gap-x-3 gap-y-1 px-3 pb-2 text-[11px] text-muted-foreground">
      <span className="inline-flex items-center gap-1">
        <span className="hl-swatch hl-swatch-unknown" aria-hidden />
        unknown
      </span>
      <span className="text-muted-foreground/50" aria-hidden>
        ·
      </span>
      <span className="inline-flex items-center gap-1">
        <span className="hl-swatch hl-swatch-learning" aria-hidden />
        learning
      </span>
      <span className="text-muted-foreground/50" aria-hidden>
        ·
      </span>
      <span className="inline-flex items-center gap-1">
        <span className="hl-swatch hl-swatch-known" aria-hidden />
        known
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

function CueSidebar({
  cues,
  lookup,
  makeActions,
}: {
  cues: VttCue[];
  lookup: Record<string, LookupResult>;
  makeActions: (lemma: string, context: string) => WordActions;
}) {
  const currentTime = usePlayer((s) => s.currentTime ?? 0);
  const store = usePlayer();

  let activeIdx: number | null = null;
  for (let i = 0; i < cues.length; i++) {
    const c = cues[i]!;
    if (currentTime >= c.startSec && currentTime <= c.endSec) {
      activeIdx = i;
    }
    if (currentTime < c.startSec) break;
    activeIdx = i;
  }

  return (
    <div className="overflow-hidden rounded-xl bg-card lg:sticky lg:top-[calc(var(--yt-header-h)+12px)]">
      <div className="border-b px-3 py-2.5 text-sm font-medium">
        Transcript · click a word
      </div>
      <TranscriptLegend />
      <ScrollArea className="h-[min(70vh,calc(100vh-var(--yt-header-h)-96px))]">
        <div className="flex flex-col gap-0.5 p-1.5 pt-0">
          {cues.map((cue, i) => (
            <div
              key={cue.index}
              className={cn(
                "flex cursor-pointer gap-3 rounded-lg px-2.5 py-2 text-[0.95rem] leading-relaxed hover:bg-secondary/80",
                activeIdx === i && "cue-active",
              )}
              onClick={() => {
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
                    return (
                      <span key={`${cue.index}-${ti}`}>{tok.text}</span>
                    );
                  }
                  return (
                    <WordToken
                      key={`${cue.index}-${ti}`}
                      text={tok.text}
                      lemma={tok.lemma}
                      info={lookup[tok.lemma]}
                      actions={makeActions(tok.lemma, cue.text)}
                    />
                  );
                })}
              </p>
            </div>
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
}: Props) {
  return (
    <VideoPlayer>
      <PlaybackHoldProvider>
        <div className="grid items-start gap-4 xl:grid-cols-[minmax(0,1fr)_var(--yt-secondary)] xl:gap-6">
          <div className="min-w-0">
            <div className="overflow-hidden rounded-xl bg-black">
              <VideoSkin
                className="episode-video-skin"
                style={
                  {
                    width: "100%",
                    aspectRatio: "16 / 9",
                    "--media-accent-color": "#ff0000",
                    "--media-accent-text-color": "#ffffff",
                    "--media-border-radius": "0px",
                    "--media-border-color": "transparent",
                    "--media-font-family":
                      "var(--font-roboto), Roboto, Arial, sans-serif",
                  } as CSSProperties
                }
              >
                <Video src={src} playsInline preload="metadata" />
                <SubtitleOverlay
                  cues={cues}
                  lookup={lookup}
                  makeActions={makeActions}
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
