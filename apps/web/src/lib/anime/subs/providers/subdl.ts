import type { DubSubsProvider } from "@/lib/anime/subs/types";
import {
  assertDialogueVtt,
  bytesToVtt,
  env,
  episodePad,
  httpBytes,
  httpJson,
  scoreDialogueTrack,
} from "@/lib/anime/subs/util";

type SubdlSubtitle = {
  name?: string;
  release_name?: string;
  url?: string;
  hi?: boolean;
  full_season?: boolean;
};

function resolveDownloadUrl(url: string, apiKey: string): string {
  let rel = url;
  if (!rel.startsWith("http")) {
    rel = `https://dl.subdl.com${rel.startsWith("/") ? "" : "/"}${rel}`;
  }
  if (/[?&]api_key=/.test(rel)) return rel;
  const sep = rel.includes("?") ? "&" : "?";
  return `${rel}${sep}api_key=${encodeURIComponent(apiKey)}`;
}

export const subdlProvider: DubSubsProvider = {
  id: "subdl",
  isAvailable: () => Boolean(env("SUBDL_API_KEY")),
  async fetch(input) {
    const key = env("SUBDL_API_KEY");
    if (!key) throw new Error("SUBDL_API_KEY missing");

    let imdbTt = input.imdbId?.trim() || "";
    if (!imdbTt) {
      const resolveUrl =
        "https://api.subdl.com/api/v1/subtitles?" +
        new URLSearchParams({
          api_key: key,
          film_name: input.query,
          type: "tv",
          languages: "EN",
          subs_per_page: "5",
        });
      const resolved = await httpJson(resolveUrl);
      if (resolved.status >= 400) {
        throw new Error(`SubDL resolve HTTP ${resolved.status}`);
      }
      const results =
        (
          resolved.json as {
            status?: boolean;
            results?: Array<{ imdb_id?: string; name?: string }>;
          }
        )?.results || [];
      imdbTt = results[0]?.imdb_id || "";
    }
    if (!imdbTt) {
      throw new Error(`SubDL: no results for ${JSON.stringify(input.query)}`);
    }

    const trySearch = async (extra: Record<string, string> = {}) => {
      const params = new URLSearchParams({
        api_key: key,
        imdb_id: imdbTt,
        type: "tv",
        season_number: String(input.season),
        episode_number: String(input.episode),
        languages: "EN",
        subs_per_page: "30",
        ...extra,
      });
      return httpJson(`https://api.subdl.com/api/v1/subtitles?${params}`);
    };

    // Fetch all EN tracks (hi filter alone often returns incomplete "season"
    // packs that only contain E01). Score prefers HI/SDH/dub afterward.
    const search = await trySearch();
    const list =
      (search.json as { status?: boolean; subtitles?: SubdlSubtitle[] })
        ?.subtitles || [];
    if (!list.length) {
      throw new Error(
        `SubDL: no subtitles S${episodePad(input.season)}E${episodePad(input.episode)}`,
      );
    }

    const scored = list
      .map((s) => {
        const name = `${s.name || ""} ${s.release_name || ""}`;
        let sc = scoreDialogueTrack({
          hearingImpaired: Boolean(s.hi),
          machineTranslated: false,
          aiTranslated: false,
          name,
          preferEpisodeOverSeason: true,
        });
        // Soft preference: single-ep / non-season when API marks it.
        if (s.full_season) sc -= 10;
        else sc += 10;
        return { s, sc };
      })
      .sort((a, b) => b.sc - a.sc);

    const errors: string[] = [];
    for (const { s: best } of scored.slice(0, 8)) {
      const label = String(best.name || best.release_name || "en");
      try {
        let rel = String(best.url || "");
        if (!rel) throw new Error("subtitle has no url");
        const dlUrl = resolveDownloadUrl(rel, key);
        const raw = await httpBytes(dlUrl, { "x-api-key": key });
        const content = assertDialogueVtt(
          bytesToVtt(raw, {
            season: input.season,
            episode: input.episode,
          }),
          "SubDL",
        );
        return {
          label: "English (dub)",
          lang: "en",
          content,
          providerId: "subdl",
          providerRef: label,
        };
      } catch (err) {
        errors.push(
          `${label}: ${err instanceof Error ? err.message : String(err)}`,
        );
      }
    }

    throw new Error(
      `SubDL: all candidates failed for S${episodePad(input.season)}E${episodePad(input.episode)}. ${errors.join(" | ")}`,
    );
  },
};
