/**
 * Browser cache for EN→RU cue translations (shared by overlay, sidebar, cards).
 */

const cache = new Map<string, string>();
const inflight = new Map<string, Promise<string | null>>();

const CLIENT_BATCH = 80;

export function cueTranslationKey(text: string): string {
  return (text || "").replace(/\s+/g, " ").trim();
}

export function getCachedCueTranslation(text: string): string | undefined {
  const key = cueTranslationKey(text);
  if (!key) return undefined;
  return cache.get(key);
}

export function setCachedCueTranslation(text: string, translation: string) {
  const key = cueTranslationKey(text);
  const value = translation.trim();
  if (!key || !value) return;
  cache.set(key, value);
}

export function clearCueTranslationCache() {
  cache.clear();
  inflight.clear();
}

async function fetchBatch(texts: string[]): Promise<Map<string, string>> {
  const unique = [...new Set(texts.map(cueTranslationKey).filter(Boolean))];
  const out = new Map<string, string>();
  if (unique.length === 0) return out;

  const res = await fetch("/api/translate", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ texts: unique }),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok || !data?.ok || !Array.isArray(data.translations)) {
    throw new Error(String(data?.error || "Translation failed"));
  }

  const list = data.translations as string[];
  for (let i = 0; i < unique.length; i++) {
    const key = unique[i]!;
    const value = String(list[i] || "").trim();
    if (value) {
      cache.set(key, value);
      out.set(key, value);
    }
  }
  return out;
}

/** Prefetch translations for all cue lines (deduped, chunked). */
export async function prefetchCueTranslations(
  texts: string[],
  signal?: AbortSignal,
): Promise<{ ok: true; count: number } | { ok: false; error: string }> {
  const pending = [
    ...new Set(
      texts
        .map(cueTranslationKey)
        .filter((t) => t && !cache.has(t)),
    ),
  ];
  if (pending.length === 0) {
    return { ok: true, count: 0 };
  }

  try {
    let count = 0;
    for (let i = 0; i < pending.length; i += CLIENT_BATCH) {
      if (signal?.aborted) {
        return { ok: false, error: "aborted" };
      }
      const slice = pending.slice(i, i + CLIENT_BATCH);
      const got = await fetchBatch(slice);
      count += got.size;
    }
    return { ok: true, count };
  } catch (e) {
    return {
      ok: false,
      error: e instanceof Error ? e.message : String(e),
    };
  }
}

/** Resolve one translation (cache → network). */
export async function ensureCueTranslation(
  text: string,
): Promise<string | null> {
  const key = cueTranslationKey(text);
  if (!key) return null;

  const hit = cache.get(key);
  if (hit) return hit;

  const pending = inflight.get(key);
  if (pending) return pending;

  const req = fetch("/api/translate", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ text: key }),
  })
    .then(async (res) => {
      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data?.ok) return null;
      const translation = String(data.translation || "").trim();
      if (!translation) return null;
      cache.set(key, translation);
      return translation;
    })
    .catch(() => null)
    .finally(() => {
      inflight.delete(key);
    });

  inflight.set(key, req);
  return req;
}
