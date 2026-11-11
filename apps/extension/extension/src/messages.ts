import type { UserWordStatus } from "./types.ts";

export type ExtensionRequest =
  | { action: "ecLogin"; value: { username: string; password: string } }
  | { action: "ecMe" }
  | { action: "ecLogout" }
  | {
      action: "ecLookup";
      value: { surfaces?: string[]; lemmas?: string[] };
    }
  | { action: "ecDictionary"; value: { lemma: string } }
  | {
      action: "ecSetStatus";
      value: {
        lemma: string;
        status: UserWordStatus | "clear";
        anki_note_id?: number | null;
      };
    }
  | {
      action: "ecCreateCard";
      value: {
        lemma: string;
        context: string;
        contextTranslation?: string;
      };
    }
  | {
      action: "ecDeleteCard";
      value: { lemma: string; anki_note_id?: number | null };
    };

export function sendToBackground<T>(message: ExtensionRequest): Promise<T> {
  return chrome.runtime.sendMessage(message) as Promise<T>;
}
