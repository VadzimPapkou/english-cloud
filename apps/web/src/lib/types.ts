import type { AppLocale } from "@/i18n/config";
import type { CefrLevel } from "./cefr";
import type { DictionarySource } from "./dictionary-source";
import type { SenseLabel } from "./sense-format";

export type UserRow = {
  id: number;
  username: string;
  base_level: CefrLevel;
  anki_deck: string | null;
  anki_dictionary_source: DictionarySource;
  /** FreeDictionary sense/translation tags to hide in lookup + cards. */
  fd_ignored_tags: string[];
  /** Chrome / UI language (en | ru). */
  ui_locale: AppLocale;
  created_at: string;
};

export type UserWordStatus = "ignored" | "learning" | "known";

export type WordHighlight =
  | "auto-familiar"
  | "learning"
  | "known"
  | "ignored"
  | "unknown"
  | "neutral";

export type LookupResult = {
  lemma: string;
  cefr: string | null;
  status: UserWordStatus | null;
  anki_note_id: number | null;
  anki_interval: number | null;
  highlight: WordHighlight;
};

export type CambridgeSense = {
  pos: string;
  definition: string;
  examples: string[];
  /** Primary field label when present (anatomy, law, …). */
  domain?: string;
  /** Parsed + API labels: grammar / register / domain / qualifier. */
  labels?: SenseLabel[];
  /** Nesting depth from FreeDictionary subsenses (0 = top). */
  depth?: number;
};

/** Shared sense shape for Cambridge / FreeDictionary enrichment. */
export type DictionarySense = CambridgeSense;

export type DictionaryLookup = {
  ok: true;
  lemma: string;
  phonetic_us: string;
  audio_us_url: string;
  audio_us_base64: string;
  senses: DictionarySense[];
  translations_ru: string[];
  definitions: string;
  examples: string;
  translation: string;
  source: DictionarySource;
  attribution?: string | null;
};

/** @deprecated Prefer DictionaryLookup */
export type CambridgeLookup = DictionaryLookup & { source: "cambridge" };

export type SyncEvent = {
  id: number;
  kind: string;
  status: string;
  detail: string | null;
  created_at: string;
};
