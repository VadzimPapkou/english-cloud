"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { useTranslations } from "next-intl";
import { Breadcrumbs } from "@/components/breadcrumbs";
import { EpisodePlayer } from "@/components/episode-player";
import { EpisodePlayerSkeleton } from "@/components/page-skeletons";
import { VideoLoadingFrame } from "@/components/video-loading-frame";
import { useVideoSession } from "@/hooks/use-video-session";
import { resolveLocalMedia } from "@/lib/local-media-store";
import { cn } from "@/lib/utils";

type Props = {
  slug: string;
};

export function LocalWatch({ slug }: Props) {
  const router = useRouter();
  const tNav = useTranslations("nav");
  const {
    cues,
    lookup,
    displayTitle,
    videoUrl,
    makeActions,
    openFromSources,
  } = useVideoSession();
  const [error, setError] = useState<string | null>(null);
  const [booting, setBooting] = useState(true);
  const [mediaReady, setMediaReady] = useState(false);
  const [titleHint, setTitleHint] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    setMediaReady(false);
    setBooting(true);
    setError(null);
    (async () => {
      try {
        const media = await resolveLocalMedia(slug);
        if (!media) {
          if (!cancelled) {
            setError("Nothing to play — open a file from Upload first.");
            setBooting(false);
          }
          return;
        }
        if (!cancelled) setTitleHint(media.title);
        await openFromSources({
          videoSrc: media.videoUrl,
          subText: media.subText,
          subName: media.subName,
          episodeTitle: media.title,
          revokeObjectUrl: false,
        });
      } catch (err) {
        if (!cancelled) {
          setError(err instanceof Error ? err.message : String(err));
        }
      } finally {
        if (!cancelled) setBooting(false);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [openFromSources, slug]);

  const title = displayTitle || titleHint || slug;

  return (
    <section className="flex flex-col gap-4">
      <Breadcrumbs
        items={[
          { label: tNav("upload"), href: "/upload" },
          { label: title },
        ]}
      />

      {error ? (
        <VideoLoadingFrame
          title={title}
          error={error}
          retryLabel="Back to Upload"
          onRetry={() => router.push("/upload")}
        />
      ) : (
        <div className="relative">
          {!booting && videoUrl ? (
            <div
              className={cn(!mediaReady && "invisible")}
              aria-hidden={!mediaReady}
            >
              <EpisodePlayer
                key={videoUrl}
                src={videoUrl}
                title={title}
                cues={cues}
                lookup={lookup}
                makeActions={makeActions}
                resumeKey={`local:${slug}`}
                revealed={mediaReady}
                onMediaReady={() => setMediaReady(true)}
              />
            </div>
          ) : null}
          {!mediaReady ? (
            <div
              className={cn(
                !booting && videoUrl ? "absolute inset-0" : undefined,
              )}
            >
              <EpisodePlayerSkeleton />
            </div>
          ) : null}
        </div>
      )}
    </section>
  );
}
