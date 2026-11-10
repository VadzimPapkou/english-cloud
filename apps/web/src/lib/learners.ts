/**
 * Merriam-Webster Learner's Dictionary API lookup with permanent Postgres cache.
 * https://dictionaryapi.com/products/api-learners-dictionary
 */

import {
  downloadAudio,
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
import type { SenseLabel } from "@/lib/sense-format";
import type { DictionaryLookup, DictionarySense } from "@/lib/types";

const API_ORIGIN = "https://www.dictionaryapi.com/api/v3/references/learners/json";
const AUDIO_ORIGIN = "https://media.merriam-webster.com/audio/prons/en/us/mp3";
const CACHE_SOURCE = "learners";
const USER_AGENT = "english-cloud/1.0 (+https://github.com/vadim)";
const MAX_SENSES = 14;
const MAX_EXAMPLES_EACH = 3;

export class LearnersError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "LearnersError";
  }
}

export type LearnersEntry = {
  lemma: string;
  phonetic_us: string;
  audio_us_url: string;
  senses: DictionarySense[];
  translations_ru: string[];
  corpus_examples: string[];
  attribution: string;
};

type MwPron = {
  ipa?: string;
  mw?: string;
  sound?: { audio?: string };
};

type MwVis = { t?: string };

type MwDtItem =
  | ["text", string]
  | ["vis", MwVis[]]
  | ["wsgram", string]
  | ["uns", unknown]
  | ["snote", unknown]
  | [string, unknown];

type MwSenseBody = {
  sn?: string;
  dt?: MwDtItem[];
  sls?: string[];
  sgram?: string;
  sdsense?: { sd?: string; dt?: MwDtItem[]; sls?: string[]; sgram?: string };
};

type MwSseqNode = [string, MwSenseBody | { sense?: MwSenseBody } | unknown];

type MwDef = {
  sseq?: MwSseqNode[][];
  vd?: string;
  sls?: string[];
};

type MwDro = {
  drp?: string;
  def?: MwDef[];
  fl?: string;
  sls?: string[];
};

type MwEntry = {
  meta?: {
    id?: string;
    stems?: string[];
    offensive?: boolean;
  };
  hwi?: {
    hw?: string;
    prs?: MwPron[];
  };
  fl?: string;
  def?: MwDef[];
  dros?: MwDro[];
  shortdef?: string[];
};

function apiKey(): string {
  const key =
    process.env.MW_LEARNERS_API_KEY?.trim() ||
    process.env.MERRIAM_WEBSTER_LEARNERS_API_KEY?.trim() ||
    "";
  if (!key) {
    throw new LearnersError(
      "MW_LEARNERS_API_KEY is not set (Merriam-Webster Learner's Dictionary)",
    );
  }
  return key;
}

/** Strip MW running-text tokens to plain text for UI / Anki. */
export function stripMwMarkup(raw: string): string {
  let s = String(raw || "");
  // Cross-ref: {sx|headword|homograph|sense} / {dxt|…} → headword
  s = s.replace(
    /\{(?:sx|dxt|et_link|mat)\|([^}|]*)\|[^}]*\}/g,
    "$1",
  );
  // {a_link|word} or {d_link|display|target}
  s = s.replace(/\{(?:a_link|i_link)\|([^}|]+)\}/g, "$1");
  s = s.replace(/\{d_link\|([^}|]*)\|[^}]*\}/g, "$1");
  // Paired tokens: keep inner text ({it}…{/it}, {phrase}…{/phrase}, …)
  for (let i = 0; i < 6; i++) {
    const next = s.replace(/\{([a-z0-9_]+)\}([\s\S]*?)\{\/\1\}/gi, "$2");
    if (next === s) break;
    s = next;
  }
  // Self-closing / punctuation tokens
  s = s
    .replace(/\{bc\}/g, "")
    .replace(/\{ldquo\}/g, "\u201C")
    .replace(/\{rdquo\}/g, "\u201D")
    .replace(/\{p_br\}/g, " ")
    .replace(/\{ds\}/g, "")
    .replace(/\{\/?[a-z0-9_]+\}/gi, "");
  // Editorial glosses like [=an apple that…]
  s = s.replace(/\[=([^\]]*)\]/g, "($1)");
  return s.replace(/\s+/g, " ").trim();
}

