/**
 * SubVault (Gestdown) — Addic7ed + SuperSubtitles aggregator.
 * Free API, no key. Prefer TVDB id from AniList→ARM over fuzzy title search.
 * Docs: https://docs.subvault.tv / https://gestdown.readme.io
 */
import type { DubSubsProvider } from "@/lib/anime/subs/types";
import {
  assertDialogueVtt,
  bytesToVtt,
  episodePad,
  httpBytes,
  httpJson,
  scoreDialogueTrack,
} from "@/lib/anime/subs/util";

const API = "https://api.gestdown.info";

type SvShow = {
  id?: string;
  name?: string;
  tvDbId?: number;
};

type SvSubtitle = {
  subtitleId?: string;
  version?: string;
  completed?: boolean;
  hearingImpaired?: boolean;
  corrected?: boolean;
  hd?: boolean;
  downloadUri?: string;
  language?: string;
  downloadCount?: number;
  source?: string;
  release?: string;
};

function score(sub: SvSubtitle): number {
  const name = [sub.version, sub.release, sub.source].filter(Boolean).join(" ");
  let s = scoreDialogueTrack({
    hearingImpaired: Boolean(sub.hearingImpaired),
    machineTranslated: false,
    aiTranslated: false,
    downloadCount: Number(sub.downloadCount || 0),
    name,
  });
  if (sub.completed) s += 10;
  if (sub.corrected) s += 5;
  if (sub.hd) s += 3;
  // Prefer English-dub WEB releases over JP softsubs.
  const lower = name.toLowerCase();
  if (/\bjapanese\b|\bjpn\b/.test(lower)) s -= 40;
  if (/\bnf\b|\bweb/.test(lower)) s += 5;
  return s;
}

async function resolveShowId(input: {
  query: string;
  tvdbId?: string | null;
}): Promise<{ showId: string; via: string }> {
  if (input.tvdbId) {
    const byTvdb = await httpJson(
      `${API}/shows/external/tvdb/${encodeURIComponent(input.tvdbId)}`,
    );
    if (byTvdb.status === 429) {
      throw new Error("SubVault rate limited (tvdb)");
    }
    if (byTvdb.status < 400) {
      const shows =
        (byTvdb.json as { shows?: SvShow[] })?.shows ||
        (Array.isArray(byTvdb.json) ? (byTvdb.json as SvShow[]) : []);
      const id = shows[0]?.id;
      if (id) return { showId: id, via: `tvdb:${input.tvdbId}` };
    }
  }

  const search = await httpJson(
    `${API}/shows/search/${encodeURIComponent(input.query)}`,
  );
  if (search.status === 429) {
    throw new Error("SubVault rate limited (search)");
  }
  if (search.status === 404) {
    throw new Error(`SubVault: no show for ${JSON.stringify(input.query)}`);
  }
  if (search.status >= 400) {
    throw new Error(`SubVault search HTTP ${search.status}`);
  }

  const shows =
    (search.json as { shows?: SvShow[] })?.shows ||
    (Array.isArray(search.json) ? (search.json as SvShow[]) : []);
  const showId = shows[0]?.id;
  if (!showId) {
    throw new Error(`SubVault: no show for ${JSON.stringify(input.query)}`);
  }
  return { showId, via: `search:${input.query}` };
}

export const subvaultProvider: DubSubsProvider = {
  id: "subvault",
  async fetch(input) {
    const { showId, via } = await resolveShowId({
      query: input.query,
      tvdbId: input.tvdbId,
    });

    const list = await httpJson(
      `${API}/subtitles/get/${encodeURIComponent(showId)}/${input.season}/${input.episode}/en`,
    );
    if (list.status === 429) {
      throw new Error("SubVault rate limited (list)");
    }
    if (list.status === 423) {
      throw new Error("SubVault: show refreshing, try again later");
    }
    if (list.status === 404) {
      throw new Error(
        `SubVault: no subtitles S${episodePad(input.season)}E${episodePad(input.episode)} (${via})`,
      );
    }
    if (list.status >= 400) {
      throw new Error(`SubVault list HTTP ${list.status}`);
    }

    const matching =
      (list.json as { matchingSubtitles?: SvSubtitle[] })?.matchingSubtitles ||
      [];
    const tracks = matching.filter((s) => s.subtitleId || s.downloadUri);
    if (!tracks.length) {
      throw new Error(
        `SubVault: empty list S${episodePad(input.season)}E${episodePad(input.episode)}`,
      );
    }

    tracks.sort((a, b) => score(b) - score(a));

    const errors: string[] = [];
    for (const best of tracks.slice(0, 6)) {
      const id = best.subtitleId || best.downloadUri?.replace(/^.*\//, "");
      if (!id) continue;
      const tag = [best.source, best.version || best.release]
        .filter(Boolean)
        .join(":");
      try {
        const raw = await httpBytes(
          `${API}/subtitles/download/${encodeURIComponent(id)}`,
          { Accept: "text/plain,*/*" },
        );
        const content = assertDialogueVtt(bytesToVtt(raw), "SubVault");
        return {
          label: "English (dub)",
          lang: "en",
          content,
          providerId: "subvault",
          providerRef: `${tag || id} [${via}]`,
        };
      } catch (err) {
        errors.push(
          `${tag || id}: ${err instanceof Error ? err.message : String(err)}`,
        );
      }
    }

    throw new Error(
      `SubVault: all candidates failed for S${episodePad(input.season)}E${episodePad(input.episode)}. ${errors.join(" | ")}`,
    );
  },
};
