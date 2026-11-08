/**
 * FreeDictionaryAPI lookup (Wiktionary) with permanent Postgres cache.
 * https://freedictionaryapi.com/
 */

import {
  formatDefinitions,
  formatExamples,
  formatTranslations,
} from "@/lib/cambridge";
import {
  getDictionaryCache,
  setDictionaryCache,
} from "@/lib/db/dictionary-cache";
import {
  memoryCacheGet,
  memoryCacheKey,
  memoryCacheSet,
} from "@/lib/dict-memory-cache";
import {
  DEFAULT_FD_IGNORED_TAGS,
  normalizeFdIgnoredTags,
  senseTagsIgnored,
} from "@/lib/fd-ignored-tags";
import {
  extractLeadingLabels,
  mergeSenseLabels,
} from "@/lib/sense-format";
import type { DictionaryLookup, DictionarySense } from "@/lib/types";

export type FreeDictionaryParseOptions = {
  /** Sense / translation tags to drop (default: manglish, india, obsolete). */
  ignoredTags?: readonly string[];
};

const FD_ORIGIN = "https://freedictionaryapi.com";
const CACHE_SOURCE = "freedictionary";
const USER_AGENT = "english-cloud/1.0 (+https://github.com/vadim)";

export class FreeDictionaryError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "FreeDictionaryError";
  }
}

export type FreeDictionaryEntry = {
  lemma: string;
  phonetic_us: string;
  audio_us_url: string;
  senses: DictionarySense[];
  translations_ru: string[];
  corpus_examples: string[];
  attribution: string;
};

type FdPronunciation = {
  type?: string;
  text?: string;
  tags?: string[];
};

type FdSense = {
  definition?: string;
  examples?: string[];
  tags?: string[];
  translations?: Array<{
    language?: { code?: string; name?: string };
    word?: string;
  }>;
  subsenses?: FdSense[];
};

type FdEntry = {
  partOfSpeech?: string;
  pronunciations?: FdPronunciation[];
  senses?: FdSense[];
};

type FdResponse = {
  word?: string;
  entries?: FdEntry[];
  source?: { url?: string; license?: { name?: string; url?: string } };
};

function preferUsIpa(prons: FdPronunciation[]): string {
  const ipas = prons.filter((p) => p.type === "ipa" && p.text?.trim());
  if (!ipas.length) return "";
  const score = (p: FdPronunciation) => {
    const tags = (p.tags || []).map((t) => t.toLowerCase());
    let s = 0;
    if (tags.some((t) => t.includes("general american") || t === "us")) s += 4;
    if (tags.some((t) => t.includes("american"))) s += 3;
    if (tags.some((t) => t.includes("uk") || t.includes("received"))) s -= 2;
    return s;
  };
  ipas.sort((a, b) => score(b) - score(a));
  const text = ipas[0]!.text!.trim();
  if (!text) return "";
  return text.startsWith("/") ? text : `/${text}/`;
}

function senseIgnoredByTags(
  sense: FdSense,
  ignored: ReadonlySet<string>,
): boolean {
  if (senseTagsIgnored(sense.tags, ignored)) return true;
  const raw = (sense.definition || "").replace(/\s+/g, " ").trim();
  if (!raw) return false;
  const extracted = extractLeadingLabels(raw);
  return senseTagsIgnored(
    extracted.labels.map((l) => l.text),
    ignored,
  );
}

function flattenSenses(
  senses: FdSense[] | undefined,
  pos: string,
  out: DictionarySense[],
  maxSenses: number,
  maxExamplesEach: number,
  ignored: ReadonlySet<string>,
  depth = 0,
) {
  if (!senses?.length || out.length >= maxSenses) return;
  for (const sense of senses) {
    if (out.length >= maxSenses) return;
    const skip = senseIgnoredByTags(sense, ignored);
    const raw = (sense.definition || "").replace(/\s+/g, " ").trim();
    if (raw && !skip) {
      const extracted = extractLeadingLabels(raw);
      const labels = mergeSenseLabels(extracted.labels, sense.tags);
      const domain = labels.find((l) => l.kind === "domain")?.text;
      const examples = (sense.examples || [])
        .map((eg) => String(eg || "").replace(/\s+/g, " ").trim())
        .filter(Boolean)
        .slice(0, maxExamplesEach);
      out.push({
        pos,
        definition: extracted.definition,
        examples,
        labels,
        depth,
        ...(domain ? { domain } : {}),
      });
    }
    flattenSenses(
      sense.subsenses,
      pos,
      out,
      maxSenses,
      maxExamplesEach,
      ignored,
      skip ? depth : depth + 1,
    );
  }
}

function collectRu(
  senses: FdSense[] | undefined,
  out: string[],
  maxN: number,
  ignored: ReadonlySet<string>,
) {
  if (!senses?.length || out.length >= maxN) return;
  for (const sense of senses) {
    if (out.length >= maxN) return;
    if (!senseIgnoredByTags(sense, ignored)) {
      for (const t of sense.translations || []) {
        if (out.length >= maxN) return;
        if ((t.language?.code || "").toLowerCase() !== "ru") continue;
        const word = (t.word || "").replace(/\s+/g, " ").trim();
        if (word && !out.includes(word)) out.push(word);
      }
    }
    collectRu(sense.subsenses, out, maxN, ignored);
  }
}