function audioSubdir(audio: string): string {
  if (audio.startsWith("bix")) return "bix";
  if (audio.startsWith("gg")) return "gg";
  const first = audio[0] || "";
  if (!first || /[^a-z]/i.test(first)) return "number";
  return first.toLowerCase();
}

export function buildMwAudioUrl(audio: string): string {
  const base = audio.trim();
  if (!base) return "";
  return `${AUDIO_ORIGIN}/${audioSubdir(base)}/${encodeURIComponent(base)}.mp3`;
}

function cleanHw(hw: string): string {
  return hw.replace(/\*/g, "").replace(/\s+/g, " ").trim().toLowerCase();
}

function mapWsgram(raw: string): SenseLabel | null {
  const key = raw.replace(/\s+/g, " ").trim().toLowerCase();
  if (!key) return null;
  const map: Record<string, string> = {
    count: "countable",
    noncount: "uncountable",
    "count noun": "countable",
    "noncount noun": "uncountable",
    "[+ obj]": "transitive",
    "[no obj]": "intransitive",
    "[+ obj or no obj]": "ambitransitive",
  };
  return { kind: "grammar", text: map[key] || key };
}

function labelFromSls(sl: string): SenseLabel {
  const text = sl.replace(/\s+/g, " ").trim();
  const lower = text.toLowerCase();
  if (
    /informal|formal|slang|literary|humorous|offensive|disapproving|old-fashioned|dated|figurative/.test(
      lower,
    )
  ) {
    return { kind: "register", text };
  }
  if (/us|uk|brit|american|canadian|australian|chiefly/.test(lower)) {
    return { kind: "qualifier", text };
  }
  return { kind: "domain", text };
}

function extractDtText(dt: MwDtItem[] | undefined): {
  definition: string;
  examples: string[];
  labels: SenseLabel[];
} {
  const labels: SenseLabel[] = [];
  const examples: string[] = [];
  const texts: string[] = [];

  for (const item of dt || []) {
    if (!Array.isArray(item) || item.length < 2) continue;
    const [kind, value] = item;
    if (kind === "text" && typeof value === "string") {
      const cleaned = stripMwMarkup(value);
      if (cleaned) texts.push(cleaned);
      continue;
    }
    if (kind === "wsgram" && typeof value === "string") {
      const label = mapWsgram(value);
      if (label) labels.push(label);
      continue;
    }
    if (kind === "vis" && Array.isArray(value)) {
      for (const vi of value) {
        const eg = stripMwMarkup(String(vi?.t || ""));
        if (eg) examples.push(eg);
      }
    }
  }

  return {
    definition: texts.join(" ").replace(/\s+/g, " ").trim(),
    examples: examples.slice(0, MAX_EXAMPLES_EACH),
    labels,
  };
}

function pushSense(
  out: DictionarySense[],
  pos: string,
  body: MwSenseBody | undefined,
  depth: number,
) {
  if (!body || out.length >= MAX_SENSES) return;

  const labels: SenseLabel[] = [];
  for (const sl of body.sls || []) labels.push(labelFromSls(sl));
  if (body.sgram) {
    const g = mapWsgram(body.sgram);
    if (g) labels.push(g);
  }

  const extracted = extractDtText(body.dt);
  for (const l of extracted.labels) labels.push(l);

  const definition = extracted.definition;
  if (definition) {
    const domain = labels.find((l) => l.kind === "domain")?.text;
    out.push({
      pos,
      definition,
      examples: extracted.examples,
      labels: labels.length ? labels : undefined,
      depth,
      ...(domain ? { domain } : {}),
    });
  }

  if (body.sdsense?.dt) {
    const sdLabels: SenseLabel[] = [];
    for (const sl of body.sdsense.sls || []) sdLabels.push(labelFromSls(sl));
    if (body.sdsense.sgram) {
      const g = mapWsgram(body.sdsense.sgram);
      if (g) sdLabels.push(g);
    }
    if (body.sdsense.sd) {
      sdLabels.push({ kind: "qualifier", text: body.sdsense.sd });
    }
    const sd = extractDtText(body.sdsense.dt);
    for (const l of sd.labels) sdLabels.push(l);
    if (sd.definition && out.length < MAX_SENSES) {
      const domain = sdLabels.find((l) => l.kind === "domain")?.text;
      out.push({
        pos,
        definition: sd.definition,
        examples: sd.examples,
        labels: sdLabels.length ? sdLabels : undefined,
        depth: depth + 1,
        ...(domain ? { domain } : {}),
      });
    }
  }
}

