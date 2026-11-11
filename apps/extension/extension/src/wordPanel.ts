import { sendToBackground } from "./messages.ts";
import { paintService } from "./paint.ts";
import {
    LEMMA_ATTR,
    WORD_CLASS,
    type DictionaryLookup,
    type LookupResult,
    type UserWordStatus,
} from "./types.ts";

const PANEL_ID = "ec-word-panel";

function cueTextFor(span: HTMLElement): string {
  const segment = span.closest(".ytp-caption-segment");
  return segment?.textContent?.trim() || span.textContent?.trim() || "";
}

function removePanel() {
  document.getElementById(PANEL_ID)?.remove();
  document
    .querySelectorAll(`.${WORD_CLASS}.is-menu-open`)
    .forEach((el) => el.classList.remove("is-menu-open"));
}

function statusLabel(status: UserWordStatus | null | undefined): string {
  if (status === "learning") return "Learning";
  if (status === "known") return "Known";
  if (status === "ignored") return "Ignored";
  return "—";
}

function notify(text: string) {
  const el = document.createElement("div");
  el.className = "ec-toast";
  el.textContent = text;
  document.documentElement.appendChild(el);
  setTimeout(() => el.remove(), 2200);
}

async function refreshLemma(lemma: string) {
  const res = await sendToBackground<{
    ok: boolean;
    lookup?: Record<string, LookupResult>;
  }>({
    action: "ecLookup",
    value: { lemmas: [lemma] },
  });
  if (res?.ok && res.lookup?.[lemma]) {
    paintService.setCached(lemma, res.lookup[lemma]!);
  }
}

