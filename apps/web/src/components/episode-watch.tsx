"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { Breadcrumbs } from "@/components/breadcrumbs";
import { EpisodePlayer } from "@/components/episode-player";
import { EpisodePlayerSkeleton } from "@/components/page-skeletons";
import { VideoLoadingFrame } from "@/components/video-loading-frame";
import { useVideoSession } from "@/hooks/use-video-session";
import type { EpisodeWithCache } from "@/lib/anime/episodes";
import { cn } from "@/lib/utils";

type CacheItem = {
  id: number;
  sourceId: string;
  title: string;
  episode: string;
  mode: "sub" | "dub";
  status: string;
  bytes: number | null;
  error: string | null;
  videoUrl: string | null;
};

type SubItem = {
  id: number;
  label: string;
  lang: string;
  providerId: string;
  providerRef?: string | null;
};

type Props = {
  seasonId: string;
  episode: string;
  title: string;
  mode: "sub" | "dub";
  episodes: EpisodeWithCache[];
};

export function EpisodeWatch({
  seasonId,
  episode,
  title,
  mode,
  episodes,
}: Props) {
  const router = useRouter();
  const {
    cues,
    lookup,
    displayTitle,
    videoUrl,
    makeActions,
    openFromSources,
    clearSession,
  } = useVideoSession();

  const [phase, setPhase] = useState<
    "loading" | "subs" | "ready" | "error"
  >("loading");
  const [error, setError] = useState<string | null>(null);
  /** Why the transcript is empty — video still plays. */
  const [subtitleNotice, setSubtitleNotice] = useState<string | null>(null);
  /** True once HLS/video has buffered enough — skeleton stays until then. */
  const [mediaReady, setMediaReady] = useState(false);
  const pollRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const runIdRef = useRef(0);

  const clearPoll = useCallback(() => {
    if (pollRef.current) {
      clearInterval(pollRef.current);
      pollRef.current = null;
    }
  }, []);

  useEffect(() => () => clearPoll(), [clearPoll]);

  const episodeTitle = `${title} · E${episode} (${mode})`;

  const loadReady = useCallback(
    async (item: CacheItem) => {
      if (!item.videoUrl) throw new Error("Video URL missing");
      setPhase("subs");
      const episodeTitle = `${item.title} · E${item.episode} (${item.mode})`;

      let subText: string | null = null;
      let subName = "subs.vtt";
      let subtitleNotice: string | null = null;

      try {
        const subsRes = await fetch(
          `/api/anime/cache/${item.id}/subs?ensure=1`,
        );
        const subsData = await subsRes.json();
        if (!subsRes.ok || !subsData.ok) {
          throw new Error(subsData.error || "Failed to load subtitles");
        }
        if (typeof subsData.fetchError === "string" && subsData.fetchError) {
          subtitleNotice = subsData.fetchError;
        }
        const items = (subsData.items || []) as SubItem[];
        const want = mode === "dub" ? /english \(dub\)/i : /english \(sub\)/i;
        const preferred = items.find((s) => want.test(s.label)) || items[0];
        if (preferred) {
          const subRes = await fetch(
            `/api/anime/subs/${preferred.id}?format=json`,
          );
          const subData = await subRes.json();
          if (!subRes.ok || !subData.ok) {
            throw new Error(subData.error || "Failed to load subtitle content");
          }
          subText = subData.item.content as string;
          subName = `${subData.item.label || "subs"}.vtt`;
          subtitleNotice = null;
        } else if (!subtitleNotice) {
          subtitleNotice = "No English subtitles available for this episode";
        }
      } catch (err) {
        subtitleNotice =
          err instanceof Error ? err.message : String(err);
      }

      if (subtitleNotice) {
        const short =
          subtitleNotice.length > 220
            ? `${subtitleNotice.slice(0, 217)}…`
            : subtitleNotice;
        toast.message("Playing without subtitles", {
          description: short,
        });
      }

      setSubtitleNotice(subtitleNotice);
      await openFromSources({
        videoSrc: item.videoUrl,
        subText,
        subName,
        episodeTitle,
        revokeObjectUrl: false,
        allowEmptySubtitles: true,
      });
      setPhase("ready");
    },
    [mode, openFromSources],
  );

  const pollUntilReady = useCallback(
    (id: number) => {
      clearPoll();
      pollRef.current = setInterval(async () => {
        try {
          const res = await fetch(`/api/anime/cache/${id}`);
          const data = await res.json();
          if (!res.ok || !data.ok) return;
          const item = data.item as CacheItem;
          if (item.status === "ready") {
            clearPoll();
            setPhase("subs");
            try {
              await loadReady(item);
            } catch (err) {
              setError(err instanceof Error ? err.message : String(err));
              setPhase("error");
            }
          } else if (item.status === "error") {
            clearPoll();
            setError(item.error || "Download failed");
            setPhase("error");
          }
        } catch {
          /* ignore poll errors */
        }
      }, 750);
    },
    [clearPoll, loadReady],
  );

  const start = useCallback(async () => {
    clearPoll();
    clearSession();
    setError(null);
    setSubtitleNotice(null);
    setMediaReady(false);
    setPhase("loading");
    try {
      const res = await fetch("/api/anime/download", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          sourceId: seasonId,
          title,
          episode,
          mode,
        }),
      });
      const data = await res.json();
      if (!res.ok || !data.ok) throw new Error(data.error || "Download failed");
      const item = data.item as CacheItem;
      if (item.status === "ready") {
        setPhase("subs");
        await loadReady(item);
      } else if (item.status === "error") {
        setError(item.error || "Download failed");
        setPhase("error");
      } else {
        setPhase("loading");
        pollUntilReady(item.id);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
      setPhase("error");
    }
  }, [
    clearPoll,
    clearSession,
    episode,
    loadReady,
    mode,
    pollUntilReady,
    seasonId,
    title,
  ]);

  useEffect(() => {
    const runId = ++runIdRef.current;
    void (async () => {
      await start();
      if (runId !== runIdRef.current) return;
    })();
    return () => {
      runIdRef.current += 1;
      clearPoll();
    };
  }, [clearPoll, start]);

  function goEpisode(epNumber: string) {
    const params = new URLSearchParams({ mode, title });
    router.push(
      `/videos/anime/${encodeURIComponent(seasonId)}/${encodeURIComponent(epNumber)}?${params}`,
    );
  }

  return (
    <section className="flex flex-col gap-4">
      <Breadcrumbs
        items={[
          { label: "Videos", href: "/videos" },
          { label: "Anime", href: "/videos/anime" },
          { label: `${title} · E${episode}` },
        ]}
      />

      {phase === "error" ? (
        <VideoLoadingFrame
          title={episodeTitle}
          status="error"
          error={error}
          onRetry={() => void start()}
        />
      ) : (
        <div className="relative">
          {phase === "ready" && videoUrl ? (
            <div
              className={cn(!mediaReady && "invisible")}
              aria-hidden={!mediaReady}
            >
              <EpisodePlayer
                key={videoUrl}
                src={videoUrl}
                title={displayTitle ?? episodeTitle}
                cues={cues}
                lookup={lookup}
                makeActions={makeActions}
                emptyTranscriptMessage={
                  subtitleNotice
                    ? "No English subtitles for this episode. You can still watch the video."
                    : undefined
                }
                revealed={mediaReady}
                onMediaReady={() => setMediaReady(true)}
              />
            </div>
          ) : null}
          {!mediaReady ? (
            <div
              className={cn(
                phase === "ready" && videoUrl ? "absolute inset-0" : undefined,
              )}
            >
              <EpisodePlayerSkeleton />
            </div>
          ) : null}
        </div>
      )}

      {episodes.length > 0 ? (
        <div className="grid items-start gap-4 xl:grid-cols-[minmax(0,1fr)_var(--yt-secondary)] xl:gap-6">
          <div className="flex min-w-0 flex-col gap-2">
            <div className="flex items-center justify-between gap-2">
              <span className="text-xs text-muted-foreground">Episodes</span>
            </div>
            <div className="episode-picker">
              <div className="episode-picker__grid">
                {episodes.map((ep) => {
                  const cached = mode === "dub" ? ep.cache.dub : ep.cache.sub;
                  const ready = cached?.status === "ready";
                  const active = ep.number === episode;
                  return (
                    <button
                      key={ep.number}
                      type="button"
                      onClick={() => goEpisode(ep.number)}
                      disabled={active}
                      className={cn(
                        "episode-picker__item flex items-center justify-center rounded-lg text-sm tabular-nums transition-colors",
                        active
                          ? "bg-yt-red text-white"
                          : "bg-secondary/80 hover:bg-secondary",
                        !active &&
                          ready &&
                          "ring-1 ring-inset ring-emerald-500/50",
                      )}
                    >
                      {ep.number}
                      {!active && ready ? (
                        <span
                          className="absolute top-1 right-1 size-1.5 rounded-full bg-emerald-500/80"
                          aria-hidden
                        />
                      ) : null}
                    </button>
                  );
                })}
              </div>
            </div>
          </div>
        </div>
      ) : null}
    </section>
  );
}
