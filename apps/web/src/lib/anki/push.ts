import {
  ankiDeck,
  ankiModelName,
  invokeAnkiConnect,
  pingAnkiConnect,
} from "./connect";
import { ensureAnkiModel } from "./model";
import type { AnkiMediaFile, QueuedAnkiCard } from "./queue-db";
import {
  enqueueCard,
  listQueuedCards,
  removeQueuedByLemma,
  removeQueuedCard,
} from "./queue-db";

export type CardPayload = {
  lemma: string;
  deck?: string;
  model?: string;
  fields: Record<string, string>;
  media?: AnkiMediaFile[];
  tags?: string[];
};

export type PushResult =
  | { ok: true; noteId: number; queued: false; deck: string }
  | { ok: true; noteId: null; queued: true; queueId: string; deck: string }
  | { ok: false; error: string };

async function storeMedia(files: AnkiMediaFile[]) {
  for (const file of files) {
    const res = await invokeAnkiConnect("storeMediaFile", {
      filename: file.filename,
      data: file.data,
    });
    if (!res.ok) return res;
  }
  return { ok: true as const };
}

/** Prefer notes already in target deck; else any note with this Word. */
async function findNoteId(deck: string, lemma: string) {
  const inDeck = await invokeAnkiConnect<number[]>("findNotes", {
    query: `deck:"${deck}" Word:"${lemma}"`,
  });
  if (!inDeck.ok) return inDeck;
  if (inDeck.result?.[0] != null) {
    return { ok: true as const, result: Number(inDeck.result[0]), moved: false };
  }

  const any = await invokeAnkiConnect<number[]>("findNotes", {
    query: `Word:"${lemma}" note:"${ankiModelName()}"`,
  });
  if (!any.ok) return any;
  const id = any.result?.[0];
  return {
    ok: true as const,
    result: id != null ? Number(id) : null,
    moved: true as const,
  };
}

async function moveNoteToDeck(noteId: number, deck: string) {
  const info = await invokeAnkiConnect<Array<{ cards?: number[] }>>(
    "notesInfo",
    { notes: [noteId] },
  );
  if (!info.ok) return info;
  const cards = info.result?.[0]?.cards || [];
  if (cards.length === 0) {
    return { ok: false as const, error: `note ${noteId} has no cards to move` };
  }
  const moved = await invokeAnkiConnect("changeDeck", { cards, deck });
  if (!moved.ok) return moved;

  // Confirm via cardsInfo — findNotes deck: queries can lie with hierarchy.
  const check = await invokeAnkiConnect<
    Array<{ deckName?: string; cards?: number[] }>
  >("cardsInfo", { cards });
  if (!check.ok) return check;
  const wrong = (check.result || []).filter((c) => c.deckName !== deck);
  if (wrong.length > 0) {
    return {
      ok: false as const,
      error: `changeDeck left cards in "${wrong[0]?.deckName ?? "?"}" (wanted "${deck}")`,
    };
  }
  return { ok: true as const };
}

/** Write one note into the open Anki collection via AnkiConnect. */
export async function pushCardToAnki(
  payload: CardPayload,
): Promise<
  { ok: true; noteId: number; deck: string } | { ok: false; error: string }
> {
  const lemma = payload.lemma.trim().toLowerCase();
  // Queue flush passes item.deck; live creates must pass browser ankiDeck().
  const deck = (payload.deck || ankiDeck()).trim() || ankiDeck();
  const model = payload.model || ankiModelName();
  const tags = payload.tags || ["english-vocab", "cambridge"];

  const ensured = await ensureAnkiModel(deck);
  if (!ensured.ok) return ensured;

  const media = await storeMedia(payload.media || []);
  if (!media.ok) return media;

  const existing = await findNoteId(deck, lemma);
  if (!existing.ok) return existing;

  const fields = { ...payload.fields, Word: lemma };

  if (existing.result != null) {
    const upd = await invokeAnkiConnect("updateNoteFields", {
      note: { id: existing.result, fields },
    });
    if (!upd.ok) return upd;
    await invokeAnkiConnect("updateNoteTags", {
      note: existing.result,
      tags: tags.join(" "),
    });
    // Always force target deck (even if findNotes thought it was already there).
    const moved = await moveNoteToDeck(existing.result, deck);
    if (!moved.ok) return moved;
    return { ok: true, noteId: existing.result, deck };
  }

  const added = await invokeAnkiConnect<number | null>("addNote", {
    note: {
      deckName: deck,
      modelName: model,
      fields,
      tags,
      options: { allowDuplicate: false, duplicateScope: "deck" },
    },
  });
  if (!added.ok) {
    if (added.error.toLowerCase().includes("duplicate")) {
      const again = await findNoteId(deck, lemma);
      if (again.ok && again.result != null) {
        await invokeAnkiConnect("updateNoteFields", {
          note: { id: again.result, fields },
        });
        const moved = await moveNoteToDeck(again.result, deck);
        if (!moved.ok) return moved;
        return { ok: true, noteId: again.result, deck };
      }
    }
    return added;
  }
  if (added.result == null) {
    return { ok: false, error: "addNote returned null" };
  }
  const noteId = Number(added.result);
  // Always changeDeck after addNote — note-type deck override can ignore deckName.
  const moved = await moveNoteToDeck(noteId, deck);
  if (!moved.ok) {
    return {
      ok: false,
      error: `addNote ok but not in deck "${deck}": ${moved.error}`,
    };
  }
  return { ok: true, noteId, deck };
}

