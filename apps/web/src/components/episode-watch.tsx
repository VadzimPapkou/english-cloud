"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { Breadcrumbs } from "@/components/breadcrumbs";
import { EpisodePlayer } from "@/components/episode-player";
import { VideoLoadingFrame } from "@/components/video-loading-frame";
import { useVideoSession } from "@/hooks/use-video-session";
import { progressDetail } from "@/lib/anime/progress";
import { cn } from "@/lib/utils";

type DownloadProgress = {
  pct: number | null;
  downloadedBytes: number | null;
  totalBytes: number | null;
  speedBps: number | null;
  etaSec: number | null;
  phase: string;
};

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
  progress?: DownloadProgress | null;
};

type EpisodeRow = {
  number: string;
  cache: {
    sub: { id: number; status: string } | null;
    dub: { id: number; status: string } | null;
  };
};

type SubItem = {
  id: number;
  label: string;
  lang: string;
  sourceKind: string;
};

type Props = {
  seasonId: string;
  episode: string;
  title: string;
  mode: "sub" | "dub";
};

export function EpisodeWatch({ seasonId, episode, title, mode }: Props) {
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
    "queued" | "downloading" | "subs" | "ready" | "error"
  >("queued");
  const [error, setError] = useState<string | null>(null);
  const [progress, setProgress] = useState<DownloadProgress | null>(null);
  const [episodes, setEpisodes] = useState<EpisodeRow[]>([]);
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
  const seasonHref = `/videos/anime/${encodeURIComponent(seasonId)}?${new URLSearchParams({ title })}`;

  const loadReady = useCallback(
    async (item: CacheItem) => {
      if (!item.videoUrl) throw new Error("Video URL missing");
      setPhase("subs");
      const subsRes = await fetch(`/api/anime/cache/${item.id}/subs?ensure=1`);
      const subsData = await subsRes.json();
      if (!subsRes.ok || !subsData.ok) {
        throw new Error(subsData.error || "Failed to load subtitles");
      }
      if (subsData.fetchError) {
        toast.error(`Subtitles: ${subsData.fetchError}`);
      }
      const items = (subsData.items || []) as SubItem[];
      const want = mode === "dub" ? /english \(dub\)/i : /english \(sub\)/i;
      const preferred = items.find((s) => want.test(s.label)) || items[0];
      if (!preferred) {
        throw new Error("No subtitles available yet — try again in a moment");
      }
      const subRes = await fetch(`/api/anime/subs/${preferred.id}?format=json`);
      const subData = await subRes.json();
      if (!subRes.ok || !subData.ok) {
        throw new Error(subData.error || "Failed to load subtitle content");
      }
      await openFromSources({
        videoSrc: item.videoUrl,
        subText: subData.item.content as string,
        subName: `${subData.item.label || "subs"}.vtt`,
        episodeTitle: `${item.title} · E${item.episode} (${item.mode})`,
        revokeObjectUrl: false,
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
          if (item.progress) setProgress(item.progress);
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
          } else {
            setPhase(
              item.status === "queued" ? "queued" : "downloading",
            );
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
    setProgress(null);
    setPhase("queued");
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
      if (item.progress) setProgress(item.progress);
      if (item.status === "ready") {
        setPhase("subs");
        await loadReady(item);
      } else if (item.status === "error") {
        setError(item.error || "Download failed");
        setPhase("error");
      } else {
        setPhase(item.status === "queued" ? "queued" : "downloading");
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

  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const res = await fetch(
          `/api/anime/episodes?sourceId=${encodeURIComponent(seasonId)}`,
        );
        const data = await res.json();
        if (!cancelled && res.ok && data.ok) {
          setEpisodes(data.episodes || []);
        }
      } catch {
        /* ignore */
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [seasonId]);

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
          { label: title, href: seasonHref },
          { label: `E${episode}` },
        ]}
      />

      {phase === "ready" && videoUrl ? (
        <EpisodePlayer
          key={videoUrl}
          src={videoUrl}
          title={displayTitle ?? episodeTitle}
          cues={cues}
          lookup={lookup}
          makeActions={makeActions}
        />
      ) : (
        <VideoLoadingFrame
          title={episodeTitle}
          status={phase === "error" ? "error" : phase}
          progress={
            phase === "subs"
              ? 1
              : progress?.pct != null
                ? progress.pct / 100
                : null
          }
          detail={
            phase === "subs"
              ? "Fetching subtitles…"
              : progressDetail(progress)
          }
          error={error}
          onRetry={phase === "error" ? () => void start() : undefined}
        />
      )}

      {episodes.length > 0 ? (
        <div className="flex flex-col gap-2">
          <div className="flex items-center justify-between gap-2">
            <span className="text-xs text-muted-foreground">Episodes</span>
            <Link
              href={seasonHref}
              className="text-xs text-muted-foreground underline-offset-2 hover:text-foreground hover:underline"
            >
              All episodes
            </Link>
          </div>
          <div className="flex gap-1.5 overflow-x-auto pb-1">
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
                    "relative shrink-0 min-w-10 rounded-lg px-2.5 py-1.5 text-sm tabular-nums transition-colors",
                    active
                      ? "bg-[#065fd4] text-white"
                      : "bg-secondary/80 hover:bg-secondary",
                    !active && ready && "ring-1 ring-emerald-500/35",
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
      ) : null}
    </section>
  );
}
