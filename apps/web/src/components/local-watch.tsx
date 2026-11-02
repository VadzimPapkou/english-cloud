"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { Breadcrumbs } from "@/components/breadcrumbs";
import { EpisodePlayer } from "@/components/episode-player";
import { VideoLoadingFrame } from "@/components/video-loading-frame";
import { useVideoSession } from "@/hooks/use-video-session";
import { getLocalMedia } from "@/lib/local-media-store";

type Props = {
  slug: string;
};

export function LocalWatch({ slug }: Props) {
  const router = useRouter();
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

  useEffect(() => {
    let cancelled = false;
    (async () => {
      const media = getLocalMedia();
      if (!media) {
        setError("Nothing to play — open a file from Upload first.");
        setBooting(false);
        return;
      }
      try {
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

  const title = displayTitle || getLocalMedia()?.title || slug;

  return (
    <section className="flex flex-col gap-4">
      <Breadcrumbs
        items={[
          { label: "Videos", href: "/videos" },
          { label: "Upload", href: "/videos/upload" },
          { label: title },
        ]}
      />

      {booting ? (
        <VideoLoadingFrame title={title} status="subs" />
      ) : error ? (
        <VideoLoadingFrame
          title={title}
          error={error}
          retryLabel="Back to Upload"
          onRetry={() => router.push("/videos/upload")}
        />
      ) : videoUrl ? (
        <EpisodePlayer
          key={videoUrl}
          src={videoUrl}
          title={title}
          cues={cues}
          lookup={lookup}
          makeActions={makeActions}
        />
      ) : null}
    </section>
  );
}
