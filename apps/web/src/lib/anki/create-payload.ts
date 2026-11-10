/**
 * Enrich lemma via Cambridge or FreeDictionary for AnkiConnect.
 */

import {
  CambridgeError,
  downloadAudio,
  fetchEntry as fetchCambridgeEntry,
  formatDefinitions,
  formatExamples,
  formatTranslations,
  type CambridgeEntry,
} from "@/lib/cambridge";
import type { DictionarySource } from "@/lib/dictionary-source";
import {
  FreeDictionaryError,
  fetchFreeDictionaryEntry,
  type FreeDictionaryEntry,
} from "@/lib/freedictionary";
import {
  LearnersError,
  fetchLearnersEntry,
  type LearnersEntry,
} from "@/lib/learners";
import {
  WordnetError,
  fetchWordnetEntry,
  type WordnetEntry,
} from "@/lib/wordnet";
import { composeContext } from "@/lib/anki/translation";
import {
  ensureLemmaTranslationsRu,
  translateToRussian,
} from "@/lib/translate";

export type CardMediaFile = {
  filename: string;
  data: string;
  role: string;
};

export type CardPayloadResult = {
  ok: true;
  payload_only: true;
  created: false;
  note_id: null;
  lemma: string;
  user: string;
  deck: string;
  model: string;
  fields: Record<string, string>;
  media: CardMediaFile[];
  tags: string[];
  status: "learning";
  phonetic: string;
  audio_url: string;
  definitions: string;
  examples: string;
  translation: string;
  context_audio: string | null;
  source: DictionarySource;
};

export type CardPayloadTimings = {
  enrich_ms: number;
  dict_ms: number;
  audio_download_ms: number;
  context_audio_read_ms: number;
  total_ms: number;
};

type DictEntry =
  | CambridgeEntry
  | FreeDictionaryEntry
  | WordnetEntry
  | LearnersEntry;

function ankiModelName() {
  return process.env.ANKI_MODEL_NAME || "English Vocab Enrich";
}

function mediaPrefix(source: DictionarySource): string {
  switch (source) {
    case "cambridge":
      return "cambridge_us";
    case "wordnet":
      return "wn";
    case "learners":
      return "mw_learners";
    default:
      return "fd";
  }
}

function safeMediaName(lemma: string, source: DictionarySource) {
  const slug =
    lemma
      .trim()
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, "_")
      .replace(/^_|_$/g, "") || "word";
  return `${mediaPrefix(source)}_${slug}.mp3`;
}

function safeContextName(lemma: string, ext: string) {
  const slug =
    lemma
      .trim()
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, "_")
      .replace(/^_|_$/g, "") || "word";
  const suffix = ext.startsWith(".") ? ext.toLowerCase() : `.${ext.toLowerCase()}`;
  return `context_${slug}${suffix}`;
}

async function fetchEntry(
  lemma: string,
  source: DictionarySource,
  ignoredTags?: readonly string[],
): Promise<{ entry: DictEntry; source: DictionarySource }> {
  if (source === "freedictionary") {
    return {
      entry: await fetchFreeDictionaryEntry(lemma, { ignoredTags }),
      source,
    };
  }

  try {
    if (source === "cambridge") {
      return { entry: await fetchCambridgeEntry(lemma), source };
    }
    if (source === "learners") {
      return { entry: await fetchLearnersEntry(lemma), source };
    }
    return { entry: await fetchWordnetEntry(lemma), source };
  } catch (e) {
    // Missing API key / misconfig should not silently become FreeDictionary.
    if (e instanceof LearnersError && /API_KEY is not set/i.test(e.message)) {
      throw e;
    }
    // Preferred dict empty/unavailable → FreeDictionary.
    return {
      entry: await fetchFreeDictionaryEntry(lemma, { ignoredTags }),
      source: "freedictionary",
    };
  }
}

export async function createCardPayload(opts: {
  lemma: string;
  context?: string;
  /** Prefetched EN→RU for the context line (optional). */
  contextTranslation?: string;
  user?: string;
  deck: string;
  dictionarySource: DictionarySource;
  fdIgnoredTags?: readonly string[];
  /** Optional context clip bytes (from multipart or legacy base64). */
  contextAudio?: { buffer: Buffer; ext: string };
}): Promise<
  | {
      ok: true;
      data: CardPayloadResult;
      raw: string;
      timings: CardPayloadTimings;
    }
  | { ok: false; error: string; raw: string }
