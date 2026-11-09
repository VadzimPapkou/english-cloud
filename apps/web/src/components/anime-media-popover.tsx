"use client";

import { useTranslations } from "next-intl";
import { cn } from "@/lib/utils";

export type AnimeMediaPopoverData = {
  title: string;
  titleRomaji?: string | null;
  titleNative?: string | null;
  titleEnglish?: string | null;
  coverImage?: string | null;
  color?: string | null;
  averageScore?: number | null;
  format?: string | null;
  status?: string | null;
  season?: string | null;
  seasonYear?: number | null;
  episodes?: number | null;
  genres?: string[];
  description?: string | null;
};

function stripDescription(raw: string | null | undefined): string | null {
  if (!raw?.trim()) return null;
  return raw
    .replace(/<br\s*\/?>/gi, "\n")
    .replace(/<\/?[^>]+>/g, "")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

function formatFallback(value: string) {
  return value.replace(/_/g, " ").toLowerCase();
}

type Props = {
  media: AnimeMediaPopoverData;
  className?: string;
};

export function AnimeMediaHoverOverlay({ media, className }: Props) {
  const t = useTranslations("anime");
  const synopsis = stripDescription(media.description);

  const altTitles = [
    media.titleEnglish,
    media.titleRomaji,
    media.titleNative,
  ]
    .map((v) => v?.trim() || null)
    .filter((v): v is string => Boolean(v))
    .filter((v, i, arr) => v !== media.title && arr.indexOf(v) === i);

  function formatLabel(value: string) {
    const key = (
      {
        TV: "formatTv",
        TV_SHORT: "formatTvShort",
        MOVIE: "formatMovie",
        SPECIAL: "formatSpecial",
        OVA: "formatOva",
        ONA: "formatOna",
        MUSIC: "formatMusic",
      } as const
    )[value];
    return key ? t(key) : formatFallback(value);
  }

  function statusLabel(value: string) {
    const key = (
      {
        FINISHED: "statusFinished",
        RELEASING: "statusAiring",
        NOT_YET_RELEASED: "statusUpcoming",
        CANCELLED: "statusCancelled",
        HIATUS: "statusHiatus",
      } as const
    )[value];
    return key ? t(key) : formatFallback(value);
  }

  function seasonLabel(value: string) {
    const key = (
      {
        WINTER: "seasonWinter",
        SPRING: "seasonSpring",
        SUMMER: "seasonSummer",
        FALL: "seasonFall",
      } as const
    )[value];
    return key ? t(key) : formatFallback(value);
  }

  const metaBits: string[] = [];
  if (media.averageScore != null) {
    metaBits.push((media.averageScore / 10).toFixed(1));
  }
  if (media.format) metaBits.push(formatLabel(media.format));
  if (media.status) metaBits.push(statusLabel(media.status));
  if (media.season && media.seasonYear) {
    metaBits.push(`${seasonLabel(media.season)} ${media.seasonYear}`);
  } else if (media.seasonYear) {
    metaBits.push(String(media.seasonYear));
  }
  if (media.episodes != null) {
    metaBits.push(t("episodeCount", { n: media.episodes }));
  }

  return (
    <div
      className={cn(
        "flex size-full flex-col justify-end gap-1.5 p-2.5 text-left text-white",
        className,
      )}
    >
      <div className="min-w-0 space-y-0.5">
        <p className="line-clamp-2 text-[13px] font-medium leading-snug text-balance">
          {media.title}
        </p>
        {altTitles.length > 0 ? (
          <p className="line-clamp-2 text-[10px] leading-snug text-white/75 text-pretty">
            {altTitles.join(" · ")}
          </p>
        ) : null}
      </div>

      {metaBits.length > 0 ? (
        <p className="text-[10px] leading-snug text-white/80">
          {metaBits.join(" · ")}
        </p>
      ) : null}

      {media.genres && media.genres.length > 0 ? (
        <ul className="flex flex-wrap gap-1">
          {media.genres.slice(0, 3).map((genre) => (
            <li
              key={genre}
              className="rounded-md bg-white/20 px-1.5 py-0.5 text-[9px] text-white/90"
            >
              {genre}
            </li>
          ))}
        </ul>
      ) : null}

      {synopsis ? (
        <p className="text-[10px] leading-relaxed text-white/80 line-clamp-5 whitespace-pre-line">
          {synopsis}
        </p>
      ) : null}
    </div>
  );
}
