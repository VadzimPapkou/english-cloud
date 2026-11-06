import type { DubSubsProvider } from "@/lib/anime/subs/types";
import { englishScriptProvider } from "@/lib/anime/subs/providers/english-script";
import { openSubtitlesProvider } from "@/lib/anime/subs/providers/opensubtitles";
import { subdlProvider } from "@/lib/anime/subs/providers/subdl";
import { subvaultProvider } from "@/lib/anime/subs/providers/subvault";
import { env } from "@/lib/anime/subs/util";

/**
 * Built-in dub-caption providers. Order = default fallback chain.
 * Add a new provider here, then optionally put its id in DUB_SUBS_PROVIDERS.
 */
export const ALL_DUB_SUBS_PROVIDERS: DubSubsProvider[] = [
  subvaultProvider,
  subdlProvider,
  openSubtitlesProvider,
  englishScriptProvider,
];

const byId = new Map(ALL_DUB_SUBS_PROVIDERS.map((p) => [p.id, p]));

/**
 * Default order when DUB_SUBS_PROVIDERS is unset.
 * SubVault first (free, TVDB id, Addic7ed/SuperSubtitles HI when present).
 * SubDL next for dedicated English Dub SDH packs (IMDb) — season zips on
 * SubDL often only contain E01, so it trails the reliable Gestdown match.
 * OpenSubtitles last (API quota).
 */
export const DEFAULT_DUB_SUBS_PROVIDER_IDS = [
  "subvault",
  "subdl",
  "opensubtitles",
] as const;

/**
 * Resolve ordered providers from env.
 * Example: `DUB_SUBS_PROVIDERS=subvault,subdl,opensubtitles`
 * Unknown ids are skipped with a warning.
 */
export function resolveDubSubsProviders(): DubSubsProvider[] {
  const raw = env("DUB_SUBS_PROVIDERS");
  const ids = raw
    ? raw
        .split(/[,:\s]+/)
        .map((s) => s.trim().toLowerCase())
        .filter(Boolean)
    : [...DEFAULT_DUB_SUBS_PROVIDER_IDS];

  const out: DubSubsProvider[] = [];
  const seen = new Set<string>();
  for (const id of ids) {
    if (seen.has(id)) continue;
    seen.add(id);
    const provider = byId.get(id);
    if (!provider) {
      console.warn(`[dub-subs] unknown provider id in DUB_SUBS_PROVIDERS: ${id}`);
      continue;
    }
    out.push(provider);
  }
  return out;
}

export {
  englishScriptProvider,
  openSubtitlesProvider,
  subdlProvider,
  subvaultProvider,
};
