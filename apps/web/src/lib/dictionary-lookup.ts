/**
 * Resolve a lemma via the preferred dictionary, with FreeDictionary fallback
 * when Cambridge / Wordnet return nothing (or error).
 * If the chosen dict has no RU glosses, fill via browser translator API.
 */

import {
  formatTranslations,
  lookupCambridge,
} from "@/lib/cambridge";
import type { DictionarySource } from "@/lib/dictionary-source";
import { lookupFreeDictionary } from "@/lib/freedictionary";
import { ensureLemmaTranslationsRu } from "@/lib/translate";
import type { DictionaryLookup } from "@/lib/types";
import { lookupWordnet } from "@/lib/wordnet";

export type DictionaryLookupResult =
  | { ok: true; data: DictionaryLookup }
  | { ok: false; error: string; source: DictionarySource };

async function lookupPrimary(
  lemma: string,
  source: DictionarySource,
  opts?: { includeAudio?: boolean; ignoredTags?: readonly string[] },
): Promise<{ ok: true; data: DictionaryLookup } | { ok: false; error: string }> {
  if (source === "cambridge") {
    return lookupCambridge(lemma, { includeAudio: opts?.includeAudio ?? false });
  }
  if (source === "wordnet") {
    return lookupWordnet(lemma);
  }
  return lookupFreeDictionary(lemma, { ignoredTags: opts?.ignoredTags });
}

async function withTranslatorGloss(
  data: DictionaryLookup,
): Promise<DictionaryLookup> {
  if (data.translations_ru.some((t) => t.trim())) return data;

  const translations_ru = await ensureLemmaTranslationsRu(
    data.lemma,
    data.translations_ru,
  );
  if (!translations_ru.length) return data;

  return {
    ...data,
    translations_ru,
    translation: formatTranslations(translations_ru),
  };
}

export async function lookupDictionary(
  lemma: string,
  source: DictionarySource,
  opts?: { includeAudio?: boolean; ignoredTags?: readonly string[] },
): Promise<DictionaryLookupResult> {
  const primary = await lookupPrimary(lemma, source, opts);
  if (primary.ok) {
    return { ok: true, data: await withTranslatorGloss(primary.data) };
  }

  if (source === "freedictionary") {
    return { ok: false, error: primary.error, source };
  }

  const fallback = await lookupFreeDictionary(lemma, {
    ignoredTags: opts?.ignoredTags,
  });
  if (fallback.ok) {
    return { ok: true, data: await withTranslatorGloss(fallback.data) };
  }

  return {
    ok: false,
    error: primary.error,
    source,
  };
}
