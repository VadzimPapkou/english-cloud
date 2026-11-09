/**
 * AniList GraphQL catalog — search, browse, filters.
 * https://docs.anilist.co
 */

import { cache } from "react";

const ANILIST_URL = "https://graphql.anilist.co";

export const ANILIST_GENRES = [
  "Action",
  "Adventure",
  "Comedy",
  "Drama",
  "Ecchi",
  "Fantasy",
  "Horror",
  "Mahou Shoujo",
  "Mecha",
  "Music",
  "Mystery",
  "Psychological",
  "Romance",
  "Sci-Fi",
  "Slice of Life",
  "Sports",
  "Supernatural",
  "Thriller",
] as const;

export const ANILIST_FORMATS = [
  "TV",
  "TV_SHORT",
  "MOVIE",
  "SPECIAL",
  "OVA",
  "ONA",
  "MUSIC",
] as const;

export const ANILIST_STATUSES = [
  "FINISHED",
  "RELEASING",
  "NOT_YET_RELEASED",
  "CANCELLED",
  "HIATUS",
] as const;

export const ANILIST_SEASONS = [
  "WINTER",
  "SPRING",
  "SUMMER",
  "FALL",
] as const;

export const ANILIST_SORTS = [
  "TRENDING_DESC",
  "POPULARITY_DESC",
  "SCORE_DESC",
  "START_DATE_DESC",
  "TITLE_ROMAJI",
  "EPISODES_DESC",
] as const;

export type AnilistGenre = (typeof ANILIST_GENRES)[number];
export type AnilistFormat = (typeof ANILIST_FORMATS)[number];
export type AnilistStatus = (typeof ANILIST_STATUSES)[number];
export type AnilistSeason = (typeof ANILIST_SEASONS)[number];
export type AnilistSort = (typeof ANILIST_SORTS)[number];

export type AnilistMedia = {
  id: number;
  title: {
    romaji: string | null;
    english: string | null;
    native: string | null;
  };
  coverImage: {
    large: string | null;
    extraLarge: string | null;
    color: string | null;
  };
  bannerImage: string | null;
  episodes: number | null;
  averageScore: number | null;
  seasonYear: number | null;
  season: AnilistSeason | null;
  format: AnilistFormat | null;
  status: AnilistStatus | null;
  genres: string[];
  description: string | null;
  startDate: { year: number | null } | null;
};

export type AnilistPageInfo = {
  total: number;
  currentPage: number;
  lastPage: number;
  hasNextPage: boolean;
};

export type AnilistCatalogQuery = {
  search?: string;
  page?: number;
  perPage?: number;
  sort?: AnilistSort;
  genre?: string;
  format?: AnilistFormat;
  status?: AnilistStatus;
  season?: AnilistSeason;
  seasonYear?: number;
};

export type AnilistCatalogResult = {
  pageInfo: AnilistPageInfo;
  media: AnilistMedia[];
};

export type AnimeSearchHit = {
  id: string;
  title: string;
  titleEnglish?: string | null;
  titleRomaji?: string | null;
  titleNative?: string | null;
  coverImage?: string | null;
  bannerImage?: string | null;
  episodes?: number | null;
  averageScore?: number | null;
  seasonYear?: number | null;
  season?: string | null;
  format?: string | null;
  status?: string | null;
  genres?: string[];
  description?: string | null;
  color?: string | null;
};

const CATALOG_QUERY = `
query Catalog(
  $page: Int
  $perPage: Int
  $search: String
  $sort: [MediaSort]
  $genre_in: [String]
  $format_in: [MediaFormat]
  $status_in: [MediaStatus]
  $season: MediaSeason
  $seasonYear: Int
) {
  Page(page: $page, perPage: $perPage) {
    pageInfo {
      total
      currentPage
      lastPage
      hasNextPage
    }
    media(
      type: ANIME
      search: $search
      sort: $sort
      genre_in: $genre_in
      format_in: $format_in
      status_in: $status_in
      season: $season
      seasonYear: $seasonYear
      isAdult: false
    ) {
      id
      title {
        romaji
        english
        native
      }
      coverImage {
        large
        extraLarge
        color
      }
      bannerImage
      episodes
      averageScore
      seasonYear
      season
      format
      status
      genres
      description(asHtml: false)
      startDate {
        year
      }
    }
  }
}
`;

