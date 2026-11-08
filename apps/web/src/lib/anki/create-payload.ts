/**
 * Enrich lemma via Cambridge or FreeDictionary (+ optional Groq) for AnkiConnect.
 */

import fs from "fs/promises";
import path from "path";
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
import { GroqError, translateSentence, translateSenses } from "@/lib/groq";
import {
  composeContext,
  mergeTranslationWithAi,
} from "@/lib/anki/translation";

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
  translation_ai: string[] | null;
  context_translation: string | null;
  ai_error: string | null;
  context_audio: string | null;
  source: DictionarySource | `${DictionarySource}+groq`;
};

type DictEntry = CambridgeEntry | FreeDictionaryEntry;

function ankiModelName() {
  return process.env.ANKI_MODEL_NAME || "English Vocab Enrich";
}

function safeMediaName(lemma: string, source: DictionarySource) {
  const slug =
    lemma
      .trim()
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, "_")
      .replace(/^_|_$/g, "") || "word";
  const prefix = source === "cambridge" ? "cambridge_us" : "fd";
  return `${prefix}_${slug}.mp3`;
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
): Promise<DictEntry> {
  if (source === "cambridge") return fetchCambridgeEntry(lemma);
  return fetchFreeDictionaryEntry(lemma, { ignoredTags });
}

async function enrich(
  lemma: string,
  opts: {
    context?: string;
    skipAi?: boolean;
    dictionarySource: DictionarySource;
    fdIgnoredTags?: readonly string[];
  },
): Promise<{
  entry: DictEntry;
  definitions: string;
  examples: string;
  translation: string;
  baseTranslation: string;
  aiGlosses: string[];
  aiError: string | null;
  contextTranslation: string;
}> {
  const entry = await fetchEntry(
    lemma,
    opts.dictionarySource,
    opts.fdIgnoredTags,
  );
  const definitions = formatDefinitions(entry.senses);
  const examples = formatExamples(entry.senses, entry.corpus_examples);
  const baseTranslation = formatTranslations(entry.translations_ru);

  let aiGlosses: string[] = [];
  let aiError: string | null = null;
  let contextTranslation = "";

  if (!opts.skipAi) {
    try {
      aiGlosses = await translateSenses(lemma, entry.senses, {
        context: opts.context || "",
      });
    } catch (e) {
      if (e instanceof GroqError) aiError = e.message;
      else throw e;
    }
    if ((opts.context || "").trim()) {
      try {
        contextTranslation = await translateSentence(opts.context || "");
      } catch (e) {
        if (e instanceof GroqError) {
          aiError = aiError ? `${aiError}; sentence: ${e.message}` : e.message;
        } else {
          throw e;
        }
      }
    }
  }

  const translation = aiGlosses.length
    ? mergeTranslationWithAi(baseTranslation, aiGlosses)
    : baseTranslation;

  return {
    entry,
    definitions,
    examples,
    translation,
    baseTranslation,
    aiGlosses,
    aiError,
    contextTranslation,
  };
}

export async function createCardPayload(opts: {
  lemma: string;
  context?: string;
  user?: string;
  deck: string;
  dictionarySource: DictionarySource;
  fdIgnoredTags?: readonly string[];
  contextAudioPath?: string;
  skipAi?: boolean;
}): Promise<
  | { ok: true; data: CardPayloadResult; raw: string }
  | { ok: false; error: string; raw: string }
> {
  try {
    const lemma = opts.lemma.trim().toLowerCase();
    if (!lemma) throw new Error("lemma is required");

    const dictionarySource = opts.dictionarySource;
    const enriched = await enrich(lemma, {
      context: opts.context || "",
      skipAi: opts.skipAi,
      dictionarySource,
      fdIgnoredTags: opts.fdIgnoredTags,
    });
    const { entry } = enriched;

    const media: CardMediaFile[] = [];
    let usFilename = "";
    if (entry.audio_us_url) {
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
    }

    let contextFilename: string | null = null;
    if (opts.contextAudioPath) {
      const audioPath = opts.contextAudioPath;
      let buf: Buffer;
      try {
        buf = await fs.readFile(audioPath);
      } catch {
        throw new Error(`context audio not found: ${audioPath}`);
      }
      const ext = path.extname(audioPath).toLowerCase() || ".wav";
      contextFilename = safeContextName(lemma, ext);
      media.push({
        filename: contextFilename,
        data: buf.toString("base64"),
        role: "context",
      });
    }

    const contextHtml =
      (opts.context || "").trim() || contextFilename
        ? composeContext(opts.context || "", contextFilename)
        : "";

    const fields: Record<string, string> = {
      Word: lemma,
      Phonetic: entry.phonetic_us,
      Sound: usFilename ? `[sound:${usFilename}]` : "",
      Definitions: enriched.definitions,
      Examples: enriched.examples,
      Translation: enriched.translation,
      Context: contextHtml,
      ContextTranslation: enriched.contextTranslation,
      Image: "",
      Origin: "",
    };

    const tagSource =
      dictionarySource === "cambridge" ? "cambridge" : "freedictionary";
    const usedAi = Boolean(
      enriched.aiGlosses.length || enriched.contextTranslation,
    );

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
      definitions: enriched.definitions,
      examples: enriched.examples,
      translation: enriched.translation,
      translation_ai: enriched.aiGlosses.length ? enriched.aiGlosses : null,
      context_translation: enriched.contextTranslation || null,
      ai_error: enriched.aiError,
      context_audio: contextFilename,
      source: usedAi ? `${dictionarySource}+groq` : dictionarySource,
    };

    return { ok: true, data, raw: JSON.stringify(data) };
  } catch (e) {
    const error =
      e instanceof CambridgeError ||
      e instanceof FreeDictionaryError ||
      e instanceof Error
        ? e.message
        : String(e);
    return { ok: false, error, raw: error };
  }
}
