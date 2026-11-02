"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Loader2 } from "lucide-react";
import { toast } from "sonner";
import { Breadcrumbs } from "@/components/breadcrumbs";
import { cn } from "@/lib/utils";

type EpisodeRow = {
  id: string;
  number: string;
  cache: {
    sub: { id: number; status: string } | null;
    dub: { id: number; status: string } | null;
  };
};

type Props = {
  seasonId: string;
  title: string;
};

export function SeasonEpisodes({ seasonId, title }: Props) {
  const router = useRouter();
  const [episodes, setEpisodes] = useState<EpisodeRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [mode, setMode] = useState<"sub" | "dub">("dub");

  useEffect(() => {
    let cancelled = false;
    (async () => {
      setLoading(true);
      try {
        const res = await fetch(
          `/api/anime/episodes?sourceId=${encodeURIComponent(seasonId)}`,
        );
        const data = await res.json();
        if (!res.ok || !data.ok) throw new Error(data.error || "Episodes failed");
        if (!cancelled) setEpisodes(data.episodes || []);
      } catch (err) {
        if (!cancelled) {
          toast.error(err instanceof Error ? err.message : String(err));
        }
      } finally {
        if (!cancelled) setLoading(false);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [seasonId]);

  function openEpisode(epNumber: string) {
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
          { label: title },
        ]}
      />

      <div className="flex flex-wrap items-end justify-between gap-3">
        <div className="min-w-0">
          <h1 className="truncate text-xl font-medium tracking-tight">
            {title}
          </h1>
          <p className="mt-0.5 text-sm text-muted-foreground">
            {loading ? "Loading episodes…" : `${episodes.length} episodes`}
          </p>
        </div>
        <div className="flex rounded-full bg-secondary p-0.5 text-xs">
          {(["dub", "sub"] as const).map((m) => (
            <button
              key={m}
              type="button"
              onClick={() => setMode(m)}
              className={cn(
                "rounded-full px-3 py-1 capitalize transition-colors",
                mode === m
                  ? "bg-background font-medium text-foreground shadow-sm"
                  : "text-muted-foreground hover:text-foreground",
              )}
            >
              {m}
            </button>
          ))}
        </div>
      </div>

      {loading ? (
        <div className="flex items-center gap-2 text-sm text-muted-foreground">
          <Loader2 className="size-4 animate-spin" />
          Loading…
        </div>
      ) : episodes.length === 0 ? (
        <p className="text-sm text-muted-foreground">
          No episodes found.{" "}
          <Link
            href="/videos/anime"
            className="underline-offset-2 hover:underline"
          >
            Back to search
          </Link>
        </p>
      ) : (
        <div className="flex flex-wrap gap-1.5">
          {episodes.map((ep) => {
            const cached = mode === "dub" ? ep.cache.dub : ep.cache.sub;
            const ready = cached?.status === "ready";
            const busy =
              cached?.status === "downloading" || cached?.status === "queued";
            return (
              <button
                key={ep.number}
                type="button"
                onClick={() => openEpisode(ep.number)}
                title={
                  ready
                    ? `Cached · ep ${ep.number}`
                    : busy
                      ? `Caching · ep ${ep.number}`
                      : `Episode ${ep.number}`
                }
                className={cn(
                  "relative min-w-10 rounded-lg bg-secondary/80 px-2.5 py-1.5 text-sm tabular-nums transition-colors hover:bg-secondary",
                  ready && "ring-1 ring-emerald-500/35",
                )}
              >
                {ep.number}
                {ready ? (
                  <span
                    className="absolute top-1 right-1 size-1.5 rounded-full bg-emerald-500/80"
                    aria-hidden
                  />
                ) : busy ? (
                  <span
                    className="absolute top-1 right-1 size-1.5 animate-pulse rounded-full bg-sky-500/80"
                    aria-hidden
                  />
                ) : null}
              </button>
            );
          })}
        </div>
      )}
    </section>
  );
}
