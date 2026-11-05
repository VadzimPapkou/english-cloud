import { Skeleton } from "@/components/ui/skeleton";
import { cn } from "@/lib/utils";

function CrumbSkeleton({ className }: { className?: string }) {
  return (
    <div className={cn("mb-3 flex items-center gap-1", className)}>
      <Skeleton className="h-3.5 w-14" />
      <Skeleton className="size-3.5 rounded-sm opacity-40" />
      <Skeleton className="h-3.5 w-16" />
    </div>
  );
}

export function VideosHubSkeleton() {
  return (
    <section className="flex flex-col gap-5" aria-busy aria-label="Loading">
      <Skeleton className="mb-3 h-3.5 w-14" />
      <div className="flex flex-wrap gap-3">
        {[0, 1].map((i) => (
          <div
            key={i}
            className="flex w-full max-w-[17.5rem] items-start gap-3 rounded-xl border border-border/80 bg-card px-3.5 py-3"
          >
            <Skeleton className="size-9 shrink-0 rounded-lg" />
            <div className="min-w-0 flex-1 space-y-2 pt-1">
              <Skeleton className="h-3.5 w-16" />
              <Skeleton className="h-3 w-full max-w-[11rem]" />
            </div>
          </div>
        ))}
      </div>
    </section>
  );
}

export function AnimeSearchSkeleton() {
  return (
    <section className="flex flex-col gap-4" aria-busy aria-label="Loading">
      <CrumbSkeleton />
      <div className="space-y-2">
        <Skeleton className="h-6 w-20" />
        <Skeleton className="h-3.5 w-56" />
      </div>
      <div className="flex max-w-xl flex-col gap-2 sm:flex-row sm:items-center">
        <Skeleton className="h-10 flex-1 rounded-full" />
        <Skeleton className="h-10 w-24 rounded-full" />
      </div>
    </section>
  );
}

export function SeasonEpisodesSkeleton() {
  return (
    <section className="flex flex-col gap-4" aria-busy aria-label="Loading">
      <CrumbSkeleton />
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div className="min-w-0 space-y-2">
          <Skeleton className="h-6 w-48 max-w-full" />
          <Skeleton className="h-3.5 w-24" />
        </div>
        <Skeleton className="h-7 w-[5.5rem] rounded-full" />
      </div>
      <div className="flex flex-wrap gap-1.5">
        {Array.from({ length: 24 }, (_, i) => (
          <Skeleton key={i} className="h-8 min-w-10 rounded-lg" />
        ))}
      </div>
    </section>
  );
}

/** Matches EpisodePlayer grid (video + transcript) while cues / media buffer. */
export function EpisodePlayerSkeleton({ className }: { className?: string }) {
  return (
    <div
      className={cn(
        "grid items-start gap-4 xl:grid-cols-[minmax(0,1fr)_var(--yt-secondary)] xl:gap-6",
        className,
      )}
      aria-busy
      aria-label="Loading episode"
    >
      <div className="min-w-0">
        <Skeleton className="aspect-video w-full rounded-xl bg-muted/80" />
        <div className="mt-3 space-y-2 px-0.5">
          <Skeleton className="h-6 w-2/3 max-w-md" />
        </div>
      </div>
      <div className="min-w-0">
        <div className="flex aspect-video flex-col overflow-hidden rounded-xl bg-card lg:sticky lg:top-[calc(var(--yt-header-h)+12px)]">
          <div className="shrink-0 border-b px-3 py-2.5">
            <Skeleton className="h-4 w-40" />
          </div>
          <div className="flex flex-wrap items-center gap-x-3 gap-y-1 px-3 pb-2 pt-2">
            <Skeleton className="h-3 w-14" />
            <Skeleton className="h-3 w-16" />
            <Skeleton className="h-3 w-12" />
            <Skeleton className="ml-auto h-3 w-24" />
          </div>
          <div className="flex min-h-0 flex-1 flex-col gap-2 overflow-hidden p-3 pt-0">
            {Array.from({ length: 10 }, (_, i) => (
              <div key={i} className="flex gap-2">
                <Skeleton className="mt-0.5 h-3 w-10 shrink-0" />
                <Skeleton
                  className="h-3 flex-1"
                  style={{ maxWidth: `${68 + ((i * 17) % 28)}%` }}
                />
              </div>
            ))}
          </div>
        </div>
      </div>
    </div>
  );
}

