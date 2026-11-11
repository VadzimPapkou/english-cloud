const ANKI_URL = "http://127.0.0.1:8765";
const DEFAULT_MODEL = "English Vocab Enrich";

async function invokeAnkiConnect<T = unknown>(
  action: string,
  params: Record<string, unknown> = {},
  timeoutMs = 15000,
): Promise<{ ok: true; result: T } | { ok: false; error: string }> {
  try {
    const res = await fetch(ANKI_URL, {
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

export async function pushCardToAnki(payload: {
  lemma: string;
  deck: string;
  model: string;
  fields: Record<string, string>;
  media?: Array<{ filename: string; data: string }>;
  tags?: string[];
}): Promise<{ ok: true; noteId: number } | { ok: false; error: string }> {
  const deck = payload.deck.trim() || "English::Cloud";
  const model = payload.model || DEFAULT_MODEL;

  for (const file of payload.media || []) {
    const stored = await invokeAnkiConnect("storeMediaFile", {
      filename: file.filename,
      data: file.data,
    });
    if (!stored.ok) return stored;
  }

  const createDeck = await invokeAnkiConnect("createDeck", { deck });
  if (!createDeck.ok) return createDeck;

  const added = await invokeAnkiConnect<number | null>("addNote", {
    note: {
      deckName: deck,
      modelName: model,
      fields: payload.fields,
      tags: payload.tags || ["english-vocab"],
      options: { allowDuplicate: false },
    },
  });
  if (!added.ok) {
    if (/model|not found|was not found/i.test(added.error)) {
      return {
        ok: false,
        error: `${added.error}. Create one card from the English Cloud web app first so the Anki model exists.`,
      };
    }
    return added;
  }
  if (added.result == null) {
    return { ok: false, error: "addNote returned null" };
  }
  return { ok: true, noteId: Number(added.result) };
}

export async function deleteNoteFromAnki(
  noteId: number | null,
  lemma: string,
): Promise<{ ok: true } | { ok: false; error: string }> {
  if (noteId != null && Number.isFinite(noteId)) {
    const deleted = await invokeAnkiConnect("deleteNotes", { notes: [noteId] });
    if (!deleted.ok) return deleted;
    return { ok: true };
  }
  const found = await invokeAnkiConnect<number[]>("findNotes", {
    query: `Word:"${lemma}" note:"${DEFAULT_MODEL}"`,
  });
  if (!found.ok) return found;
  const ids = found.result || [];
  if (ids.length === 0) return { ok: true };
  const deleted = await invokeAnkiConnect("deleteNotes", { notes: ids });
  if (!deleted.ok) return deleted;
  return { ok: true };
}
