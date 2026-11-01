import type { CefrLevel } from "./cefr";

export type UserRow = {
  id: number;
  username: string;
  base_level: CefrLevel;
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
};

export type CambridgeLookup = {
  ok: true;
  lemma: string;
  phonetic_us: string;
  audio_us_url: string;
  audio_us_base64: string;
  senses: CambridgeSense[];
  translations_ru: string[];
  definitions: string;
  examples: string;
  translation: string;
  source: "cambridge";
};

export type MediaAsset = {
  id: number;
  user_id: number;
  title: string;
  video_path: string;
  subtitle_path: string;
  created_at: string;
};

export type SyncEvent = {
  id: number;
  kind: string;
  status: string;
  detail: string | null;
  created_at: string;
};
