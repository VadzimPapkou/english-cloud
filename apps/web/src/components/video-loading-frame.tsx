"use client";

import { cn } from "@/lib/utils";

type Props = {
  title?: string;
  status?: string;
  /** 0–1 when known; omit for indeterminate */
  progress?: number | null;
  /** e.g. "42 MB left · ~1:12" */
  detail?: string | null;
  error?: string | null;
  onRetry?: () => void;
  retryLabel?: string;
  className?: string;
};

export function VideoLoadingFrame({
  title,
  status = "loading",
  progress,
  detail,
  error,
  onRetry,
  retryLabel = "Retry",
  className,
}: Props) {
  const determinate =
    typeof progress === "number" && Number.isFinite(progress) && progress >= 0;
  const pct = determinate ? Math.min(100, Math.max(0, progress * 100)) : null;

  return (
    <div className={cn("min-w-0", className)}>
      <div className="relative flex aspect-video flex-col items-center justify-center overflow-hidden rounded-xl bg-black">
        <div className="absolute inset-0 bg-[radial-gradient(ellipse_at_center,rgba(255,255,255,0.06),transparent_65%)]" />
        <div className="relative z-10 flex w-full max-w-sm flex-col items-center gap-4 px-6 text-center">
          {error ? (
            <>
              <p className="text-sm text-white/90">Couldn’t load episode</p>
              <p className="max-h-24 overflow-y-auto text-xs text-white/50 whitespace-pre-wrap">
                {error}
              </p>
              {onRetry ? (
                <button
                  type="button"
                  onClick={onRetry}
                  className="mt-1 rounded-full bg-white/10 px-4 py-1.5 text-sm text-white hover:bg-white/15"
                >
                  {retryLabel}
                </button>
              ) : null}
            </>
          ) : (
            <>
              <p className="text-sm text-white/80">
                {status === "queued"
                  ? "Queued…"
                  : status === "downloading"
                    ? "Resolving stream…"
                    : status === "subs"
                      ? "Loading subtitles…"
                      : "Preparing…"}
              </p>
              <div className="h-1 w-full overflow-hidden rounded-full bg-white/15">
                {pct != null ? (
                  <div
                    className="h-full rounded-full bg-[#ff0000] transition-[width] duration-300 ease-out"
                    style={{ width: `${pct}%` }}
                  />
                ) : (
                  <div className="video-load-indeterminate h-full w-1/3 rounded-full bg-[#ff0000]" />
                )}
              </div>
              <p className="min-h-[1rem] text-[11px] tabular-nums text-white/45">
                {pct != null ? `${Math.round(pct)}%` : null}
                {pct != null && detail ? " · " : null}
                {detail || null}
              </p>
            </>
          )}
        </div>
      </div>
      {title ? (
        <div className="mt-3 px-0.5">
          <h2 className="text-xl font-medium leading-snug tracking-tight">
            {title}
          </h2>
        </div>
      ) : null}
    </div>
  );
}
