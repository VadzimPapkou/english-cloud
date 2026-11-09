"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { useTranslations } from "next-intl";
import { AnimeCatalogGridSkeleton } from "@/components/page-skeletons";
import { cn } from "@/lib/utils";

export type ContinueWatchingItem = {
  sourceId: string;
  title: string;
  coverImage: string | null;
  lastEpisode: string;
  lastMode: "sub" | "dub";
  updatedAt: string;
};

type Props = {
  className?: string;
};

export function ContinueWatching({ className }: Props) {
  const router = useRouter();
  const t = useTranslations("anime");
  const [items, setItems] = useState<ContinueWatchingItem[]>([]);
  const [loaded, setLoaded] = useState(false);

  useEffect(() => {
    let cancelled = false;
    void (async () => {
      try {
        const res = await fetch("/api/anime/progress");
        const data = await res.json();
        if (!res.ok || !data.ok) return;
        if (!cancelled) {
          setItems((data.items || []) as ContinueWatchingItem[]);
        }
      } catch {
        // Non-fatal
      } finally {
        if (!cancelled) setLoaded(true);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, []);

  function openItem(item: ContinueWatchingItem) {
    const params = new URLSearchParams({
      title: item.title,
      mode: item.lastMode,
    });
    router.push(
      `/anime/${encodeURIComponent(item.sourceId)}/${encodeURIComponent(item.lastEpisode)}?${params}`,
    );
  }

  if (!loaded) {
    return (
      <div className={className}>
        <AnimeCatalogGridSkeleton count={18} />
      </div>
    );
  }

  if (items.length === 0) {
    return (
      <div className={cn("rounded-xl bg-secondary/40 px-4 py-10 text-center", className)}>
        <p className="text-sm text-muted-foreground">{t("noHistory")}</p>
      </div>
    );
  }

  return (
    <ul
      className={cn(
        "grid grid-cols-3 gap-x-2.5 gap-y-4 sm:grid-cols-4 md:grid-cols-5 lg:grid-cols-7 xl:grid-cols-8",
        className,
      )}
    >
      {items.map((item) => (
        <li key={item.sourceId}>
          <button
            type="button"
            onClick={() => openItem(item)}
            className={cn(
              "group flex w-full flex-col gap-1.5 text-left outline-none",
              "focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-background",
            )}
          >
            <div className="relative aspect-[3/4] overflow-hidden rounded-lg bg-secondary">
              {item.coverImage ? (
                // eslint-disable-next-line @next/next/no-img-element
                <img
                  src={item.coverImage}
                  alt=""
                  loading="lazy"
                  className="size-full object-cover transition-transform duration-300 ease-out group-hover:scale-105"
                />
              ) : null}
              <span className="absolute bottom-1.5 left-1.5 rounded bg-black/70 px-1 py-0.5 text-[10px] font-medium text-white tabular-nums backdrop-blur-sm">
                {t("episode", { n: item.lastEpisode })} · {item.lastMode}
              </span>
            </div>
            <p className="line-clamp-2 px-0.5 text-[12px] font-medium leading-snug transition-colors group-hover:text-[#065fd4] dark:group-hover:text-[#3ea6ff]">
              {item.title}
            </p>
          </button>
        </li>
      ))}
    </ul>
  );
}
