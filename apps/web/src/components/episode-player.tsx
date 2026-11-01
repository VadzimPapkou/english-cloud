"use client";

import type { CSSProperties } from "react";
import "@videojs/react/video/skin.css";
import { Video, VideoPlayer, VideoSkin, usePlayer } from "@videojs/react/video";
import { PlaybackHoldProvider } from "@/components/playback-hold";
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
      break;
    }
    if (currentTime < c.startSec) break;
    activeIdx = i;
  }

  return (
    <div className="overflow-hidden rounded-xl border bg-card">
      <div className="sticky top-0 z-10 border-b bg-card px-4 py-2 text-sm font-medium">
        All cues · right-click a word
      </div>
      <ScrollArea className="h-[min(70vh,720px)]">
        <div className="flex flex-col gap-1 p-2 sm:p-3">
          {cues.map((cue, i) => (
            <div
              key={cue.index}
              className={cn(
                "flex cursor-pointer gap-3 rounded-lg px-3 py-2 text-[0.98rem] leading-relaxed",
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
                {tokenizeLine(cue.text).map((tok, ti) =>
                  tok.isWord && tok.lemma ? (
                    <WordToken
                      key={`${cue.index}-${ti}`}
                      text={tok.text}
                      lemma={tok.lemma}
                      info={lookup[tok.lemma]}
                      actions={makeActions(tok.lemma, cue.text)}
                    />
                  ) : (
                    <span key={`${cue.index}-${ti}`}>{tok.text}</span>
                  ),
                )}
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

export function EpisodePlayer({
  src,
  title,
  cues,
  lookup,
  makeActions,
}: Props) {
  return (
    <VideoPlayer>
      <PlaybackHoldProvider>
        <div className="grid gap-3 lg:grid-cols-[minmax(0,1.1fr)_minmax(0,1fr)]">
          <div className="overflow-hidden rounded-xl border bg-black shadow-sm">
            <VideoSkin
              className="episode-video-skin"
              style={
                {
                  width: "100%",
                  aspectRatio: "16 / 9",
                  "--media-accent-color": "#0f766e",
                  "--media-accent-text-color": "#f8fffd",
                  "--media-border-radius": "0px",
                  "--media-border-color": "transparent",
                  "--media-font-family":
                    "var(--font-source-sans), 'Source Sans 3', system-ui, sans-serif",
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
            {title ? (
              <div className="border-t border-white/10 bg-black/80 px-3 py-2 text-xs text-white/70">
                {title} · hover overlay word to pause · right-click for menu
              </div>
            ) : null}
          </div>
          <CueSidebar cues={cues} lookup={lookup} makeActions={makeActions} />
        </div>
      </PlaybackHoldProvider>
    </VideoPlayer>
  );
}
