/**
 * Cambridge Dictionary lookup (US IPA + audio + defs + RU).
 * Port of scripts/anki/cambridge.py + lookup_cambridge.py for Vercel
 * (no python3 in the serverless runtime).
 */

import {
  getDictionaryCache,
  setDictionaryCache,
} from "@/lib/db/dictionary-cache";
import {
  memoryCacheGet,
  memoryCacheKey,
  memoryCacheSet,
} from "@/lib/dict-memory-cache";
import { senseDisplay } from "@/lib/sense-format";
import type { CambridgeLookup, CambridgeSense } from "@/lib/types";

const CAMBRIDGE_ORIGIN = "https://dictionary.cambridge.org";
const USER_AGENT =
  "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) " +
  "AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36";

export class CambridgeError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "CambridgeError";
  }
}

type Sense = CambridgeSense;

export type CambridgeEntry = {
  lemma: string;
  phonetic_us: string;
  audio_us_url: string;
  senses: Sense[];
  translations_ru: string[];
  corpus_examples: string[];
};

async function httpGetBytes(url: string, timeoutMs = 25_000): Promise<Buffer> {
  let res: Response;
  try {
    res = await fetch(url, {
      headers: {
        "User-Agent": USER_AGENT,
        "Accept-Language": "en-US,en;q=0.9",
        Accept:
          "text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8",
      },
      signal: AbortSignal.timeout(timeoutMs),
    });
  } catch (e) {
    throw new CambridgeError(
      `Cambridge unreachable: ${e instanceof Error ? e.message : String(e)}`,
    );
  }
  if (!res.ok) {
    throw new CambridgeError(`Cambridge HTTP ${res.status} for ${url}`);
  }
  return Buffer.from(await res.arrayBuffer());
}

async function httpGet(url: string, timeoutMs = 25_000): Promise<string> {
  return (await httpGetBytes(url, timeoutMs)).toString("utf8");
}

export async function downloadAudio(url: string): Promise<Buffer> {
  const data = await httpGetBytes(url, 30_000);
  if (data.length < 500) {
    throw new CambridgeError(`audio too small (${data.length} bytes) from ${url}`);
  }
  return data;
}

function stripTags(html: string): string {
  let text = html.replace(/<[^>]+>/g, "");
  text = text
    .replace(/\u00a0/g, " ")
    .replace(/&nbsp;/g, " ")
    .replace(/&amp;/g, "&")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'");
  return text.replace(/\s+/g, " ").trim();
}

function extractBalancedSpanInners(html: string, openRe: RegExp): string[] {
  const out: string[] = [];
  const re = new RegExp(openRe.source, openRe.flags.includes("g") ? openRe.flags : `${openRe.flags}g`);
  let m: RegExpExecArray | null;
  while ((m = re.exec(html))) {
    const start = m.index + m[0].length;
    let i = start;
    let depth = 1;
    while (i < html.length && depth) {
      if (html.startsWith("<span", i)) {
        const gt = html.indexOf(">", i);
        if (gt < 0) break;
        i = gt + 1;
        depth += 1;
        continue;
      }
      if (html.startsWith("</span>", i)) {
        depth -= 1;
        if (depth === 0) {
          out.push(html.slice(start, i));
          break;
        }
        i += "</span>".length;
        continue;
      }
      i += 1;
    }
  }
  return out;
}

function extractBalancedIpa(htmlFrag: string): string {
  const inners = extractBalancedSpanInners(
    htmlFrag,
    /<span class="ipa[^"]*">/g,
  );
  if (!inners.length) return "";
  return `/${stripTags(inners[0]!)}/`;
}

function firstUsAudioAndIpa(html: string): { url: string; ipa: string } {
  const src = html.match(/src="(\/media\/english\/us_pron\/[^"]+\.mp3)"/);
  if (!src) throw new CambridgeError("no US audio found on Cambridge page");
  const url = CAMBRIDGE_ORIGIN + src[1];
  const srcIdx = html.indexOf(src[0]);
  let ipa = extractBalancedIpa(html.slice(srcIdx, srcIdx + 1200));
  if (!ipa) {
    const us = html.match(/<span class="us dpron-i[^"]*">/);
    if (us) {
      const usIdx = html.indexOf(us[0]);
      ipa = extractBalancedIpa(html.slice(usIdx, usIdx + 2000));
    }
  }
  return { url, ipa };
}

