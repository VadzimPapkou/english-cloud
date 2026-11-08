/**
 * RU glosses + sentence translation via Groq Chat Completions.
 * Port of scripts/anki/groq_translate.py
 */

import type { CambridgeSense } from "@/lib/types";

const GROQ_URL = "https://api.groq.com/openai/v1/chat/completions";
const DEFAULT_MODEL = "llama-3.3-70b-versatile";
const FENCE_RE = /^```(?:json)?\s*|\s*```$/gim;

export class GroqError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "GroqError";
  }
}

function model() {
  return (process.env.GROQ_MODEL || DEFAULT_MODEL).trim();
}

function apiKey() {
  const key = (process.env.GROQ_API_KEY || "").trim();
  if (!key) throw new GroqError("GROQ_API_KEY is not set");
  return key;
}

function buildUserPrompt(
  lemma: string,
  senses: CambridgeSense[],
  context = "",
): string {
  const lines = [
    `Lemma: ${lemma}`,
    "Cambridge senses (translate each into a short Russian gloss):",
  ];
  for (let i = 0; i < senses.length; i++) {
    const s = senses[i]!;
    const pos = (s.pos || "").trim() || "?";
    lines.push(`${i + 1}. [${pos}] ${s.definition.trim()}`);
    if (s.examples[0]) lines.push(`   e.g. ${s.examples[0].trim()}`);
  }
  const ctx = context.trim();
  if (ctx) lines.push(`Optional subtitle context: ${ctx}`);
  lines.push(
    'Respond with JSON only: {"glosses":["..."]} — one gloss per sense, same order.',
  );
  return lines.join("\n");
}

export function parseGlossesPayload(raw: string, expected: number): string[] {
  let text = (raw || "").replace(FENCE_RE, "").trim();
  if (!text) throw new GroqError("empty Groq response");

  let data: unknown;
  try {
    data = JSON.parse(text);
  } catch (e) {
    const m = text.match(/\{[\s\S]*\}/);
    if (!m) {
      throw new GroqError(
        `Groq response is not JSON: ${e instanceof Error ? e.message : String(e)}`,
      );
    }
    data = JSON.parse(m[0]);
  }

  let glosses: string[];
  if (data && typeof data === "object" && !Array.isArray(data)) {
    const obj = data as Record<string, unknown>;
    let rawList = obj.glosses;
    if (rawList == null && Array.isArray(obj.translations)) {
      rawList = obj.translations;
    }
    if (!Array.isArray(rawList)) {
      throw new GroqError("JSON missing glosses array");
    }
    glosses = rawList.map((g) => String(g).trim()).filter(Boolean);
  } else if (Array.isArray(data)) {
    glosses = data.map((g) => String(g).trim()).filter(Boolean);
  } else {
    throw new GroqError("unexpected JSON shape from Groq");
  }

  if (!glosses.length) throw new GroqError("Groq returned no glosses");
  if (expected > 0 && glosses.length > expected) {
    glosses = glosses.slice(0, expected);
  }
  return glosses;
}

async function chat(opts: {
  messages: Array<{ role: string; content: string }>;
  temperature?: number;
  responseFormat?: Record<string, unknown>;
  timeoutMs?: number;
}): Promise<string> {
  const body: Record<string, unknown> = {
    model: model(),
    temperature: opts.temperature ?? 0.2,
    messages: opts.messages,
  };
  if (opts.responseFormat) body.response_format = opts.responseFormat;

  let res: Response;
  try {
    res = await fetch(GROQ_URL, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${apiKey()}`,
        "Content-Type": "application/json",
        Accept: "application/json",
      },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(opts.timeoutMs ?? 45_000),
    });
  } catch (e) {
    throw new GroqError(
      `Groq unreachable: ${e instanceof Error ? e.message : String(e)}`,
    );
  }

  const payload = (await res.json().catch(() => null)) as {
    choices?: Array<{ message?: { content?: string } }>;
    error?: unknown;
  } | null;

  if (!res.ok) {
    const detail = JSON.stringify(payload ?? {}).slice(0, 500);
    throw new GroqError(`Groq HTTP ${res.status}: ${detail}`);
  }

  const content = payload?.choices?.[0]?.message?.content;
  if (content == null) {
    throw new GroqError(`unexpected Groq payload: ${JSON.stringify(payload)}`);
  }
  return String(content);
}

export async function translateSentence(
  text: string,
  timeoutMs = 45_000,
): Promise<string> {
  const source = (text || "").trim();
  if (!source) return "";

  const raw = await chat({
    messages: [
      {
        role: "system",
        content:
          "You translate English subtitle lines into natural Russian. " +
          "Preserve tone and meaning. Reply with only the Russian translation, " +
          "no quotes or commentary.",
      },
      { role: "user", content: source },
    ],
    timeoutMs,
  });
  const out = raw
    .replace(FENCE_RE, "")
    .trim()
    .replace(/^["']|["']$/g, "")
    .trim();
  if (!out) throw new GroqError("empty Groq sentence translation");
  return out;
}

export async function translateSenses(
  lemma: string,
  senses: CambridgeSense[],
  opts: { context?: string; timeoutMs?: number } = {},
): Promise<string[]> {
  const cleaned = senses.filter((s) => (s.definition || "").trim());
  if (!cleaned.length) return [];

  const content = await chat({
    messages: [
      {
        role: "system",
        content:
          "You write concise Russian vocabulary glosses for English learners. " +
          "One short natural RU translation per Cambridge sense. " +
          "No explanations, no English, no transliteration, no mnemonics. " +
          'Match sense order. Output JSON: {"glosses":["..."]}.',
      },
      {
        role: "user",
        content: buildUserPrompt(lemma, cleaned, opts.context || ""),
      },
    ],
    responseFormat: { type: "json_object" },
    timeoutMs: opts.timeoutMs ?? 45_000,
  });
  return parseGlossesPayload(content, cleaned.length);
}
