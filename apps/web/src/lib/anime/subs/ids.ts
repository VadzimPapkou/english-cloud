/**
 * Map AniList → IMDb / TVDB / TMDB for subtitle APIs.
 * AniList itself only exposes idMal + streaming links; cross-IDs come from
 * ARM (arm.haglund.dev) with ani.zip as fallback.
 */

const ARM_URL = "https://arm.haglund.dev/api/v2/ids";
const ANIZIP_URL = "https://api.ani.zip/mappings";

export type AnimeExternalIds = {
  anilistId: number;
  malId: number | null;
  /** IMDb id with `tt` prefix when known. */
  imdbId: string | null;
  tvdbId: number | null;
  tmdbId: number | null;
  /** TVDB/TMDB season for this AniList entry (sequels often share one TVDB show). */
  defaultSeason: number | null;
};

function asPositiveInt(value: unknown): number | null {
  const n = Number(value);
  return Number.isFinite(n) && n > 0 ? Math.trunc(n) : null;
}

function normalizeImdb(raw: unknown): string | null {
  if (raw == null) return null;
  const s = String(raw).trim();
  if (!s) return null;
  if (/^tt\d+$/i.test(s)) return s.toLowerCase();
  if (/^\d+$/.test(s)) return `tt${s}`;
  return null;
}

/** Pure numeric `source_id` → AniList id. Legacy HiAnime slugs return null. */
export function parseAnilistSourceId(sourceId: string): number | null {
  const s = sourceId.trim();
  if (!/^\d+$/.test(s)) return null;
  return asPositiveInt(s);
}

async function fetchArm(anilistId: number): Promise<AnimeExternalIds | null> {
  const res = await fetch(`${ARM_URL}?source=anilist&id=${anilistId}`, {
    headers: { Accept: "application/json", "User-Agent": "english-cloud/1.0" },
    signal: AbortSignal.timeout(15_000),
  }).catch(() => null);
  if (!res?.ok) return null;
  const json = (await res.json().catch(() => null)) as Record<
    string,
    unknown
  > | null;
  if (!json) return null;
  return {
    anilistId,
    malId: asPositiveInt(json.myanimelist),
    imdbId: normalizeImdb(json.imdb),
    tvdbId: asPositiveInt(json.thetvdb),
    tmdbId: asPositiveInt(json.themoviedb),
    defaultSeason:
      asPositiveInt(json["thetvdb-season"]) ??
      asPositiveInt(json["themoviedb-season"]),
  };
}

async function fetchAniZip(anilistId: number): Promise<AnimeExternalIds | null> {
  const res = await fetch(`${ANIZIP_URL}?anilist_id=${anilistId}`, {
    headers: { Accept: "application/json", "User-Agent": "english-cloud/1.0" },
    signal: AbortSignal.timeout(15_000),
  }).catch(() => null);
  if (!res?.ok) return null;
  const json = (await res.json().catch(() => null)) as {
    mappings?: Record<string, unknown>;
    episodes?: Record<string, { seasonNumber?: number }>;
  } | null;
  if (!json) return null;
  const m = json.mappings || {};
  const seasons = Object.values(json.episodes || {})
    .map((ep) => asPositiveInt(ep?.seasonNumber))
    .filter((n): n is number => n != null);
  const defaultSeason = seasons.length
    ? Math.min(...seasons)
    : null;
  return {
    anilistId,
    malId: asPositiveInt(m.mal_id),
    imdbId: normalizeImdb(m.imdb_id),
    tvdbId: asPositiveInt(m.thetvdb_id),
    tmdbId: asPositiveInt(m.themoviedb_id),
    defaultSeason,
  };
}

/**
 * Resolve external catalog ids for subtitle providers.
 * Prefer ARM; fill gaps from ani.zip.
 */
export async function resolveAnimeExternalIds(
  anilistId: number,
): Promise<AnimeExternalIds | null> {
  if (!Number.isFinite(anilistId) || anilistId <= 0) return null;
  const [arm, anizip] = await Promise.all([
    fetchArm(anilistId),
    fetchAniZip(anilistId),
  ]);
  if (!arm && !anizip) return null;
  return {
    anilistId,
    malId: arm?.malId ?? anizip?.malId ?? null,
    imdbId: arm?.imdbId ?? anizip?.imdbId ?? null,
    tvdbId: arm?.tvdbId ?? anizip?.tvdbId ?? null,
    tmdbId: arm?.tmdbId ?? anizip?.tmdbId ?? null,
    defaultSeason: arm?.defaultSeason ?? anizip?.defaultSeason ?? null,
  };
}

/** Absolute episode → TVDB season/episode via ani.zip when available. */
export async function resolveEpisodeNumbering(
  anilistId: number,
  absoluteEpisode: number,
): Promise<{ season: number; episode: number } | null> {
  if (!Number.isFinite(absoluteEpisode) || absoluteEpisode <= 0) return null;
  const res = await fetch(`${ANIZIP_URL}?anilist_id=${anilistId}`, {
    headers: { Accept: "application/json", "User-Agent": "english-cloud/1.0" },
    signal: AbortSignal.timeout(15_000),
  }).catch(() => null);
  if (!res?.ok) return null;
  const json = (await res.json().catch(() => null)) as {
    episodes?: Record<
      string,
      { seasonNumber?: number; episodeNumber?: number }
    >;
  } | null;
  const ep = json?.episodes?.[String(absoluteEpisode)];
  const season = asPositiveInt(ep?.seasonNumber);
  const episode = asPositiveInt(ep?.episodeNumber);
  if (season == null || episode == null) return null;
  return { season, episode };
}