function walkSseq(
  sseq: MwSseqNode[][] | undefined,
  pos: string,
  out: DictionarySense[],
  depth = 0,
) {
  if (!sseq?.length || out.length >= MAX_SENSES) return;
  for (const group of sseq) {
    for (const node of group) {
      if (!Array.isArray(node) || node.length < 2) continue;
      const [kind, payload] = node;
      if (kind === "sense" || kind === "sen") {
        pushSense(out, pos, payload as MwSenseBody, depth);
        continue;
      }
      if (kind === "bs" && payload && typeof payload === "object") {
        const nested = payload as { sense?: MwSenseBody };
        pushSense(out, pos, nested.sense, depth);
        continue;
      }
      if (kind === "pseq" && Array.isArray(payload)) {
        walkSseq(payload as MwSseqNode[][], pos, out, depth + 1);
      }
    }
  }
}

function collectFromDefs(
  defs: MwDef[] | undefined,
  pos: string,
  out: DictionarySense[],
) {
  for (const def of defs || []) {
    const basePos = pos;
    walkSseq(def.sseq, basePos, out);
  }
}

function firstPron(entry: MwEntry): { ipa: string; audioUrl: string } {
  const prs = entry.hwi?.prs || [];
  for (const p of prs) {
    const ipaRaw = (p.ipa || "").trim();
    const audio = (p.sound?.audio || "").trim();
    const ipa = ipaRaw
      ? ipaRaw.startsWith("/")
        ? ipaRaw
        : `/${ipaRaw}/`
      : "";
    const audioUrl = audio ? buildMwAudioUrl(audio) : "";
    if (ipa || audioUrl) return { ipa, audioUrl };
  }
  // Fallback: MW-format pronunciation when IPA missing
  for (const p of prs) {
    const mw = (p.mw || "").trim();
    if (mw) {
      return {
        ipa: `\\${mw}\\`,
        audioUrl: p.sound?.audio ? buildMwAudioUrl(p.sound.audio) : "",
      };
    }
  }
  return { ipa: "", audioUrl: "" };
}

function isMwEntry(value: unknown): value is MwEntry {
  return Boolean(value && typeof value === "object" && "meta" in value);
}

/** meta.id is often "bat:1"; stems are lowercase headwords / inflections. */
function entryMatchesLemma(entry: MwEntry, lemma: string): boolean {
  const id = (entry.meta?.id || "").split(":")[0]?.trim().toLowerCase() || "";
  if (id === lemma) return true;
  const hw = cleanHw(entry.hwi?.hw || "");
  if (hw === lemma) return true;
  const stems = (entry.meta?.stems || []).map((s) =>
    String(s || "")
      .trim()
      .toLowerCase(),
  );
  return stems.includes(lemma);
}

function rankEntry(entry: MwEntry, lemma: string): number {
  const id = (entry.meta?.id || "").split(":")[0]?.trim().toLowerCase() || "";
  if (id === lemma) return 0;
  if (cleanHw(entry.hwi?.hw || "") === lemma) return 1;
  return 2;
}

