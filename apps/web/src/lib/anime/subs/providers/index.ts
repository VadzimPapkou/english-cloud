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
  openSubtitlesProvider,
  subdlProvider,
  englishScriptProvider,
];

const byId = new Map(ALL_DUB_SUBS_PROVIDERS.map((p) => [p.id, p]));

/** Default order when DUB_SUBS_PROVIDERS is unset. */
export const DEFAULT_DUB_SUBS_PROVIDER_IDS = ALL_DUB_SUBS_PROVIDERS.map(
  (p) => p.id,
);

/**
 * Resolve ordered providers from env.
 * Example: `DUB_SUBS_PROVIDERS=subvault,opensubtitles,subdl`
 * Unknown ids are skipped with a warning.
 */
export function resolveDubSubsProviders(): DubSubsProvider[] {
  const raw = env("DUB_SUBS_PROVIDERS");
  const ids = raw
    ? raw
        .split(/[,:\s]+/)
        .map((s) => s.trim().toLowerCase())
        .filter(Boolean)
    : DEFAULT_DUB_SUBS_PROVIDER_IDS;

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