export function parseFreeDictionaryPayload(
  lemma: string,
  payload: FdResponse,
  opts?: FreeDictionaryParseOptions,
): FreeDictionaryEntry {
  const entries = payload.entries || [];
  if (!entries.length) {
    throw new FreeDictionaryError(`no FreeDictionary entry for '${lemma}'`);
  }

  const ignoredList = normalizeFdIgnoredTags(
    opts?.ignoredTags ?? DEFAULT_FD_IGNORED_TAGS,
  );
  const ignored = new Set(ignoredList);

  const senses: DictionarySense[] = [];
  const translations: string[] = [];
  let phonetic = "";

  for (const entry of entries) {
    if (!phonetic) phonetic = preferUsIpa(entry.pronunciations || []);
    const pos = (entry.partOfSpeech || "").trim().toLowerCase();
    flattenSenses(entry.senses, pos, senses, 14, 3, ignored);
    collectRu(entry.senses, translations, 8, ignored);
  }

  if (!senses.length) {
    throw new FreeDictionaryError(`no definitions for '${lemma}'`);
  }

  const sourceUrl =
    payload.source?.url ||
    `https://en.wiktionary.org/wiki/${encodeURIComponent(lemma)}`;
  const attribution = `Wiktionary via FreeDictionaryAPI · ${sourceUrl}`;

  return {
    lemma,
    phonetic_us: phonetic,
    audio_us_url: "",
    senses,
    translations_ru: translations,
    corpus_examples: [],
    attribution,
  };
}

async function fetchRemote(lemma: string): Promise<FdResponse> {
  const url = `${FD_ORIGIN}/api/v1/entries/en/${encodeURIComponent(lemma)}?translations=true`;
  let res: Response;
  try {
    res = await fetch(url, {
      headers: {
        Accept: "application/json",
        "User-Agent": USER_AGENT,
      },
      signal: AbortSignal.timeout(12_000),
    });
  } catch (e) {
    throw new FreeDictionaryError(
      `FreeDictionary unreachable: ${e instanceof Error ? e.message : String(e)}`,
    );
  }

  if (res.status === 404) {
    throw new FreeDictionaryError(`no FreeDictionary entry for '${lemma}'`);
  }
  if (!res.ok) {
    throw new FreeDictionaryError(
      `FreeDictionary HTTP ${res.status} for ${lemma}`,
    );
  }

  const json = (await res.json()) as FdResponse;
  if (!json?.entries?.length) {
    throw new FreeDictionaryError(`no FreeDictionary entry for '${lemma}'`);
  }
  return json;
}

export async function fetchFreeDictionaryEntry(
  lemmaRaw: string,
  opts?: FreeDictionaryParseOptions,
): Promise<FreeDictionaryEntry> {
  const lemma = lemmaRaw.trim().toLowerCase();
  if (!lemma) throw new FreeDictionaryError("empty lemma");

  const ignoreKey = normalizeFdIgnoredTags(
    opts?.ignoredTags ?? DEFAULT_FD_IGNORED_TAGS,
  ).join(",");
  const memKey = memoryCacheKey(`${CACHE_SOURCE}:${ignoreKey}`, lemma);
  const memHit = memoryCacheGet<FreeDictionaryEntry>(memKey);
  if (memHit) return memHit;

  const cached = await getDictionaryCache(CACHE_SOURCE, lemma);
  if (cached && typeof cached === "object") {
    const entry = parseFreeDictionaryPayload(lemma, cached as FdResponse, opts);
    memoryCacheSet(memKey, entry);
    return entry;
  }

  const payload = await fetchRemote(lemma);
  await setDictionaryCache(CACHE_SOURCE, lemma, payload);
  const entry = parseFreeDictionaryPayload(lemma, payload, opts);
  memoryCacheSet(memKey, entry);
  return entry;
}

export async function lookupFreeDictionary(
  lemma: string,
  opts?: FreeDictionaryParseOptions,
): Promise<
  | { ok: true; data: DictionaryLookup }
  | { ok: false; error: string }
> {
  try {
    const entry = await fetchFreeDictionaryEntry(lemma, opts);
    const data: DictionaryLookup = {
      ok: true,
      lemma: entry.lemma,
      phonetic_us: entry.phonetic_us,
      audio_us_url: entry.audio_us_url,
      audio_us_base64: "",
      senses: entry.senses,
      translations_ru: entry.translations_ru,
      definitions: formatDefinitions(entry.senses),
      examples: formatExamples(entry.senses, entry.corpus_examples),
      translation: formatTranslations(entry.translations_ru),
      source: "freedictionary",
      attribution: entry.attribution,
    };
    return { ok: true, data };
  } catch (e) {
    return {
      ok: false,
      error: e instanceof Error ? e.message : String(e),
    };
  }
}
