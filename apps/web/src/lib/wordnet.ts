/**
 * Open English Wordnet lookup from Postgres (seeded via seed:wordnet).
 */

import {
  formatDefinitions,
  formatExamples,
  formatTranslations,
} from "@/lib/cambridge";
import { getPool } from "@/lib/db/pool";
import {
  memoryCacheGet,
  memoryCacheKey,
  memoryCacheSet,
} from "@/lib/dict-memory-cache";
import type { DictionaryLookup, DictionarySense } from "@/lib/types";

const CACHE_SOURCE = "wordnet";
const ATTRIBUTION =
  "Open English Wordnet 2025 · CC-BY 4.0 · https://en-word.net/";

const POS_LABEL: Record<string, string> = {
  n: "noun",
  v: "verb",
  a: "adjective",
  s: "adjective",
  r: "adverb",
};

export class WordnetError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "WordnetError";
  }
}

export type WordnetEntry = {
  lemma: string;
  phonetic_us: string;
  audio_us_url: string;
  senses: DictionarySense[];
  translations_ru: string[];
  corpus_examples: string[];
  attribution: string;
};

type SenseRow = {
  sense_id: string;
  pos: string;
  sense_n: number;
  definition: string;
  examples: string[] | null;
  members: string[] | null;
  phonetic_us: string | null;
};

function posLabel(pos: string): string {
  return POS_LABEL[pos] || pos;
}

export async function fetchWordnetEntry(lemmaRaw: string): Promise<WordnetEntry> {
  const lemma = lemmaRaw.trim().toLowerCase();
  if (!lemma) throw new WordnetError("empty lemma");

  const memKey = memoryCacheKey(CACHE_SOURCE, lemma);
  const memHit = memoryCacheGet<WordnetEntry>(memKey);
  if (memHit) return memHit;

  let rows: SenseRow[];
  try {
    const result = await getPool().query(
      `SELECT
         s.id AS sense_id,
         e.pos,
         s.sense_n,
         syn.definition,
         syn.examples,
         syn.members,
         e.phonetic_us
       FROM wn_entry e
       JOIN wn_sense s ON s.entry_id = e.id
       JOIN wn_synset syn ON syn.id = s.synset_id
       WHERE e.lemma = $1
       ORDER BY e.pos, s.sense_n, s.id`,
      [lemma],
    );
    rows = result.rows as SenseRow[];
  } catch (e) {
    const msg = e instanceof Error ? e.message : String(e);
    if (/wn_entry|wn_sense|wn_synset/i.test(msg) && /does not exist/i.test(msg)) {
      throw new WordnetError(
        "wordnet tables missing — run migrate, then npm run seed:wordnet",
      );
    }
    throw e;
  }

  if (!rows.length) {
    throw new WordnetError(`no Wordnet entry for '${lemma}'`);
  }

  const senses: DictionarySense[] = [];
  let phonetic = "";
  for (const row of rows) {
    if (!phonetic && row.phonetic_us) phonetic = row.phonetic_us;
    const synonyms = (row.members || [])
      .map((m) => m.trim().toLowerCase())
      .filter((m) => m && m !== lemma);
    const sense: DictionarySense = {
      pos: posLabel(row.pos),
      definition: row.definition,
      examples: row.examples || [],
    };
    if (synonyms.length) {
      sense.labels = [
        {
          kind: "qualifier",
          text: `syn: ${synonyms.slice(0, 8).join(", ")}`,
        },
      ];
    }
    senses.push(sense);
  }

  const entry: WordnetEntry = {
    lemma,
    phonetic_us: phonetic,
    audio_us_url: "",
    senses,
    translations_ru: [],
    corpus_examples: [],
    attribution: ATTRIBUTION,
  };
  memoryCacheSet(memKey, entry);
  return entry;
}

export async function lookupWordnet(
  lemma: string,
): Promise<
  | { ok: true; data: DictionaryLookup }
  | { ok: false; error: string }
> {
  try {
    const entry = await fetchWordnetEntry(lemma);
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
      source: "wordnet",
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
