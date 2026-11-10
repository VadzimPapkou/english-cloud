import { ankiConnectUrl, ankiDeck } from "./env";

export { createCardPayload } from "@/lib/anki/create-payload";
export { lookupCambridge } from "@/lib/cambridge";
export { lookupDictionary } from "@/lib/dictionary-lookup";
export { lookupFreeDictionary } from "@/lib/freedictionary";
export { lookupLearners } from "@/lib/learners";
export { lookupWordnet } from "@/lib/wordnet";

export async function invokeAnki<T = unknown>(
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

export async function pingAnki() {
  const res = await invokeAnki<number>("version", {}, 3000);
  if (!res.ok) return { ok: false as const, error: res.error };
  return { ok: true as const, version: res.result };
}

/** Delete vocab note(s) for a lemma. Prefer noteId; fall back to deck+Word search. */
export async function deleteCard(opts: {
  lemma: string;
  noteId?: number | null;
}): Promise<
  | { ok: true; deleted: number[]; noteId: number | null }
  | { ok: false; error: string }
> {
  const lemma = opts.lemma.trim().toLowerCase();
  if (!lemma) return { ok: false, error: "lemma required" };

  const ids = new Set<number>();
  if (opts.noteId != null && Number.isFinite(opts.noteId)) {
    ids.add(Number(opts.noteId));
  }

  const found = await invokeAnki<number[]>("findNotes", {
    query: `deck:"${ankiDeck()}" Word:"${lemma}"`,
  });
  if (!found.ok) return { ok: false, error: found.error };
  for (const id of found.result || []) ids.add(Number(id));

  const notes = [...ids];
  if (notes.length === 0) {
    return { ok: true, deleted: [], noteId: opts.noteId ?? null };
  }

  const del = await invokeAnki("deleteNotes", { notes });
  if (!del.ok) return { ok: false, error: del.error };
  return { ok: true, deleted: notes, noteId: notes[0] ?? null };
}