function parseSenses(
  html: string,
  maxSenses = 4,
  maxExamplesEach = 5,
): Sense[] {
  const senses: Sense[] = [];
  let body = html;
  const cald = html.match(
    /id="cald4[\s\S]*?(?=<div class="pr dictionary"|id="cacd-|$)/,
  );
  if (cald) body = cald[0];

  let entries = [
    ...body.matchAll(
      /<div class="pr entry-body__el">([\s\S]*?)(?=<div class="pr entry-body__el">|$)/g,
    ),
  ].map((m) => m[1]!);
  if (!entries.length) entries = [body];

  for (const entry of entries) {
    const posM = entry.match(/<span class="pos dpos"[^>]*>([^<]+)<\/span>/);
    const pos = (posM?.[1]?.trim().toLowerCase() ?? "").replace(/\.+$/, "");
    const blocks = entry.split(/<div class="def-block ddef_block[^"]*"/).slice(1);
    for (const block of blocks) {
      const defM = block.match(
        /<div class="def ddef_d[^"]*"[^>]*>([\s\S]*?)<\/div>/,
      );
      if (!defM) continue;
      const definition = stripTags(defM[1]!).replace(/:+$/, "");
      if (!definition) continue;
      const examples = extractBalancedSpanInners(
        block,
        /<span class="eg deg"[^>]*>/g,
      )
        .map(stripTags)
        .filter(Boolean)
        .slice(0, maxExamplesEach);
      senses.push({ pos, definition, examples });
      if (senses.length >= maxSenses) return senses;
    }
  }
  return senses;
}

function parseCorpusExamples(html: string, maxN = 15): string[] {
  const m = html.match(
    /id="dataset_examples"[\s\S]*?(?=<div class="dataset |$)/,
  );
  if (!m) return [];
  const out: string[] = [];
  for (const raw of extractBalancedSpanInners(m[0], /<span class="deg">/g)) {
    const t = stripTags(raw);
    if (t && !out.includes(t)) out.push(t);
    if (out.length >= maxN) break;
  }
  return out;
}

function parseRuTranslations(html: string, maxN = 4): string[] {
  const out: string[] = [];
  for (const raw of html.matchAll(
    /<span class="trans[^"]*"[^>]*>([\s\S]*?)<\/span>/g,
  )) {
    const t = stripTags(raw[1]!);
    if (t && !out.includes(t)) out.push(t);
    if (out.length >= maxN) break;
  }
  return out;
}

function posLabel(pos: string): string {
  const aliases: Record<string, string> = {
    v: "verb",
    n: "noun",
    adj: "adjective",
    adv: "adverb",
    prep: "preposition",
    conj: "conjunction",
    pron: "pronoun",
    excl: "exclamation",
    exclam: "exclamation",
  };
  const key = (pos || "").trim().toLowerCase().replace(/\.+$/, "");
  if (!key) return "";
  return aliases[key] || key;
}

