/**
 * Browser-side dictionary source for lookup cache keys / menu labels.
 * Server (`users.anki_dictionary_source`) is authoritative.
 */

import {
  DEFAULT_DICTIONARY_SOURCE,
  isDictionarySource,
  type DictionarySource,
} from "@/lib/dictionary-source";

let cachedSource: DictionarySource | null = null;
let inflight: Promise<DictionarySource> | null = null;
const listeners = new Set<(source: DictionarySource) => void>();

export function readStoredDictSource(): DictionarySource {
  try {
    const raw = localStorage.getItem("dict-source");
    if (isDictionarySource(raw)) return raw;
  } catch {
    /* ignore */
  }
  return DEFAULT_DICTIONARY_SOURCE;
}

export function peekDictSource(): DictionarySource {
  return cachedSource ?? readStoredDictSource();
}

export function subscribeDictSource(
  listener: (source: DictionarySource) => void,
): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

function persist(source: DictionarySource) {
  try {
    localStorage.setItem("dict-source", source);
    localStorage.setItem("dict-source-rev", String(Date.now()));
  } catch {
    /* ignore */
  }
}

/** Call after Anki settings save/load so lookup cache drops stale Cambridge/FD hits. */
export function setDictSourceClient(
  source: DictionarySource,
  opts?: { bumpRev?: boolean },
) {
  const prev = cachedSource ?? readStoredDictSource();
  cachedSource = source;
  if (opts?.bumpRev !== false) persist(source);
  else {
    try {
      localStorage.setItem("dict-source", source);
    } catch {
      /* ignore */
    }
  }
  if (prev !== source) {
    for (const listener of listeners) listener(source);
  }
}

export function invalidateDictSourceClient() {
  cachedSource = null;
  inflight = null;
}

/** Resolve current source from /api/anki/settings (cached in-tab). */
export async function resolveDictSourceClient(): Promise<DictionarySource> {
  if (cachedSource) return cachedSource;
  if (inflight) return inflight;

  inflight = fetch("/api/anki/settings", { signal: AbortSignal.timeout(8_000) })
    .then(async (res) => {
      const data = (await res.json().catch(() => null)) as {
        ok?: boolean;
        dictionarySource?: unknown;
      } | null;
      const source = isDictionarySource(data?.dictionarySource)
        ? data.dictionarySource
        : readStoredDictSource();
      setDictSourceClient(source, { bumpRev: false });
      return source;
    })
    .catch(() => {
      const fallback = readStoredDictSource();
      cachedSource = fallback;
      return fallback;
    })
    .finally(() => {
      inflight = null;
    });

  return inflight;
}
