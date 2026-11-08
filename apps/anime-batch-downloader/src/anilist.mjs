const ANILIST_URL = "https://graphql.anilist.co";

const MEDIA_FIELDS = `
  id
  idMal
  title { romaji english native }
  synonyms
  episodes
  format
  status
  season
  seasonYear
  averageScore
  coverImage { large }
`;

async function anilistGraphql(query, variables) {
  const res = await fetch(ANILIST_URL, {
    method: "POST",
    headers: { "Content-Type": "application/json", Accept: "application/json" },
    body: JSON.stringify({ query, variables }),
    signal: AbortSignal.timeout(20_000),
  });
  if (!res.ok) throw new Error(`AniList HTTP ${res.status}`);
  const json = await res.json();
  if (json.errors?.length) {
    throw new Error(json.errors[0]?.message || "AniList error");
  }
  return json.data;
}

export async function anilistMedia(id) {
  const data = await anilistGraphql(
    `query ($id: Int) { Media(id: $id, type: ANIME) { ${MEDIA_FIELDS} } }`,
    { id: Number(id) },
  );
  return data.Media;
}

export async function anilistSearch(search, { perPage = 10 } = {}) {
  const data = await anilistGraphql(
    `query ($search: String, $perPage: Int) {
      Page(page: 1, perPage: $perPage) {
        media(type: ANIME, search: $search, sort: POPULARITY_DESC, isAdult: false) {
          ${MEDIA_FIELDS}
        }
      }
    }`,
    { search, perPage },
  );
  return data.Page.media || [];
}

/** Prefer exact finished TV season 1 when searching by show name. */
export async function resolveAnime({ anilistId, search, preferSeason = 1 }) {
  if (anilistId) {
    const media = await anilistMedia(anilistId);
    if (!media) throw new Error(`AniList media ${anilistId} not found`);
    return media;
  }
  if (!search) throw new Error("Provide --anilist-id or --search");

  const hits = await anilistSearch(search, { perPage: 15 });
  if (!hits.length) throw new Error(`AniList: no results for "${search}"`);

  const finished = hits.filter((m) => m.status === "FINISHED");
  const pool = finished.length ? finished : hits;

  const season1 = pool.find((m) => {
    const t = `${m.title?.english || ""} ${m.title?.romaji || ""}`;
    const hasSeason2Plus = /\b(2nd|3rd|4th|season\s*[2-9]|part\s*[2-9])\b/i.test(t);
    if (preferSeason === 1 && hasSeason2Plus) return false;
    if (m.format && !["TV", "ONA", "OVA", "MOVIE"].includes(m.format)) return false;
    return true;
  });

  return season1 || pool[0];
}