export function parseLearnersPayload(
  lemma: string,
  payload: unknown,
): LearnersEntry {
  if (!Array.isArray(payload) || !payload.length) {
    throw new LearnersError(`no Learners entry for '${lemma}'`);
  }
  if (typeof payload[0] === "string") {
    throw new LearnersError(`no Learners entry for '${lemma}'`);
  }

  const allEntries = payload.filter(isMwEntry);
  if (!allEntries.length) {
    throw new LearnersError(`no Learners entry for '${lemma}'`);
  }

  const matched = allEntries.filter((e) => entryMatchesLemma(e, lemma));
  const entries = (matched.length ? matched : allEntries).sort(
    (a, b) => rankEntry(a, lemma) - rankEntry(b, lemma),
  );

  const senses: DictionarySense[] = [];
  let phonetic = "";
  let audioUrl = "";

  for (const entry of entries) {
    if (!phonetic || !audioUrl) {
      const pron = firstPron(entry);
      if (!phonetic && pron.ipa) phonetic = pron.ipa;
      if (!audioUrl && pron.audioUrl) audioUrl = pron.audioUrl;
    }

    const pos = (entry.fl || "").trim().toLowerCase() || "unknown";
    collectFromDefs(entry.def, pos, senses);

    for (const dro of entry.dros || []) {
      if (senses.length >= MAX_SENSES) break;
      const phrase = (dro.drp || "").replace(/\s+/g, " ").trim();
      const droPos = (dro.fl || "phrase").trim().toLowerCase();
      const before = senses.length;
      collectFromDefs(dro.def, droPos, senses);
      // If DRO had no nested defs, still surface the phrase headword via shortdef-less skip
      if (senses.length === before && phrase) {
        // Prefer first sense text from nested; otherwise skip empty run-ons
        continue;
      }
      // Tag first new sense with the run-on phrase when useful
      if (phrase && senses.length > before) {
        const first = senses[before]!;
        const labels = [...(first.labels || [])];
        if (!labels.some((l) => l.text === phrase)) {
          labels.unshift({ kind: "qualifier", text: phrase });
        }
        first.labels = labels;
      }
    }
  }

  if (!senses.length) {
    // Last resort: meta/app shortdef or entry.shortdef
    for (const entry of entries) {
      for (const sd of entry.shortdef || []) {
        const definition = stripMwMarkup(sd);
        if (!definition) continue;
        senses.push({
          pos: (entry.fl || "").trim().toLowerCase() || "unknown",
          definition,
          examples: [],
        });
        if (senses.length >= MAX_SENSES) break;
      }
      if (senses.length) break;
    }
  }

  if (!senses.length) {
    throw new LearnersError(`no definitions for '${lemma}'`);
  }

  const attribution = `Merriam-Webster's Learner's Dictionary · https://www.merriam-webster.com/dictionary/${encodeURIComponent(lemma)}`;

  return {
    lemma,
    phonetic_us: phonetic,
    audio_us_url: audioUrl,
    senses,
    translations_ru: [],
    corpus_examples: [],
    attribution,
  };
}

async function fetchRemote(lemma: string): Promise<unknown> {
  const key = apiKey();
  const url = `${API_ORIGIN}/${encodeURIComponent(lemma)}?key=${encodeURIComponent(key)}`;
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
    throw new LearnersError(
      `Learners API unreachable: ${e instanceof Error ? e.message : String(e)}`,
    );
  }

  if (res.status === 404) {
    throw new LearnersError(`no Learners entry for '${lemma}'`);
  }
  if (!res.ok) {
    throw new LearnersError(`Learners API HTTP ${res.status} for ${lemma}`);
  }

  return res.json();
}

export async function fetchLearnersEntry(
  lemmaRaw: string,
): Promise<LearnersEntry> {
  const lemma = lemmaRaw.trim().toLowerCase();
  if (!lemma) throw new LearnersError("empty lemma");

  const memKey = memoryCacheKey(CACHE_SOURCE, lemma);
  const memHit = memoryCacheGet<LearnersEntry>(memKey);
  if (memHit) return memHit;

  const cached = await getDictionaryCache(CACHE_SOURCE, lemma);
  if (cached != null) {
    const entry = parseLearnersPayload(lemma, cached);
    memoryCacheSet(memKey, entry);
    return entry;
  }

  const payload = await fetchRemote(lemma);
  // Cache both real entries and suggestion lists (negative / redirect hints)
  await setDictionaryCache(CACHE_SOURCE, lemma, payload);
  const entry = parseLearnersPayload(lemma, payload);
  memoryCacheSet(memKey, entry);
  return entry;
}

export async function lookupLearners(
  lemma: string,
  opts: { includeAudio?: boolean } = {},
): Promise<
  | { ok: true; data: DictionaryLookup }
  | { ok: false; error: string }
> {
  try {
    const entry = await fetchLearnersEntry(lemma);
    let audioB64 = "";
    if (opts.includeAudio && entry.audio_us_url) {
      try {
        audioB64 = (await downloadAudio(entry.audio_us_url)).toString("base64");
      } catch {
        audioB64 = "";
      }
    }

    const data: DictionaryLookup = {
      ok: true,
      lemma: entry.lemma,
      phonetic_us: entry.phonetic_us,
      audio_us_url: entry.audio_us_url,
      audio_us_base64: audioB64,
      senses: entry.senses,
      translations_ru: entry.translations_ru,
      definitions: formatDefinitions(entry.senses),
      examples: formatExamples(entry.senses, entry.corpus_examples),
      translation: formatTranslations(entry.translations_ru),
      source: "learners",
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
