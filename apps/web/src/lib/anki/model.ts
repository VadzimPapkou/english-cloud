import { ankiDeck, ankiModelName, invokeAnkiConnect } from "./connect";

export const ANKI_FIELDS = [
  "Word",
  "Phonetic",
  "Sound",
  "Definitions",
  "Examples",
  "Image",
  "Origin",
  "Translation",
  "Context",
  "ContextTranslation",
] as const;

const SHOW_TOGGLE_JS = `
<script>
(function () {
  function wire(btnId, elId) {
    var btn = document.getElementById(btnId);
    var el = document.getElementById(elId);
    if (btn && el) {
      btn.addEventListener("click", function () {
        el.hidden = false;
        btn.hidden = true;
      });
    }
  }
  var front = document.querySelector(".context-front");
  var ctxBtn = document.getElementById("show-context");
  var ctxText = front && front.querySelector(".context-text");
  if (ctxBtn && front && ctxText && ctxText.textContent.trim()) {
    ctxBtn.addEventListener("click", function () {
      front.classList.add("is-revealed");
      ctxBtn.hidden = true;
    });
  } else if (ctxBtn) {
    ctxBtn.hidden = true;
  }
  wire("show-translation", "translation");
  wire("show-ru", "ru-translation");
  wire("show-more-examples", "more-examples");
})();
</script>
`.trim();

const FRONT = `
<div class="card-shell">
  <div class="word-row">
    <div class="word">{{Word}}</div>
    {{#Sound}}<span class="word-sound">{{Sound}}</span>{{/Sound}}
  </div>
  {{#Phonetic}}<div class="phonetic">{{Phonetic}}</div>{{/Phonetic}}
  {{#Context}}
  <div class="context-block context-front">
    <div class="context-audio-row">
      <span class="context-label">In context</span>
      {{Context}}
    </div>
    <button type="button" id="show-context" class="show-btn">Show context</button>
  </div>
  {{/Context}}
  <div class="hint">recall meaning · then flip</div>
</div>
${SHOW_TOGGLE_JS}
`.trim();

const BACK = `
<div class="card-shell">
  <div class="word-row">
    <div class="word">{{Word}}</div>
    {{#Sound}}<span class="word-sound">{{Sound}}</span>{{/Sound}}
  </div>
  {{#Phonetic}}<div class="phonetic">{{Phonetic}}</div>{{/Phonetic}}
  {{#Context}}
  <div class="context-block context-back">
    <div class="context-audio-row">
      <span class="context-label">In context</span>
      {{Context}}
    </div>
    {{#ContextTranslation}}
    <button type="button" id="show-translation" class="show-btn">Show Russian translation</button>
    <div id="translation" class="body translation" hidden>{{ContextTranslation}}</div>
    {{/ContextTranslation}}
  </div>
  {{/Context}}
  {{#Definitions}}
  <div class="section">
    <div class="body rich">{{Definitions}}</div>
  </div>
  {{/Definitions}}
  {{#Translation}}
  <div class="section translation-block">
    <button type="button" id="show-ru" class="show-btn">Show Russian translation</button>
    <div id="ru-translation" class="body translation" hidden>{{Translation}}</div>
  </div>
  {{/Translation}}
  {{#Examples}}
  <div class="section">
    <div class="label">Examples</div>
    <div class="body rich">{{Examples}}</div>
  </div>
  {{/Examples}}
  {{#Image}}
  <div class="section">
    <div class="label">Image</div>
    <div class="body rich scene-image">{{Image}}</div>
  </div>
  {{/Image}}
  {{#Origin}}
  <div class="section">
    <div class="label">Origin</div>
    <div class="body">{{Origin}}</div>
  </div>
  {{/Origin}}
</div>
${SHOW_TOGGLE_JS}
`.trim();

