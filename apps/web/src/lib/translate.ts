/**
 * EN→RU sentence translation via Google Translate (dict-chrome-ex).
 * Used for subtitle cue prefetch and Anki ContextTranslation.
 */

const GOOGLE_URL = "https://clients5.google.com/translate_a/t";
const MYMEMORY_URL = "https://api.mymemory.translated.net/get";

/** Soft cap per upstream request (URL / form size). */
const BATCH_SIZE = 40;

export type TranslateOk = {
  ok: true;
  translation: string;
  provider: "google" | "mymemory";
};

export type TranslateFail = { ok: false; error: string };

export type TranslateResult = TranslateOk | TranslateFail;

export type TranslateManyResult =
  | {
      ok: true;
      translations: string[];
      provider: "google" | "mymemory";
    }
  | { ok: false; error: string };

function cleanText(text: string): string {
  return (text || "").replace(/\s+/g, " ").trim();
}

function parseGooglePayload(data: unknown, expected: number): string[] | null {
  if (!Array.isArray(data) || data.length === 0) return null;

  // Multi: ["a","b"] or single: ["a"]
  if (typeof data[0] === "string") {
    const out = data.map((x) => String(x ?? "").trim());
    if (out.length === expected) return out;
    if (expected === 1 && out[0]) return [out[0]!];
    return out.length >= expected ? out.slice(0, expected) : null;
  }

  // Rare nested: [["a","en"], ...]
  if (Array.isArray(data[0])) {
    const out = data.map((row) => {
      if (Array.isArray(row) && typeof row[0] === "string") return row[0].trim();
      if (typeof row === "string") return row.trim();
      return "";
    });
    if (out.every(Boolean) && out.length === expected) return out;
  }

  return null;
}

async function googleTranslateBatch(
  texts: string[],
): Promise<TranslateManyResult> {
  const params = new URLSearchParams();
  params.set("client", "dict-chrome-ex");
  params.set("sl", "en");
  params.set("tl", "ru");
  for (const t of texts) params.append("q", t);

  const res = await fetch(`${GOOGLE_URL}?${params.toString()}`, {
    method: "GET",
    headers: {
      Accept: "application/json",
      "User-Agent":
        "Mozilla/5.0 (compatible; english-cloud/1.0; +https://localhost)",
    },
    signal: AbortSignal.timeout(30_000),
  });

  if (!res.ok) {
    const detail = await res.text().catch(() => "");
    return {
      ok: false,
      error: `Google Translate ${res.status}${detail ? `: ${detail.slice(0, 160)}` : ""}`,
    };
  }

  const data = (await res.json().catch(() => null)) as unknown;
  const parsed = parseGooglePayload(data, texts.length);
  if (!parsed) {
    return { ok: false, error: "unexpected Google Translate payload" };
  }

  return { ok: true, translations: parsed, provider: "google" };
}

async function myMemoryTranslate(text: string): Promise<TranslateResult> {
  const url = new URL(MYMEMORY_URL);
  url.searchParams.set("q", text.slice(0, 500));
  url.searchParams.set("langpair", "en|ru");

  const res = await fetch(url, {
    signal: AbortSignal.timeout(20_000),
  });
  if (!res.ok) {
    return { ok: false, error: `MyMemory ${res.status}` };
  }

  const data = (await res.json().catch(() => null)) as {
    responseStatus?: number;
    responseData?: { translatedText?: string };
    responseDetails?: string;
  } | null;

  if (!data || Number(data.responseStatus) !== 200) {
    return {
      ok: false,
      error: String(data?.responseDetails || "MyMemory failed"),
    };
  }

  const translation = String(data.responseData?.translatedText || "").trim();
  if (!translation) return { ok: false, error: "empty MyMemory response" };
  return { ok: true, translation, provider: "mymemory" };
}

/** Translate one English subtitle / context line to Russian. */
export async function translateToRussian(
  text: string,
): Promise<TranslateResult> {
  const source = cleanText(text);
  if (!source) return { ok: false, error: "empty text" };

  const batch = await googleTranslateBatch([source]);
  if (batch.ok && batch.translations[0]) {
    return {
      ok: true,
      translation: batch.translations[0],
      provider: batch.provider,
    };
  }

  const fallback = await myMemoryTranslate(source);
  if (fallback.ok) return fallback;

  return {
    ok: false,
    error: batch.ok === false ? batch.error : fallback.error,
  };
}

/**
 * Keep dictionary RU glosses when present; otherwise translate the lemma
 * via browser Google Translate (dict-chrome-ex) / MyMemory.
 */
export async function ensureLemmaTranslationsRu(
  lemma: string,
  translations: readonly string[],
): Promise<string[]> {
  const cleaned = translations.map((t) => t.trim()).filter(Boolean);
  if (cleaned.length) return cleaned;

  const word = cleanText(lemma);
  if (!word) return [];

  const result = await translateToRussian(word);
  if (!result.ok) return [];
  const gloss = result.translation.trim();
  return gloss ? [gloss] : [];
}

/**
 * Translate many lines (preserves order). Chunks Google requests;
 * falls back per-line to MyMemory when a chunk fails.
 */
export async function translateManyToRussian(
  texts: string[],
): Promise<TranslateManyResult> {
  const cleaned = texts.map(cleanText);
  if (cleaned.length === 0) {
    return { ok: true, translations: [], provider: "google" };
  }
  if (cleaned.some((t) => !t)) {
    return { ok: false, error: "empty text in batch" };
  }

  const out: string[] = new Array(cleaned.length).fill("");
  let provider: "google" | "mymemory" = "google";

  for (let i = 0; i < cleaned.length; i += BATCH_SIZE) {
    const slice = cleaned.slice(i, i + BATCH_SIZE);
    const batch = await googleTranslateBatch(slice);
    if (batch.ok) {
      provider = batch.provider;
      for (let j = 0; j < slice.length; j++) {
        out[i + j] = batch.translations[j] || "";
      }
      continue;
    }

    // Chunk failed — MyMemory one-by-one for this slice.
    provider = "mymemory";
    for (let j = 0; j < slice.length; j++) {
      const one = await myMemoryTranslate(slice[j]!);
      if (!one.ok) {
        return {
          ok: false,
          error: `${batch.error}; MyMemory: ${one.error}`,
        };
      }
      out[i + j] = one.translation;
    }
  }

  if (out.some((t) => !t)) {
    return { ok: false, error: "incomplete translation batch" };
  }

  return { ok: true, translations: out, provider };
}
