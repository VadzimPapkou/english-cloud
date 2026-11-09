"use client";

import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { useTranslations } from "next-intl";
import { Breadcrumbs } from "@/components/breadcrumbs";
import type { EpisodeWithCache } from "@/lib/anime/episodes";
import { fallbackAnimeTitle } from "@/lib/anime/title";
import { cn } from "@/lib/utils";

type Props = {
  seasonId: string;
  episodes: EpisodeWithCache[];
  children: React.ReactNode;
};

export function SeasonWatchChrome({ seasonId, episodes, children }: Props) {
  const router = useRouter();
  const pathname = usePathname();
  const searchParams = useSearchParams();
  const t = useTranslations("anime");
  const tNav = useTranslations("nav");

  const title =
    searchParams.get("title")?.trim() || fallbackAnimeTitle(seasonId);
  const mode = searchParams.get("mode") === "sub" ? "sub" : "dub";

  const segments = pathname.split("/").filter(Boolean);
  // /anime/:seasonId/:episode
  const episode =
    segments.length >= 3 ? decodeURIComponent(segments[2]!) : null;

  function goEpisode(epNumber: string) {
    if (!episode || epNumber === episode) return;
    const params = new URLSearchParams({ mode, title });
    router.push(
      `/anime/${encodeURIComponent(seasonId)}/${encodeURIComponent(epNumber)}?${params}`,
      { scroll: false },
    );
  }

  return (
    <section className="flex flex-col gap-4">
      <Breadcrumbs
        items={[
          { label: tNav("anime"), href: "/anime" },
          {
            label: episode
              ? `${title} · ${t("episode", { n: episode })}`
              : title,
          },
        ]}
      />

      {episodes.length > 0 && episode ? (
        <div className="flex min-w-0 flex-col gap-2">
          <div className="flex items-center justify-between gap-2">
            <span className="text-xs text-muted-foreground">
              {t("episodes")}
            </span>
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
                    aria-current={active ? "true" : undefined}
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
      ) : null}

      {children}
    </section>
  );
}