> {
  const totalStart = performance.now();
  const timings: CardPayloadTimings = {
    enrich_ms: 0,
    dict_ms: 0,
    audio_download_ms: 0,
    context_audio_read_ms: 0,
    total_ms: 0,
  };
  try {
    const lemma = opts.lemma.trim().toLowerCase();
    if (!lemma) throw new Error("lemma is required");

    const preferredSource = opts.dictionarySource;
    const enrichStart = performance.now();
    const dictStart = performance.now();
    const { entry, source: dictionarySource } = await fetchEntry(
      lemma,
      preferredSource,
      opts.fdIgnoredTags,
    );
    timings.dict_ms = Math.round(performance.now() - dictStart);

    const definitions = formatDefinitions(entry.senses);
    // FreeDictionary / Wordnet: examples live under each sense (like site lookup).
    // Cambridge: keep a separate corpus Examples block when present.
    const examples =
      dictionarySource === "cambridge"
        ? formatExamples([], entry.corpus_examples)
        : "";
    const translationsRu = await ensureLemmaTranslationsRu(
      lemma,
      entry.translations_ru,
    );
    const translation = formatTranslations(translationsRu);
    timings.enrich_ms = Math.round(performance.now() - enrichStart);

    const media: CardMediaFile[] = [];
    let usFilename = "";
    if (entry.audio_us_url) {
      const audioStart = performance.now();
      try {
        const usAudio = await downloadAudio(entry.audio_us_url);
        usFilename = safeMediaName(lemma, dictionarySource);
        media.push({
          filename: usFilename,
          data: usAudio.toString("base64"),
          role: "sound",
        });
      } catch {
        usFilename = "";
      }
      timings.audio_download_ms = Math.round(performance.now() - audioStart);
    }

    let contextFilename: string | null = null;
    if (opts.contextAudio?.buffer?.length) {
      const ctxStart = performance.now();
      const ext = opts.contextAudio.ext.replace(/^\./, "") || "webm";
      contextFilename = safeContextName(lemma, ext);
      media.push({
        filename: contextFilename,
        data: opts.contextAudio.buffer.toString("base64"),
        role: "context",
      });
      timings.context_audio_read_ms = Math.round(performance.now() - ctxStart);
    }

    const contextHtml =
      (opts.context || "").trim() || contextFilename
        ? composeContext(opts.context || "", contextFilename)
        : "";

    let contextTranslation = (opts.contextTranslation || "").trim();
    if (!contextTranslation && (opts.context || "").trim()) {
      const translated = await translateToRussian(opts.context || "");
      if (translated.ok) contextTranslation = translated.translation;
    }

    const fields: Record<string, string> = {
      Word: lemma,
      Phonetic: entry.phonetic_us,
      Sound: usFilename ? `[sound:${usFilename}]` : "",
      Definitions: definitions,
      Examples: examples,
      Translation: translation,
      Context: contextHtml,
      ContextTranslation: contextTranslation,
      Image: "",
      Origin: "",
    };

    const tagSource = dictionarySource;

    timings.total_ms = Math.round(performance.now() - totalStart);

    const data: CardPayloadResult = {
      ok: true,
      payload_only: true,
      created: false,
      note_id: null,
      lemma,
      user: opts.user || "admin",
      deck: opts.deck,
      model: ankiModelName(),
      fields,
      media,
      tags: ["english-vocab", tagSource],
      status: "learning",
      phonetic: entry.phonetic_us,
      audio_url: entry.audio_us_url,
      definitions,
      examples,
      translation,
      context_audio: contextFilename,
      source: dictionarySource,
    };

    return { ok: true, data, raw: JSON.stringify(data), timings };
  } catch (e) {
    const error =
      e instanceof CambridgeError ||
      e instanceof FreeDictionaryError ||
      e instanceof LearnersError ||
      e instanceof WordnetError ||
      e instanceof Error
        ? e.message
        : String(e);
    return { ok: false, error, raw: error };
  }
}