export function WatchPageSkeleton() {
  return (
    <section className="flex flex-col gap-4" aria-busy aria-label="Loading">
      <CrumbSkeleton />
      <EpisodePlayerSkeleton />
      <div className="grid items-start gap-4 xl:grid-cols-[minmax(0,1fr)_var(--yt-secondary)] xl:gap-6">
        <div className="flex min-w-0 flex-col gap-2">
          <div className="flex items-center justify-between gap-2">
            <Skeleton className="h-3 w-16" />
            <Skeleton className="h-3 w-20" />
          </div>
          <div className="episode-picker">
            <div className="episode-picker__grid overflow-hidden">
              {Array.from({ length: 12 }, (_, i) => (
                <Skeleton key={i} className="episode-picker__item rounded-lg" />
              ))}
            </div>
          </div>
        </div>
      </div>
    </section>
  );
}

export function UploadPageSkeleton() {
  return (
    <section className="flex flex-col gap-4" aria-busy aria-label="Loading">
      <CrumbSkeleton />
      <div className="space-y-2">
        <Skeleton className="h-6 w-24" />
        <Skeleton className="h-3.5 w-64 max-w-full" />
      </div>
      <div className="max-w-xl space-y-4 rounded-xl bg-secondary/60 p-5 sm:p-6">
        <div className="space-y-1.5">
          <Skeleton className="h-3.5 w-12" />
          <Skeleton className="h-9 w-full rounded-lg" />
        </div>
        <div className="space-y-1.5">
          <Skeleton className="h-3.5 w-16" />
          <Skeleton className="h-9 w-full rounded-lg" />
        </div>
        <div className="space-y-1.5">
          <Skeleton className="h-3.5 w-20" />
          <Skeleton className="h-9 w-full rounded-lg" />
        </div>
        <Skeleton className="h-9 w-28 rounded-full" />
      </div>
    </section>
  );
}

export function AnkiPageSkeleton() {
  return (
    <section className="flex flex-col gap-1" aria-busy aria-label="Loading">
      <Skeleton className="mb-3 h-3.5 w-20" />
      <div className="max-w-3xl rounded-xl bg-secondary/50 p-5 sm:p-6">
        <Skeleton className="h-6 w-48" />
        <div className="mt-4 grid gap-3 sm:grid-cols-2">
          {Array.from({ length: 6 }, (_, i) => (
            <div key={i} className="space-y-1.5">
              <Skeleton className="h-3 w-20" />
              <Skeleton className="h-4 w-full max-w-[14rem]" />
            </div>
          ))}
        </div>
        <div className="mt-5 space-y-2.5">
          {Array.from({ length: 4 }, (_, i) => (
            <Skeleton key={i} className="h-3.5 w-full max-w-xl" />
          ))}
        </div>
        <div className="mt-5 flex gap-2">
          <Skeleton className="h-9 w-28 rounded-full" />
          <Skeleton className="h-9 w-32 rounded-full" />
        </div>
      </div>
    </section>
  );
}

export function LoginSkeleton() {
  return (
    <main
      className="mx-auto flex min-h-full w-full max-w-md flex-col justify-center px-5 py-12"
      aria-busy
      aria-label="Loading"
    >
      <Skeleton className="h-7 w-40" />
      <Skeleton className="mt-3 h-3.5 w-full max-w-xs" />
      <div className="mt-8 flex flex-col gap-4 rounded-xl bg-secondary/60 p-6">
        <div className="space-y-1.5">
          <Skeleton className="h-3.5 w-16" />
          <Skeleton className="h-9 w-full rounded-lg" />
        </div>
        <div className="space-y-1.5">
          <Skeleton className="h-3.5 w-16" />
          <Skeleton className="h-9 w-full rounded-lg" />
        </div>
        <Skeleton className="h-9 w-full rounded-full" />
      </div>
    </main>
  );
}

export function AnimeSearchResultsSkeleton({ count = 5 }: { count?: number }) {
  return (
    <ul className="flex max-w-xl flex-col gap-1" aria-busy aria-label="Searching">
      {Array.from({ length: count }, (_, i) => (
        <li key={i}>
          <Skeleton className="h-11 w-full rounded-xl" />
        </li>
      ))}
    </ul>
  );
}
