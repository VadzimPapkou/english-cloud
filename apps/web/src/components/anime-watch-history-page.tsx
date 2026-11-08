"use client";

import { Breadcrumbs } from "@/components/breadcrumbs";
import { ContinueWatching } from "@/components/continue-watching";

export function AnimeWatchHistoryPage() {
  return (
    <section className="flex flex-col gap-5">
      <Breadcrumbs
        items={[
          { label: "Anime", href: "/anime" },
          { label: "Watch history" },
        ]}
      />
      <div>
        <h1 className="text-xl font-medium tracking-tight">Watch history</h1>
        <p className="mt-0.5 text-sm text-muted-foreground">
          Pick up where you left off
        </p>
      </div>
      <ContinueWatching />
    </section>
  );
}
