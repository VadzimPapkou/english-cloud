"use client";

import { useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Breadcrumbs } from "@/components/breadcrumbs";
import type { EpisodeWithCache } from "@/lib/anime/episodes";
import { cn } from "@/lib/utils";

type Props = {
  seasonId: string;
  title: string;
  episodes: EpisodeWithCache[];
};

export function SeasonEpisodes({ seasonId, title, episodes }: Props) {
  const router = useRouter();
  const [mode, setMode] = useState<"sub" | "dub">("dub");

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
            {episodes.length} episodes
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

      {episodes.length === 0 ? (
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
