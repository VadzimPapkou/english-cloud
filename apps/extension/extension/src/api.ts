import { getSettings } from "./settings.ts";
import type {
    DictionaryLookup,
    LookupResult,
    UserWordStatus,
} from "./types.ts";

export type CloudUser = {
  id: number;
  username: string;
  base_level: string;
};

async function apiUrl(path: string): Promise<string> {
  const { apiBaseUrl } = await getSettings();
  return `${apiBaseUrl}${path.startsWith("/") ? path : `/${path}`}`;
}

async function apiFetch(
  path: string,
  init: RequestInit = {},
): Promise<Response> {
  const url = await apiUrl(path);
  return fetch(url, {
    ...init,
    credentials: "include",
    headers: {
      ...(init.body ? { "Content-Type": "application/json" } : {}),
      ...init.headers,
    },
  });
}

export async function cloudLogin(
  username: string,
  password: string,
): Promise<{ ok: true; user: CloudUser } | { ok: false; error: string }> {
  try {
    const res = await apiFetch("/api/auth/login", {
      method: "POST",
      body: JSON.stringify({ username, password }),
    });
    const data = (await res.json()) as {
      ok?: boolean;
      error?: string;
      user?: CloudUser;
    };
    if (!res.ok || !data.ok || !data.user) {
      return { ok: false, error: data.error || `login failed (${res.status})` };
    }
    return { ok: true, user: data.user };
  } catch (e) {
    return { ok: false, error: e instanceof Error ? e.message : String(e) };
  }
}

export async function cloudMe(): Promise<
  { ok: true; user: CloudUser } | { ok: false; error: string }
> {
  try {
    const res = await apiFetch("/api/auth/me");
    const data = (await res.json()) as {
      ok?: boolean;
      error?: string;
      user?: CloudUser;
    };
    if (!res.ok || !data.ok || !data.user) {
      return { ok: false, error: data.error || "not logged in" };
    }
    return { ok: true, user: data.user };
  } catch (e) {
    return { ok: false, error: e instanceof Error ? e.message : String(e) };
  }
}

export async function cloudLogout(): Promise<void> {
  try {
    await apiFetch("/api/auth/logout", { method: "POST" });
  } catch {
    /* ignore */
  }
}

export async function lookupLemmas(
  lemmas: string[],
): Promise<
  | { ok: true; lookup: Record<string, LookupResult> }
  | { ok: false; error: string }
> {
  try {
    const res = await apiFetch("/api/words/lookup", {
      method: "POST",
      body: JSON.stringify({ lemmas }),
    });
    const data = (await res.json()) as {
      ok?: boolean;
      error?: string;
      lookup?: Record<string, LookupResult>;
    };
    if (!res.ok || !data.ok || !data.lookup) {
      return {
        ok: false,
        error: data.error || `lookup failed (${res.status})`,
      };
    }
    return { ok: true, lookup: data.lookup };
  } catch (e) {
    return { ok: false, error: e instanceof Error ? e.message : String(e) };
  }
}

export async function dictionaryLookup(
  lemma: string,
): Promise<DictionaryLookup | { ok: false; error: string }> {
  try {
    const res = await apiFetch("/api/dictionary/lookup", {
      method: "POST",
      body: JSON.stringify({ lemma }),
    });
    const data = (await res.json()) as {
      ok?: boolean;
      error?: string;
      lemma?: string;
      phonetic_us?: string;
      senses?: DictionaryLookup["senses"];
      translations_ru?: string[];
      definitions?: string;
      examples?: string;
      translation?: string;
      source?: string;
    };
    if (!res.ok || data.ok === false || !data.lemma) {
      return {
        ok: false,
        error: data.error || `dictionary lookup failed (${res.status})`,
      };
    }
    return {
      ok: true,
      lemma: data.lemma,
      phonetic_us: data.phonetic_us || "",
      senses: data.senses || [],
      translations_ru: data.translations_ru || [],
      definitions: data.definitions || "",
      examples: data.examples || "",
      translation: data.translation || "",
      source: data.source || "",
    };
  } catch (e) {
    return { ok: false, error: e instanceof Error ? e.message : String(e) };
  }
}

export async function setWordStatus(
  lemma: string,
  status: UserWordStatus | "clear",
  ankiNoteId?: number | null,
): Promise<{ ok: true } | { ok: false; error: string }> {
  try {
    const res = await apiFetch("/api/words/status", {
      method: "POST",
      body: JSON.stringify({
        lemma,
        status,
        anki_note_id: ankiNoteId ?? undefined,
      }),
    });
    const data = (await res.json()) as { ok?: boolean; error?: string };
    if (!res.ok || !data.ok) {
      return {
        ok: false,
        error: data.error || `status failed (${res.status})`,
      };
    }
    return { ok: true };
  } catch (e) {
    return { ok: false, error: e instanceof Error ? e.message : String(e) };
  }
}

export type CreateCardResponse = {
  ok: true;
  lemma: string;
  deck: string;
  model: string;
  fields: Record<string, string>;
  media: Array<{ filename: string; data: string; role?: string }>;
  tags: string[];
};

export async function createCard(input: {
  lemma: string;
  context: string;
  contextTranslation?: string;
}): Promise<CreateCardResponse | { ok: false; error: string }> {
  try {
    const res = await apiFetch("/api/cards/create", {
      method: "POST",
      body: JSON.stringify(input),
    });
    const data = (await res.json()) as CreateCardResponse & {
      ok?: boolean;
      error?: string;
    };
    if (!res.ok || !data.ok) {
      return {
        ok: false,
        error: data.error || `create failed (${res.status})`,
      };
    }
    return {
      ok: true,
      lemma: data.lemma,
      deck: data.deck,
      model: data.model,
      fields: data.fields || {},
      media: data.media || [],
      tags: data.tags || [],
    };
  } catch (e) {
    return { ok: false, error: e instanceof Error ? e.message : String(e) };
  }
}

export async function deleteCardLink(
  lemma: string,
): Promise<{ ok: true } | { ok: false; error: string }> {
  try {
    const res = await apiFetch("/api/cards/delete", {
      method: "POST",
      body: JSON.stringify({ lemma }),
    });
    const data = (await res.json()) as { ok?: boolean; error?: string };
    if (!res.ok || !data.ok) {
      return {
        ok: false,
        error: data.error || `delete failed (${res.status})`,
      };
    }
    return { ok: true };
  } catch (e) {
    return { ok: false, error: e instanceof Error ? e.message : String(e) };
  }
}