const CSS = `
.card {
  font-family: "Iowan Old Style", "Palatino Linotype", Palatino, Georgia, serif;
  font-size: 20px;
  line-height: 1.45;
  color: #1c1917;
  background: #fafaf9;
  text-align: left;
}
.card-shell { max-width: 36rem; margin: 0 auto; padding: 1.25rem 1rem 1.75rem; }
.word-row { display: flex; flex-wrap: wrap; align-items: center; gap: 0.45rem 0.55rem; margin-bottom: 0.25rem; }
.word { font-size: 2rem; font-weight: 600; letter-spacing: -0.02em; }
.phonetic { font-family: ui-sans-serif, system-ui, sans-serif; font-size: 1rem; color: #57534e; margin-bottom: 0.5rem; }
.context-block { margin: 0.75rem 0 1.25rem; }
.context-audio-row { display: flex; flex-wrap: wrap; align-items: center; gap: 0.35rem 0.45rem; }
.context-label { font-size: 2rem; font-weight: 600; letter-spacing: -0.02em; line-height: 1.15; }
.context-text { color: #1c1917; font-style: italic; }
.context-front .context-text { display: none; }
.context-back .context-text,
.context-front.is-revealed .context-text {
  display: block; flex-basis: 100%; margin-top: 0.35rem;
  border-left: 2px solid #d6d3d1; padding-left: 0.75rem;
}
.context-back .show-btn { margin-top: 0.55rem; }
.context-back .translation { margin-top: 0.45rem; }
.hint { margin-top: 2rem; font-size: 0.85rem; color: #a8a29e; }
.section { margin-top: 1rem; padding-top: 0.75rem; border-top: 1px solid #e7e5e4; }
.label {
  font-family: ui-sans-serif, system-ui, sans-serif; font-size: 0.7rem;
  text-transform: uppercase; letter-spacing: 0.08em; color: #78716c; margin-bottom: 0.35rem;
}
.body { white-space: pre-wrap; }
.body.rich { white-space: normal; }
.show-btn {
  font-family: ui-sans-serif, system-ui, sans-serif; font-size: 0.85rem;
  padding: 0.45rem 0.9rem; border: 1px solid #d6d3d1; border-radius: 0.5rem;
  background: #fff; color: #292524; cursor: pointer;
}
.show-btn:hover, .show-btn:focus {
  background: #f5f5f4; border-color: #a8a29e; color: #292524;
}
.translation { margin-top: 0.5rem; font-weight: 500; }

/* Definitions — mirror FreeDictionary lookup (DefinitionList / SenseTags / SenseExamples) */
.sense-list {
  font-family: ui-sans-serif, system-ui, -apple-system, sans-serif;
  display: flex; flex-direction: column; gap: 0.875rem; margin: 0;
}
.sense-group + .sense-group { padding-top: 0.25rem; }
.pos-tag {
  font-size: 13px; font-style: normal; font-weight: 600;
  color: #78716c; margin: 0 0 0.375rem;
}
.sense-ol {
  list-style: none; margin: 0; padding: 0;
  display: flex; flex-direction: column; gap: 0.625rem;
}
.sense-ol > li { margin: 0; min-width: 0; }
.sense-tags {
  margin: 0 0 0.125rem; max-width: 100%;
  overflow-x: auto; white-space: nowrap;
  scrollbar-width: none; -ms-overflow-style: none;
}
.sense-tags::-webkit-scrollbar { display: none; }
.sense-tag {
  font-size: 11px; letter-spacing: 0.025em; text-transform: lowercase;
  color: rgba(120, 113, 108, 0.9);
}
.sense-tag-sep { font-size: 11px; color: rgba(120, 113, 108, 0.4); }
.sense-gloss {
  margin: 0; font-size: 14.5px; line-height: 1.375; color: #1c1917;
}
.sense-gloss--xref { color: #78716c; font-style: italic; }
.sense-num {
  margin-right: 0.375rem; font-weight: 500; font-variant-numeric: tabular-nums;
  color: #78716c;
}
.sense-examples {
  position: relative; list-style: none;
  margin: 0.25rem 0 0 0.55rem; padding: 0;
}
.sense-examples > li {
  position: relative; margin: 0; padding: 3px 0 3px 0.875rem;
}
.sense-examples .ex-stem {
  position: absolute; top: 0; left: 0; bottom: 0; width: 1px;
  background: rgba(28, 25, 23, 0.25);
}
.sense-examples > li.is-last .ex-stem { bottom: auto; height: 0.78em; }
.sense-examples .ex-branch {
  position: absolute; top: 0.78em; left: 0; height: 1px; width: 0.75rem;
  background: rgba(28, 25, 23, 0.25);
}
.sense-examples .ex-text {
  margin: 0; font-size: 13.5px; line-height: 1.375; color: #78716c;
}
/* Legacy chip / paren-tag markup from older notes */
.sense-label,
.sense-label-domain, .sense-label-grammar,
.sense-label-register, .sense-label-qualifier {
  display: inline; font-family: ui-sans-serif, system-ui, sans-serif;
  font-size: 11px; font-weight: 400; font-style: normal;
  letter-spacing: 0.025em; text-transform: lowercase;
  color: rgba(120, 113, 108, 0.9); background: transparent; border: 0;
  border-radius: 0; padding: 0; margin: 0;
}
.sense-list ol:not(.sense-ol) { margin: 0; padding-left: 1.35rem; }
.sense-list ol:not(.sense-ol) > li { margin: 0.4rem 0; }

.nightMode .card, .night_mode .card { color: #f5f5f4; background: #1c1917; }
.nightMode .context-text, .night_mode .context-text { color: #fff; }
.nightMode .context-back .context-text,
.night_mode .context-back .context-text,
.nightMode .context-front.is-revealed .context-text,
.night_mode .context-front.is-revealed .context-text {
  border-left-color: #44403c;
}
.nightMode .show-btn, .night_mode .show-btn {
  background: #292524; color: #f5f5f4; border-color: #57534e;
}
.nightMode .show-btn:hover, .night_mode .show-btn:hover,
.nightMode .show-btn:focus, .night_mode .show-btn:focus {
  background: #44403c; color: #fafaf9; border-color: #a8a29e;
}
.nightMode .pos-tag, .night_mode .pos-tag { color: #a8a29e; }
.nightMode .sense-tag, .night_mode .sense-tag { color: rgba(168, 162, 158, 0.9); }
.nightMode .sense-tag-sep, .night_mode .sense-tag-sep { color: rgba(168, 162, 158, 0.4); }
.nightMode .sense-gloss, .night_mode .sense-gloss { color: #f5f5f4; }
.nightMode .sense-gloss--xref, .night_mode .sense-gloss--xref { color: #a8a29e; }
.nightMode .sense-num, .night_mode .sense-num { color: #a8a29e; }
.nightMode .sense-examples .ex-stem, .night_mode .sense-examples .ex-stem,
.nightMode .sense-examples .ex-branch, .night_mode .sense-examples .ex-branch {
  background: rgba(245, 245, 244, 0.25);
}
.nightMode .sense-examples .ex-text, .night_mode .sense-examples .ex-text { color: #a8a29e; }
.nightMode .sense-label, .night_mode .sense-label,
.nightMode .sense-label-domain, .night_mode .sense-label-domain,
.nightMode .sense-label-grammar, .night_mode .sense-label-grammar,
.nightMode .sense-label-register, .night_mode .sense-label-register,
.nightMode .sense-label-qualifier, .night_mode .sense-label-qualifier {
  color: #a8a29e; background: transparent; border: 0;
}
`.trim();

