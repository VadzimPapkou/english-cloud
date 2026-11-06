/** Browser → local AnkiConnect (http://127.0.0.1:8765 by default). */

const DECK_STORAGE_KEY = "english-cloud.anki.deck";

export function defaultAnkiDeck(): string {
  return process.env.NEXT_PUBLIC_ANKI_DECK || "English::Cloud";
}

export function ankiConnectUrl(): string {
  return (
    process.env.NEXT_PUBLIC_ANKI_CONNECT_URL || "http://127.0.0.1:8765"
  ).replace(/\/$/, "");
}

/** Active deck: localStorage override, else env default. */
export function ankiDeck(): string {
  if (typeof window !== "undefined") {
    try {
      const saved = window.localStorage.getItem(DECK_STORAGE_KEY)?.trim();
      if (saved) return saved;
    } catch {
      /* private mode */
    }
  }
  return defaultAnkiDeck();
}

export function setAnkiDeck(deck: string): string {
  const next = deck.trim() || defaultAnkiDeck();
  if (typeof window !== "undefined") {
    try {
      window.localStorage.setItem(DECK_STORAGE_KEY, next);
    } catch {
      /* ignore */
    }
  }
  return next;
}

export function ankiModelName(): string {
  return (
    process.env.NEXT_PUBLIC_ANKI_MODEL_NAME || "English Vocab Enrich"
  );
}

export async function invokeAnkiConnect<T = unknown>(
  action: string,
  params: Record<string, unknown> = {},
  timeoutMs = 15000,
): Promise<{ ok: true; result: T } | { ok: false; error: string }> {
  const url = ankiConnectUrl();
  try {
    const res = await fetch(url, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ action, version: 6, params }),
      signal: AbortSignal.timeout(timeoutMs),
    });
    const body = (await res.json()) as { result?: T; error?: string | null };
    if (body.error) return { ok: false, error: String(body.error) };
    return { ok: true, result: body.result as T };
  } catch (e) {
    return {
      ok: false,
      error: e instanceof Error ? e.message : String(e),
    };
  }
}

export async function pingAnkiConnect(timeoutMs = 2500) {
  const res = await invokeAnkiConnect<number>("version", {}, timeoutMs);
  if (!res.ok) return { ok: false as const, error: res.error };
  return { ok: true as const, version: res.result };
}