function escapeHtml(text: string): string {
  return text
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

function renderDictBody(
  container: HTMLElement,
  dict: DictionaryLookup | { ok: false; error: string },
) {
  container.replaceChildren();
  if (!dict || !("senses" in dict)) {
    const err = document.createElement("p");
    err.className = "ec-word-panel__muted";
    err.textContent =
      dict && "error" in dict && dict.error
        ? String(dict.error)
        : "No dictionary entry";
    container.appendChild(err);
    return;
  }

  if (dict.phonetic_us) {
    const phon = document.createElement("p");
    phon.className = "ec-word-panel__phonetic";
    phon.textContent = dict.phonetic_us;
    container.appendChild(phon);
  }

  if (dict.translation || dict.translations_ru?.length) {
    const tr = document.createElement("p");
    tr.className = "ec-word-panel__translation";
    tr.textContent =
      dict.translation || dict.translations_ru.slice(0, 4).join(", ");
    container.appendChild(tr);
  }

  const senses = dict.senses.slice(0, 4);
  if (senses.length === 0 && dict.definitions) {
    const p = document.createElement("p");
    p.className = "ec-word-panel__def";
    p.textContent = dict.definitions.slice(0, 280);
    container.appendChild(p);
    return;
  }

  for (const sense of senses) {
    const row = document.createElement("div");
    row.className = "ec-word-panel__sense";
    row.innerHTML = `${
      sense.pos
        ? `<span class="ec-word-panel__pos">${escapeHtml(sense.pos)}</span> `
        : ""
    }${escapeHtml(sense.definition)}`;
    container.appendChild(row);
    const example = sense.examples?.[0];
    if (example) {
      const ex = document.createElement("p");
      ex.className = "ec-word-panel__example";
      ex.textContent = example;
      container.appendChild(ex);
    }
  }

  if (dict.source) {
    const src = document.createElement("p");
    src.className = "ec-word-panel__muted";
    src.textContent = dict.source;
    container.appendChild(src);
  }
}

export async function openWordPanel(
  span: HTMLElement,
  clientX: number,
  clientY: number,
) {
  removePanel();
  const lemma = span.getAttribute(LEMMA_ATTR);
  if (!lemma) return;

  span.classList.add("is-menu-open");
  let info = paintService.getCached(lemma);
  if (!info) {
    await refreshLemma(lemma);
    info = paintService.getCached(lemma);
  }

  const panel = document.createElement("div");
  panel.id = PANEL_ID;
  panel.className = "ec-word-panel";
  panel.style.left = `${Math.min(clientX, window.innerWidth - 300)}px`;
  panel.style.top = `${Math.min(clientY, window.innerHeight - 360)}px`;

  const head = document.createElement("div");
  head.className = "ec-word-panel__head";
  head.innerHTML = `<strong>${escapeHtml(lemma)}</strong>${
    info?.cefr ? `<span class="ec-cefr">${escapeHtml(info.cefr)}</span>` : ""
  }<span class="ec-status">${statusLabel(info?.status)}</span>`;
  panel.appendChild(head);

  const dictBox = document.createElement("div");
  dictBox.className = "ec-word-panel__dict";
  dictBox.innerHTML = `<p class="ec-word-panel__muted">Looking up…</p>`;
  panel.appendChild(dictBox);

  const actions = document.createElement("div");
  actions.className = "ec-word-panel__actions";
  panel.appendChild(actions);

  const addBtn = (
    label: string,
    onClick: () => void | Promise<void>,
    danger = false,
  ) => {
    const btn = document.createElement("button");
    btn.type = "button";
    btn.className = danger
      ? "ec-word-panel__btn is-danger"
      : "ec-word-panel__btn";
    btn.textContent = label;
    btn.addEventListener("click", (e) => {
      e.preventDefault();
      e.stopPropagation();
      void (async () => {
        try {
          await onClick();
          removePanel();
        } catch (err) {
          notify(err instanceof Error ? err.message : String(err));
        }
      })();
    });
    actions.appendChild(btn);
  };

  addBtn(
    info?.anki_note_id ? "Delete Anki card" : "Create Anki card",
    async () => {
      if (info?.anki_note_id) {
        const res = await sendToBackground<{ ok: boolean; error?: string }>({
          action: "ecDeleteCard",
          value: { lemma, anki_note_id: info.anki_note_id },
        });
        if (!res?.ok) throw new Error(res?.error || "delete failed");
        notify(`Deleted card for “${lemma}”`);
        await refreshLemma(lemma);
        return;
      }
      const context = cueTextFor(span);
      const res = await sendToBackground<{
        ok: boolean;
        error?: string;
        queued?: boolean;
      }>({
        action: "ecCreateCard",
        value: { lemma, context },
      });
      if (!res?.ok) throw new Error(res?.error || "create failed");
      notify(
        res.queued
          ? `Marked “${lemma}” learning (Anki offline)`
          : `Card added for “${lemma}”`,
      );
      await refreshLemma(lemma);
    },
    Boolean(info?.anki_note_id),
  );

  const mark = async (status: UserWordStatus | "clear") => {
    const res = await sendToBackground<{ ok: boolean; error?: string }>({
      action: "ecSetStatus",
      value: { lemma, status },
    });
    if (!res?.ok) throw new Error(res?.error || "status failed");
    await refreshLemma(lemma);
    notify(
      status === "clear"
        ? `Cleared status for “${lemma}”`
        : `Marked “${lemma}” ${status}`,
    );
  };

  addBtn("Learning", () =>
    mark(info?.status === "learning" ? "clear" : "learning"),
  );
  addBtn("Known", () => mark(info?.status === "known" ? "clear" : "known"));
  addBtn("Ignored", () =>
    mark(info?.status === "ignored" ? "clear" : "ignored"),
  );

  document.documentElement.appendChild(panel);

  void sendToBackground<DictionaryLookup | { ok: false; error: string }>({
    action: "ecDictionary",
    value: { lemma },
  }).then((dict) => renderDictBody(dictBox, dict));

  const onDoc = (e: Event) => {
    const t = e.target as Node | null;
    if (t && panel.contains(t)) return;
    removePanel();
    document.removeEventListener("pointerdown", onDoc, true);
  };
  setTimeout(() => document.addEventListener("pointerdown", onDoc, true), 0);
}

export function bindWordClicks(root: ParentNode = document) {
  root.querySelectorAll<HTMLElement>(`.${WORD_CLASS}`).forEach((span) => {
    if (span.dataset.ecBound === "1") return;
    span.dataset.ecBound = "1";
    span.addEventListener("click", (e) => {
      if (e.button !== 0 || e.ctrlKey || e.shiftKey || e.metaKey) return;
      e.preventDefault();
      e.stopPropagation();
      void openWordPanel(span, e.clientX, e.clientY);
    });
  });
}
