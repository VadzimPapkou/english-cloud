"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { useTranslations } from "next-intl";
import { toast } from "sonner";
import { EpisodePlayer } from "@/components/episode-player";
import { EpisodePlayerSkeleton } from "@/components/page-skeletons";
import { useSeasonWatch } from "@/components/season-watch-context";
import { VideoLoadingFrame } from "@/components/video-loading-frame";
import { useVideoSession } from "@/hooks/use-video-session";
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
};

export function EpisodeWatch({ seasonId, episode, title, mode }: Props) {
  const router = useRouter();
  const t = useTranslations("player");
  const season = useSeasonWatch();
  const {
    cues,
    lookup,
    displayTitle,
    videoUrl,
    makeActions,
    openFromSources,
    clearSession,
  } = useVideoSession();

  const nextEpisodeNumber = useMemo(() => {
    const list = season?.episodes;
    if (!list?.length) return null;
    const idx = list.findIndex((ep) => ep.number === episode);
    if (idx < 0 || idx >= list.length - 1) return null;
    return list[idx + 1]?.number ?? null;
  }, [season?.episodes, episode]);

  const goNextEpisode = useCallback(() => {
    if (!nextEpisodeNumber) return;
    router.push(
      `/anime/${encodeURIComponent(seasonId)}/${encodeURIComponent(nextEpisodeNumber)}`,
      { scroll: false },
    );
  }, [nextEpisodeNumber, router, seasonId]);

  const [phase, setPhase] = useState<
    "loading" | "subs" | "ready" | "error"
  >("loading");
  const [error, setError] = useState<string | null>(null);
  /** Why the transcript is empty — video still plays. */
  const [subtitleNotice, setSubtitleNotice] = useState<string | null>(null);
  /** True once HLS/video has buffered enough — skeleton stays until then. */
  const [mediaReady, setMediaReady] = useState(false);
  const runIdRef = useRef(0);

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
          subtitleNotice = t("noSubtitles");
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
        toast.message(t("playingWithoutSubs"), {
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
    [mode, openFromSources, t],
  );

  const start = useCallback(async () => {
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
        throw new Error(
          item.error || `Unexpected status: ${item.status || "unknown"}`,
        );
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
      setPhase("error");
    }
  }, [clearSession, episode, loadReady, mode, seasonId, title]);

  useEffect(() => {
    const runId = ++runIdRef.current;
    void (async () => {
      await start();
      if (runId !== runIdRef.current) return;
    })();
    return () => {
      runIdRef.current += 1;
    };
  }, [start]);

  // Persist continue-watching position (fire-and-forget).
  useEffect(() => {
    void fetch("/api/anime/progress", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        sourceId: seasonId,
        title,
        episode,
        mode,
      }),
    }).catch(() => {});
  }, [seasonId, title, episode, mode]);

  if (phase === "error") {
    return (
      <VideoLoadingFrame
        title={episodeTitle}
        status="error"
        error={error}
        onRetry={() => void start()}
      />
    );
  }

  return (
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
            subtitleOffsetKey={title}
            cues={cues}
            lookup={lookup}
            makeActions={makeActions}
            resumeKey={`anime:${seasonId}:e${episode}:${mode}`}
            emptyTranscriptMessage={
              subtitleNotice ? t("noSubtitles") : undefined
            }
            revealed={mediaReady}
            onMediaReady={() => setMediaReady(true)}
            onNextEpisode={nextEpisodeNumber ? goNextEpisode : undefined}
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
  );
}