/** Try AnkiConnect; on failure enqueue in IndexedDB. */
export async function pushOrQueueCard(
  payload: CardPayload,
): Promise<PushResult> {
  // Never trust payload.deck from /api/cards/create — that is server ANKI_DECK
  // (English::Cloud). Live creates always use the browser setting.
  const deck = ankiDeck().trim() || ankiDeck();
  const ping = await pingAnkiConnect();
  if (ping.ok) {
    const pushed = await pushCardToAnki({ ...payload, deck });
    if (pushed.ok) {
      await removeQueuedByLemma(payload.lemma).catch(() => 0);
      return {
        ok: true,
        noteId: pushed.noteId,
        queued: false,
        deck: pushed.deck,
      };
    }
    const soft =
      /failed to fetch|network|timeout|abort|refused|unreachable/i.test(
        pushed.error,
      );
    if (!soft) return { ok: false, error: pushed.error };
  }

  const item = await enqueueCard({
    lemma: payload.lemma,
    deck,
    model: payload.model || ankiModelName(),
    fields: payload.fields,
    media: payload.media || [],
    tags: payload.tags || ["english-vocab", "cambridge"],
  });
  return { ok: true, noteId: null, queued: true, queueId: item.id, deck };
}

export async function deleteCardFromAnki(opts: {
  lemma: string;
  noteId?: number | null;
}): Promise<{ ok: true; deleted: number[] } | { ok: false; error: string }> {
  const lemma = opts.lemma.trim().toLowerCase();
  await removeQueuedByLemma(lemma).catch(() => 0);

  const ping = await pingAnkiConnect();
  if (!ping.ok) {
    return { ok: true, deleted: [] };
  }

  const ids = new Set<number>();
  if (opts.noteId != null && Number.isFinite(opts.noteId)) {
    ids.add(Number(opts.noteId));
  }
  const found = await invokeAnkiConnect<number[]>("findNotes", {
    query: `Word:"${lemma}" note:"${ankiModelName()}"`,
  });
  if (!found.ok) return { ok: false, error: found.error };
  for (const id of found.result || []) ids.add(Number(id));

  const notes = [...ids];
  if (notes.length === 0) return { ok: true, deleted: [] };

  const del = await invokeAnkiConnect("deleteNotes", { notes });
  if (!del.ok) return { ok: false, error: del.error };
  return { ok: true, deleted: notes };
}

export type FlushResult = {
  ok: boolean;
  flushed: number;
  remaining: number;
  errors: string[];
  noteIds: Record<string, number>;
};

/** Push every queued card; stop remaining items stay queued. */
export async function flushAnkiQueue(): Promise<FlushResult> {
  const ping = await pingAnkiConnect();
  if (!ping.ok) {
    const remaining = (await listQueuedCards()).length;
    return {
      ok: false,
      flushed: 0,
      remaining,
      errors: [ping.error],
      noteIds: {},
    };
  }

  const queue = await listQueuedCards();
  let flushed = 0;
  const errors: string[] = [];
  const noteIds: Record<string, number> = {};

  for (const item of queue) {
    const pushed = await pushCardToAnki(item);
    if (!pushed.ok) {
      errors.push(`${item.lemma}: ${pushed.error}`);
      continue;
    }
    await removeQueuedCard(item.id);
    noteIds[item.lemma] = pushed.noteId;
    flushed += 1;
  }

  const remaining = (await listQueuedCards()).length;
  return {
    ok: errors.length === 0,
    flushed,
    remaining,
    errors,
    noteIds,
  };
}

export type QueuedAnkiCardPublic = Pick<
  QueuedAnkiCard,
  "id" | "lemma" | "createdAt" | "deck"
>;
