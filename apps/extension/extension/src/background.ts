import {
    cloudLogin,
    cloudLogout,
    cloudMe,
    createCard,
    deleteCardLink,
    dictionaryLookup,
    lookupLemmas,
    setWordStatus,
} from "./api.ts";
import { deleteNoteFromAnki, pushCardToAnki } from "./anki.ts";
import { toLemma } from "./lemma.ts";
import type { ExtensionRequest } from "./messages.ts";

async function handle(message: ExtensionRequest): Promise<unknown> {
  switch (message.action) {
    case "ecLogin":
      return cloudLogin(message.value.username, message.value.password);

    case "ecMe":
      return cloudMe();

    case "ecLogout":
      await cloudLogout();
      return { ok: true };

    case "ecLookup": {
      const surfaceMap: Record<string, string> = {};
      const lemmas = new Set<string>(message.value.lemmas || []);
      for (const surface of message.value.surfaces || []) {
        const lemma = toLemma(surface);
        if (!lemma) continue;
        surfaceMap[surface.toLowerCase()] = lemma;
        lemmas.add(lemma);
      }
      const result = await lookupLemmas([...lemmas]);
      if (!result.ok) return result;
      return { ok: true, lookup: result.lookup, surfaceMap };
    }

    case "ecDictionary":
      return dictionaryLookup(message.value.lemma);

    case "ecSetStatus":
      return setWordStatus(
        message.value.lemma,
        message.value.status,
        message.value.anki_note_id,
      );

    case "ecCreateCard": {
      const created = await createCard({
        lemma: message.value.lemma,
        context: message.value.context,
        contextTranslation: message.value.contextTranslation,
      });
      if (!created.ok) return created;

      const pushed = await pushCardToAnki({
        lemma: created.lemma,
        deck: created.deck,
        model: created.model,
        fields: created.fields,
        media: created.media,
        tags: created.tags,
      });
      if (!pushed.ok) {
        return {
          ok: true,
          queued: true,
          noteId: null,
          error: pushed.error,
        };
      }

      await setWordStatus(created.lemma, "learning", pushed.noteId);
      return { ok: true, queued: false, noteId: pushed.noteId };
    }

    case "ecDeleteCard": {
      const anki = await deleteNoteFromAnki(
        message.value.anki_note_id ?? null,
        message.value.lemma,
      );
      if (!anki.ok) return anki;
      return deleteCardLink(message.value.lemma);
    }

    default:
      return undefined;
  }
}

chrome.runtime.onMessage.addListener((message, _sender, sendResponse) => {
  if (!message || typeof message !== "object" || !("action" in message)) {
    return false;
  }
  void handle(message as ExtensionRequest)
    .then(sendResponse)
    .catch((err: unknown) => {
      sendResponse({
        ok: false,
        error: err instanceof Error ? err.message : String(err),
      });
    });
  return true;
});
