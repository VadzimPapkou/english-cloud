"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";

export type ContinueWatchingItem = {
  sourceId: string;
  title: string;
  coverImage: string | null;
  lastEpisode: string;
  lastMode: "sub" | "dub";
  updatedAt: string;
};

/** One desktop row of the catalog grid (xl: 6). */
const COLLAPSED_COUNT = 6;

type Props = {
  className?: string;
};

export function ContinueWatching({ className }: Props) {
  const router = useRouter();
  const [items, setItems] = useState<ContinueWatchingItem[]>([]);
  const [expanded, setExpanded] = useState(false);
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
        // Non-fatal — catalog still works.
      } finally {
        if (!cancelled) setLoaded(true);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, []);

  if (!loaded || items.length === 0) return null;

  const visible = expanded ? items : items.slice(0, COLLAPSED_COUNT);
  const canToggle = items.length > COLLAPSED_COUNT;

  function openItem(item: ContinueWatchingItem) {
    const params = new URLSearchParams({
      title: item.title,
      mode: item.lastMode,
    });
    router.push(
      `/anime/${encodeURIComponent(item.sourceId)}/${encodeURIComponent(item.lastEpisode)}?${params}`,
    );
  }

  return (
    <div className={cn("flex flex-col gap-3", className)}>
      <div className="flex items-end justify-between gap-3">
        <div>
          <h2 className="text-sm font-medium tracking-tight">
            Continue watching
          </h2>
          <p className="mt-0.5 text-xs text-muted-foreground">
            Pick up where you left off
          </p>
        </div>
        {canToggle ? (
          <Button
            type="button"
            variant="ghost"
            size="sm"
            className="h-8 shrink-0 rounded-full"
            onClick={() => setExpanded((v) => !v)}
          >
            {expanded ? "Show less" : "Show all"}
          </Button>
        ) : null}
      </div>

      <ul className="grid grid-cols-2 gap-x-3 gap-y-5 sm:grid-cols-3 md:grid-cols-4 xl:grid-cols-6">
        {visible.map((item) => (
          <li key={item.sourceId}>
            <button
              type="button"
              onClick={() => openItem(item)}
              className={cn(
                "group flex w-full flex-col gap-2 text-left outline-none",
                "focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-background",
              )}
            >
              <div className="relative aspect-[3/4] overflow-hidden rounded-xl bg-secondary">
                {item.coverImage ? (
                  // eslint-disable-next-line @next/next/no-img-element
                  <img
                    src={item.coverImage}
                    alt=""
                    loading="lazy"
                    className="size-full object-cover transition-transform duration-300 ease-out group-hover:scale-105"
                  />
                ) : null}
                <span className="absolute bottom-2 left-2 rounded-md bg-black/70 px-1.5 py-0.5 text-[11px] font-medium text-white tabular-nums backdrop-blur-sm">
                  E{item.lastEpisode} · {item.lastMode}
                </span>
              </div>
              <div className="min-w-0 px-0.5">
                <p className="line-clamp-2 text-sm font-medium leading-snug transition-colors group-hover:text-[#065fd4] dark:group-hover:text-[#3ea6ff]">
                  {item.title}
                </p>
              </div>
            </button>
          </li>
        ))}
      </ul>
    </div>
  );
}
