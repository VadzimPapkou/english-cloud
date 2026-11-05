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

export const subdlProvider: DubSubsProvider = {
  id: "subdl",
  isAvailable: () => Boolean(env("SUBDL_API_KEY")),
  async fetch(input) {
    const key = env("SUBDL_API_KEY");
    if (!key) throw new Error("SUBDL_API_KEY missing");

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
    const imdbTt = results[0]?.imdb_id;
    if (!imdbTt) {
      throw new Error(`SubDL: no results for ${JSON.stringify(input.query)}`);
    }

    const trySearch = async (hi: boolean) => {
      const params = new URLSearchParams({
        api_key: key,
        imdb_id: imdbTt,
        type: "tv",
        season_number: String(input.season),
        episode_number: String(input.episode),
        languages: "EN",
        subs_per_page: "30",
      });
      if (hi) params.set("hi", "1");
      return httpJson(`https://api.subdl.com/api/v1/subtitles?${params}`);
    };

    let search = await trySearch(true);
    let list =
      (
        search.json as {
          status?: boolean;
          subtitles?: Array<Record<string, unknown>>;
        }
      )?.subtitles || [];
    if (!list.length) {
      search = await trySearch(false);
      list =
        (
          search.json as {
            status?: boolean;
            subtitles?: Array<Record<string, unknown>>;
          }
        )?.subtitles || [];
    }
    if (!list.length) {
      throw new Error(
        `SubDL: no subtitles S${episodePad(input.season)}E${episodePad(input.episode)}`,
      );
    }

    const scored = list
      .map((s) => {
        const name = `${s.name || ""} ${s.release_name || ""}`;
        return {
          s,
          sc: scoreDialogueTrack({
            hearingImpaired: Boolean(s.hi),
            machineTranslated: false,
            aiTranslated: false,
            name,
          }),
        };
      })
      .sort((a, b) => b.sc - a.sc);
    const best = scored[0]!.s;
    let rel = String(best.url || "");
    if (!rel) throw new Error("SubDL: subtitle has no url");
    if (!rel.startsWith("http")) {
      rel = `https://dl.subdl.com${rel.startsWith("/") ? "" : "/"}${rel}`;
    }
    const sep = rel.includes("?") ? "&" : "?";
    const dlUrl = `${rel}${sep}api_key=${encodeURIComponent(key)}`;
    const raw = await httpBytes(dlUrl, { "x-api-key": key });
    const content = assertDialogueVtt(bytesToVtt(raw), "SubDL");
    return {
      label: "English (dub)",
      lang: "en",
      content,
      providerId: "subdl",
      providerRef: String(best.name || "en.vtt"),
    };
  },
};
