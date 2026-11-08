/**
 * Enrich lemma via Cambridge + Groq for browser AnkiConnect.
 * Port of scripts/anki/create_empty_note.py build_payload (--payload-only).
 */

import fs from "fs/promises";
import path from "path";
import {
  CambridgeError,
  downloadAudio,
  fetchEntry,
  formatDefinitions,
  formatExamples,
  formatTranslations,
  type CambridgeEntry,
} from "@/lib/cambridge";
import { ankiDeck } from "@/lib/env";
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
  source: "cambridge" | "cambridge+groq";
};

function ankiModelName() {
  return process.env.ANKI_MODEL_NAME || "English Vocab Enrich";
}

function safeMediaName(lemma: string) {
  const slug =
    lemma
      .trim()
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, "_")
      .replace(/^_|_$/g, "") || "word";
  return `cambridge_us_${slug}.mp3`;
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

async function enrich(
  lemma: string,
  opts: { context?: string; skipAi?: boolean },
): Promise<{
  entry: CambridgeEntry;
  definitions: string;
  examples: string;
  translation: string;
  cambridgeTranslation: string;
  aiGlosses: string[];
  aiError: string | null;
  contextTranslation: string;
}> {
  const entry = await fetchEntry(lemma);
  const definitions = formatDefinitions(entry.senses);
  const examples = formatExamples(entry.senses, entry.corpus_examples);
  const cambridgeTranslation = formatTranslations(entry.translations_ru);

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
    ? mergeTranslationWithAi(cambridgeTranslation, aiGlosses)
    : cambridgeTranslation;

  return {
    entry,
    definitions,
    examples,
    translation,
    cambridgeTranslation,
    aiGlosses,
    aiError,
    contextTranslation,
  };
}

export async function createCardPayload(opts: {
  lemma: string;
  context?: string;
  user?: string;
  contextAudioPath?: string;
  skipAi?: boolean;
}): Promise<
  | { ok: true; data: CardPayloadResult; raw: string }
  | { ok: false; error: string; raw: string }
> {
  try {
    const lemma = opts.lemma.trim().toLowerCase();
    if (!lemma) throw new Error("lemma is required");

    const enriched = await enrich(lemma, {
      context: opts.context || "",
      skipAi: opts.skipAi,
    });
    const { entry } = enriched;

    const usAudio = await downloadAudio(entry.audio_us_url);
    const usFilename = safeMediaName(lemma);
    const media: CardMediaFile[] = [
      {
        filename: usFilename,
        data: usAudio.toString("base64"),
        role: "sound",
      },
    ];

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
      Sound: `[sound:${usFilename}]`,
      Definitions: enriched.definitions,
      Examples: enriched.examples,
      Translation: enriched.translation,
      Context: contextHtml,
      ContextTranslation: enriched.contextTranslation,
      Image: "",
      Origin: "",
    };

    const data: CardPayloadResult = {
      ok: true,
      payload_only: true,
      created: false,
      note_id: null,
      lemma,
      user: opts.user || "admin",
      deck: ankiDeck(),
      model: ankiModelName(),
      fields,
      media,
      tags: ["english-vocab", "cambridge"],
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
      source:
        enriched.aiGlosses.length || enriched.contextTranslation
          ? "cambridge+groq"
          : "cambridge",
    };

    return { ok: true, data, raw: JSON.stringify(data) };
  } catch (e) {
    const error =
      e instanceof CambridgeError || e instanceof Error
        ? e.message
        : String(e);
    return { ok: false, error, raw: error };
  }
}
