/** Process-local TTL cache for dictionary entries (lemma → parsed entry). */

type Entry = { value: unknown; expiresAt: number };

const store = new Map<string, Entry>();
const TTL_MS = 60 * 60 * 1000;
const MAX_ENTRIES = 500;

export function memoryCacheGet<T>(key: string): T | null {
  const hit = store.get(key);
  if (!hit) return null;
  if (hit.expiresAt <= Date.now()) {
    store.delete(key);
    return null;
  }
  // refresh LRU order
  store.delete(key);
  store.set(key, hit);
  return hit.value as T;
}

export function memoryCacheSet(key: string, value: unknown): void {
  if (store.size >= MAX_ENTRIES) {
    const oldest = store.keys().next().value;
    if (oldest != null) store.delete(oldest);
  }
  store.set(key, { value, expiresAt: Date.now() + TTL_MS });
}

export function memoryCacheKey(source: string, lemma: string): string {
  return `${source}:${lemma.trim().toLowerCase()}`;
}