const MEDIA_QUERY = `
query Media($id: Int) {
  Media(id: $id, type: ANIME) {
    id
    title {
      romaji
      english
      native
    }
    coverImage {
      large
      extraLarge
      color
    }
    bannerImage
    episodes
    averageScore
    seasonYear
    season
    format
    status
    genres
    description(asHtml: false)
    startDate {
      year
    }
  }
}
`;

async function anilistGraphql<T>(
  query: string,
  variables: Record<string, unknown>,
): Promise<T> {
  const res = await fetch(ANILIST_URL, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Accept: "application/json",
    },
    body: JSON.stringify({ query, variables }),
    signal: AbortSignal.timeout(20_000),
  });
  if (!res.ok) {
    throw new Error(`AniList HTTP ${res.status}`);
  }
  const json = (await res.json()) as {
    data?: T;
    errors?: Array<{ message?: string }>;
  };
  if (json.errors?.length) {
    throw new Error(json.errors[0]?.message || "AniList GraphQL error");
  }
  if (!json.data) throw new Error("AniList returned empty data");
  return json.data;
}

export function pickAnilistTitle(media: Pick<AnilistMedia, "title">): string {
  return (
    media.title.english?.trim() ||
    media.title.romaji?.trim() ||
    media.title.native?.trim() ||
    `AniList ${String((media as { id?: number }).id ?? "")}`
  );
}

export function mediaToSearchHit(media: AnilistMedia): AnimeSearchHit {
  return {
    id: String(media.id),
    title: pickAnilistTitle(media),
    titleEnglish: media.title.english,
    titleRomaji: media.title.romaji,
    titleNative: media.title.native,
    coverImage: media.coverImage.extraLarge || media.coverImage.large,
    bannerImage: media.bannerImage,
    episodes: media.episodes,
    averageScore: media.averageScore,
    seasonYear: media.seasonYear ?? media.startDate?.year ?? null,
    season: media.season,
    format: media.format,
    status: media.status,
    genres: media.genres,
    description: media.description,
    color: media.coverImage.color,
  };
}

function asEnum<T extends string>(
  value: string | undefined,
  allowed: readonly T[],
): T | undefined {
  if (!value) return undefined;
  return (allowed as readonly string[]).includes(value)
    ? (value as T)
    : undefined;
}

export async function anilistCatalog(
  input: AnilistCatalogQuery = {},
): Promise<AnilistCatalogResult> {
  const page = Math.max(1, input.page ?? 1);
  const perPage = Math.min(50, Math.max(1, input.perPage ?? 24));
  const sort = asEnum(input.sort, ANILIST_SORTS) || "TRENDING_DESC";
  const format = asEnum(input.format, ANILIST_FORMATS);
  const status = asEnum(input.status, ANILIST_STATUSES);
  const season = asEnum(input.season, ANILIST_SEASONS);
  const search = input.search?.trim() || undefined;
  const genre = input.genre?.trim() || undefined;

  const data = await anilistGraphql<{
    Page: AnilistCatalogResult;
  }>(CATALOG_QUERY, {
    page,
    perPage,
    search: search && search.length >= 2 ? search : undefined,
    sort: [sort],
    genre_in: genre ? [genre] : undefined,
    format_in: format ? [format] : undefined,
    status_in: status ? [status] : undefined,
    season: season || undefined,
    seasonYear: input.seasonYear || undefined,
  });

  return data.Page;
}

export async function anilistSearch(query: string): Promise<AnimeSearchHit[]> {
  const page = await anilistCatalog({
    search: query,
    page: 1,
    perPage: 20,
    sort: "POPULARITY_DESC",
  });
  return page.media.map(mediaToSearchHit);
}

/** Per-request dedupe when layout + page both resolve the same media. */
export const anilistMedia = cache(
  async (id: number | string): Promise<AnilistMedia | null> => {
    const numeric = Number(id);
    if (!Number.isFinite(numeric) || numeric <= 0) return null;
    const data = await anilistGraphql<{ Media: AnilistMedia | null }>(
      MEDIA_QUERY,
      { id: numeric },
    );
    return data.Media;
  },
);