function esc(text: string): string {
  return text
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

export function formatDefinitions(
  senses: Sense[],
  maxExamplesEach = 2,
): string {
  if (!senses.length) return "";
  // Match FreeDictionary lookup: POS groups → tags above gloss → numbered
  // gloss → tree-stem examples (same elements as DefinitionList in word-token).
  const groups: {
    tag: string;
    defs: Array<{
      labels: Array<{ kind: string; text: string }>;
      text: string;
      crossRef: boolean;
      examples: string[];
    }>;
  }[] = [];
  for (const s of senses) {
    const tag = posLabel(s.pos);
    if (!s.definition.trim()) continue;
    const { labels, text, crossRef } = senseDisplay(s);
    if (!text) continue;
    const examples = (s.examples || [])
      .map((eg) => eg.trim())
      .filter(Boolean)
      .slice(0, maxExamplesEach);
    const last = groups[groups.length - 1];
    const item = { labels, text, crossRef, examples };
    if (last && last.tag === tag) last.defs.push(item);
    else groups.push({ tag, defs: [item] });
  }
  if (!groups.length) return "";

  const parts = ['<div class="sense-list">'];
  for (const { tag, defs } of groups) {
    parts.push('<div class="sense-group">');
    if (tag) parts.push(`<div class="pos-tag">${esc(tag)}</div>`);
    parts.push('<ol class="sense-ol">');
    defs.forEach((d, i) => {
      const n = i + 1;
      const tagsHtml = d.labels.length
        ? `<div class="sense-tags">${d.labels
            .map((l, li) => {
              const sep =
                li > 0 ? '<span class="sense-tag-sep"> · </span>' : "";
              return `${sep}<span class="sense-tag">${esc(l.text)}</span>`;
            })
            .join("")}</div>`
        : "";
      const glossClass = d.crossRef
        ? "sense-gloss sense-gloss--xref"
        : "sense-gloss";
      const examplesHtml = d.examples.length
        ? `<ul class="sense-examples">${d.examples
            .map((eg, ei) => {
              const last = ei === d.examples.length - 1;
              return `<li${last ? ' class="is-last"' : ""}><span class="ex-stem" aria-hidden="true"></span><span class="ex-branch" aria-hidden="true"></span><p class="ex-text">${esc(eg)}</p></li>`;
            })
            .join("")}</ul>`
        : "";
      parts.push(
        `<li>${tagsHtml}<p class="${glossClass}"><span class="sense-num">${n}.</span>${esc(d.text)}</p>${examplesHtml}</li>`,
      );
    });
    parts.push("</ol>", "</div>");
  }
  parts.push("</div>");
  return parts.join("");
}

function collectExamples(
  senses: Sense[],
  corpus: string[] | null | undefined,
  maxTotal = 20,
): string[] {
  const seen = new Set<string>();
  const items: string[] = [];
  const add = (eg: string) => {
    eg = eg.trim();
    if (!eg) return false;
    const key = eg.toLowerCase();
    if (seen.has(key)) return false;
    seen.add(key);
    items.push(eg);
    return items.length >= maxTotal;
  };
  for (const s of senses) {
    for (const eg of s.examples) {
      if (add(eg)) return items;
    }
  }
  for (const eg of corpus || []) {
    if (add(eg)) return items;
  }
  return items;
}

export function formatExamples(
  senses: Sense[],
  corpus?: string[] | null,
  visible = 3,
  maxTotal = 20,
): string {
  const examples = collectExamples(senses, corpus, maxTotal);
  if (!examples.length) return "";
  const ul = (chunk: string[]) =>
    `<ul class="example-list">${chunk.map((eg) => `<li>${esc(eg)}</li>`).join("")}</ul>`;
  const head = examples.slice(0, visible);
  const rest = examples.slice(visible);
  const parts = [ul(head)];
  if (rest.length) {
    parts.push(
      '<button type="button" id="show-more-examples" class="show-btn">Show more</button>',
    );
    parts.push(
      `<div id="more-examples" class="more-examples" hidden>${ul(rest)}</div>`,
    );
  }
  return parts.join("");
}

export function formatTranslations(translations: string[]): string {
  const cleaned = translations.map((t) => t.trim()).filter(Boolean);
  if (!cleaned.length) return "";
  // Match site lookup: plain comma-separated glosses (not a bullet list).
  return esc(cleaned.join(", "));
}

const CAMBRIDGE_CACHE_SOURCE = "cambridge";

export async function fetchEntry(lemmaRaw: string): Promise<CambridgeEntry> {
  const lemma = lemmaRaw.trim().toLowerCase();
  if (!lemma) throw new CambridgeError("empty lemma");

  const memKey = memoryCacheKey(CAMBRIDGE_CACHE_SOURCE, lemma);
  const memHit = memoryCacheGet<CambridgeEntry>(memKey);
  if (memHit) return memHit;

  const cached = await getDictionaryCache(CAMBRIDGE_CACHE_SOURCE, lemma);
  if (cached && typeof cached === "object") {
    const entry = cached as CambridgeEntry;
    memoryCacheSet(memKey, entry);
    return entry;
  }

  const slug = encodeURIComponent(lemma);
  const enHtml = await httpGet(
    `${CAMBRIDGE_ORIGIN}/dictionary/english/${slug}`,
  );
  if (!enHtml.includes("dpos-h") && !enHtml.includes("def ddef_d")) {
    throw new CambridgeError(`no Cambridge entry for '${lemma}'`);
  }

  const { url: audioUrl, ipa: phonetic } = firstUsAudioAndIpa(enHtml);
  const senses = parseSenses(enHtml);
  if (!senses.length) {
    throw new CambridgeError(`no definitions for '${lemma}'`);
  }
  const corpusExamples = parseCorpusExamples(enHtml);

  let translations: string[] = [];
  try {
    const ruHtml = await httpGet(
      `${CAMBRIDGE_ORIGIN}/dictionary/english-russian/${slug}`,
    );
    translations = parseRuTranslations(ruHtml);
  } catch (e) {
    if (!(e instanceof CambridgeError)) throw e;
    translations = [];
  }

  const entry: CambridgeEntry = {
    lemma,
    phonetic_us: phonetic,
    audio_us_url: audioUrl,
    senses,
    translations_ru: translations,
    corpus_examples: corpusExamples,
  };
  memoryCacheSet(memKey, entry);
  await setDictionaryCache(CAMBRIDGE_CACHE_SOURCE, lemma, entry);
  return entry;
}

export async function lookupCambridge(
  lemma: string,
  opts: { includeAudio?: boolean } = {},
): Promise<
  | { ok: true; data: CambridgeLookup }
  | { ok: false; error: string }
> {
  try {
    const entry = await fetchEntry(lemma);
    let audioB64 = "";
    if (opts.includeAudio && entry.audio_us_url) {
      try {
        audioB64 = (await downloadAudio(entry.audio_us_url)).toString("base64");
      } catch {
        audioB64 = "";
      }
    }

    const data: CambridgeLookup = {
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
      source: "cambridge",
    };
    return { ok: true, data };
  } catch (e) {
    return {
      ok: false,
      error: e instanceof Error ? e.message : String(e),
    };
  }
}
