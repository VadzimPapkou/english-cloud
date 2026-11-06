import type { DubSubsProvider } from "@/lib/anime/subs/types";
import {
  assertDialogueVtt,
  bytesToVtt,
  env,
  episodePad,
  httpBytes,
  httpJson,
  scoreDialogueTrack,
  SUBS_UA,
} from "@/lib/anime/subs/util";

const OS_BASE = "https://api.opensubtitles.com";

type OsTrack = {
  attributes?: {
    language?: string;
    hearing_impaired?: boolean;
    machine_translated?: boolean;
    ai_translated?: boolean;
    ratings?: number;
    download_count?: number;
    files?: Array<{ file_id?: number; file_name?: string }>;
  };
};

function scoreOsTrack(attrs: NonNullable<OsTrack["attributes"]>): number {
  return scoreDialogueTrack({
    hearingImpaired: Boolean(attrs.hearing_impaired),
    machineTranslated: Boolean(attrs.machine_translated),
    aiTranslated: Boolean(attrs.ai_translated),
    ratings: Number(attrs.ratings || 0),
    downloadCount: Number(attrs.download_count || 0),
    name: attrs.files?.[0]?.file_name || "",
  });
}

export const openSubtitlesProvider: DubSubsProvider = {
  id: "opensubtitles",
  isAvailable: () => Boolean(env("OPENSUBTITLES_API_KEY")),
  async fetch(input) {
    const key = env("OPENSUBTITLES_API_KEY");
    if (!key) throw new Error("OPENSUBTITLES_API_KEY missing");

    let base = OS_BASE;
    const headers: Record<string, string> = {
      "Api-Key": key,
      "User-Agent": SUBS_UA,
      Accept: "application/json",
    };

    const user = env("OPENSUBTITLES_USERNAME");
    const password = env("OPENSUBTITLES_PASSWORD");
    if (user && password) {
      const login = await httpJson(`${base}/api/v1/login`, {
        method: "POST",
        headers,
        body: { username: user, password },
      });
      if (login.status >= 400 || !login.json || typeof login.json !== "object") {
        throw new Error(`OpenSubtitles login failed HTTP ${login.status}`);
      }
      const lj = login.json as { token?: string; base_url?: string };
      if (lj.token) headers.Authorization = `Bearer ${lj.token}`;
      if (lj.base_url) base = `https://${lj.base_url}`;
    }

    let imdbNum = Number(String(input.imdbId || "").replace(/^tt/i, ""));
    if (!Number.isFinite(imdbNum) || imdbNum <= 0) {
      const feat = await httpJson(
        `${base}/api/v1/features?${new URLSearchParams({
          query: input.query,
          type: "tvshow",
        })}`,
        { headers },
      );
      if (feat.status >= 400) {
        throw new Error(`OpenSubtitles features HTTP ${feat.status}`);
      }
      const items =
        (
          feat.json as {
            data?: Array<{
              attributes?: { imdb_id?: number | string; title?: string };
            }>;
          }
        )?.data || [];
      const imdbRaw = items[0]?.attributes?.imdb_id;
      if (imdbRaw == null) {
        throw new Error(
          `OpenSubtitles: no tvshow for ${JSON.stringify(input.query)}`,
        );
      }
      imdbNum = Number(String(imdbRaw).replace(/^tt/i, ""));
    }
    if (!Number.isFinite(imdbNum) || imdbNum <= 0) {
      throw new Error("OpenSubtitles: invalid imdb id");
    }

    const subs = await httpJson(
      `${base}/api/v1/subtitles?${new URLSearchParams({
        parent_imdb_id: String(imdbNum),
        season_number: String(input.season),
        episode_number: String(input.episode),
        languages: "en",
        order_by: "download_count",
        order_direction: "desc",
      })}`,
      { headers },
    );
    if (subs.status >= 400) {
      throw new Error(`OpenSubtitles subtitles HTTP ${subs.status}`);
    }
    const tracks = ((subs.json as { data?: OsTrack[] })?.data || []).slice();
    if (!tracks.length) {
      throw new Error(
        `OpenSubtitles: no results S${episodePad(input.season)}E${episodePad(input.episode)}`,
      );
    }
    tracks.sort(
      (a, b) =>
        scoreOsTrack(b.attributes || {}) - scoreOsTrack(a.attributes || {}),
    );
    const best = tracks[0]!;
    const fileId = best.attributes?.files?.[0]?.file_id;
    const fileName = best.attributes?.files?.[0]?.file_name || "en.vtt";
    if (!fileId) throw new Error("OpenSubtitles: result has no files");

    let dl = await httpJson(`${base}/api/v1/download`, {
      method: "POST",
      headers,
      body: { file_id: fileId, sub_format: "webvtt" },
    });
    if (dl.status >= 400) {
      dl = await httpJson(`${base}/api/v1/download`, {
        method: "POST",
        headers,
        body: { file_id: fileId },
      });
    }
    if (dl.status === 406 || dl.status === 429) {
      throw new Error(`OpenSubtitles quota HTTP ${dl.status}`);
    }
    if (dl.status >= 400) {
      throw new Error(`OpenSubtitles download HTTP ${dl.status}`);
    }
    const link = (dl.json as { link?: string })?.link;
    if (!link) throw new Error("OpenSubtitles: no download link");

    const raw = await httpBytes(link);
    const content = assertDialogueVtt(bytesToVtt(raw), "OpenSubtitles");
    return {
      label: "English (dub)",
      lang: "en",
      content,
      providerId: "opensubtitles",
      providerRef: fileName,
    };
  },
};
