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

export type DictionarySense = {
  pos: string;
  definition: string;
  examples: string[];
  domain?: string;
  depth?: number;
};

export type DictionaryLookup = {
  ok: true;
  lemma: string;
  phonetic_us: string;
  senses: DictionarySense[];
  translations_ru: string[];
  definitions: string;
  examples: string;
  translation: string;
  source: string;
};

export type EnglishCloudSettings = {
  apiBaseUrl: string;
  showAllHighlights: boolean;
  enabled: boolean;
};

export const DEFAULT_SETTINGS: EnglishCloudSettings = {
  apiBaseUrl: "http://localhost:3000",
  showAllHighlights: false,
  enabled: true,
};

export const HL_CLASSES: Record<WordHighlight, string> = {
  "auto-familiar": "hl-auto-familiar",
  learning: "hl-learning",
  known: "hl-known",
  ignored: "hl-ignored",
  unknown: "hl-unknown",
  neutral: "hl-neutral",
};

export const STRONG_HIGHLIGHTS: WordHighlight[] = ["unknown", "learning"];

export const WORD_CLASS = "ec-word";
export const LEMMA_ATTR = "data-ec-lemma";
export const SURFACE_ATTR = "data-ec-surface";