/** Ensure deck + note type exist in the local Anki collection. */
export async function ensureAnkiModel(
  deckName?: string,
): Promise<{ ok: true; deck: string } | { ok: false; error: string }> {
  const deck = (deckName || ankiDeck()).trim() || ankiDeck();
  const model = ankiModelName();

  const decks = await invokeAnkiConnect<string[]>("deckNames");
  if (!decks.ok) return decks;
  if (!decks.result.includes(deck)) {
    const created = await invokeAnkiConnect("createDeck", { deck });
    if (!created.ok) return created;
  }

  const models = await invokeAnkiConnect<string[]>("modelNames");
  if (!models.ok) return models;

  if (!models.result.includes(model)) {
    const created = await invokeAnkiConnect("createModel", {
      modelName: model,
      inOrderFields: [...ANKI_FIELDS],
      css: CSS,
      cardTemplates: [{ Name: "Recall", Front: FRONT, Back: BACK }],
    });
    if (!created.ok) return created;
    return { ok: true, deck };
  }

  // Best-effort: keep templates/css in sync when model already exists.
  // Ignore template/css update failures — addNote can still succeed.
  await invokeAnkiConnect("updateModelTemplates", {
    model: {
      name: model,
      templates: { Recall: { Front: FRONT, Back: BACK } },
    },
  });
  await invokeAnkiConnect("updateModelStyling", {
    model: { name: model, css: CSS },
  });

  const fields = await invokeAnkiConnect<string[]>("modelFieldNames", {
    modelName: model,
  });
  if (fields.ok) {
    for (const name of ANKI_FIELDS) {
      if (!fields.result.includes(name)) {
        await invokeAnkiConnect("modelFieldAdd", {
          modelName: model,
          fieldName: name,
          index: fields.result.length,
        });
        fields.result.push(name);
      }
    }
  }

  return { ok: true, deck };
}
