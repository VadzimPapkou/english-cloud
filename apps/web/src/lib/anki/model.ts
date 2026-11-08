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
  </div>
  {{/Context}}
  {{#ContextTranslation}}
  <div class="section translation-block">
    <button type="button" id="show-translation" class="show-btn">Show translation</button>
    <div id="translation" class="body translation" hidden>{{ContextTranslation}}</div>
  </div>
  {{/ContextTranslation}}
  {{#Definitions}}
  <div class="section">
    <div class="label">Definitions</div>
    <div class="body rich">{{Definitions}}</div>
  </div>
  {{/Definitions}}
  {{#Examples}}
  <div class="section">
    <div class="label">Examples</div>
    <div class="body rich">{{Examples}}</div>
  </div>
  {{/Examples}}
  {{#Translation}}
  <div class="section">
    <div class="label">Word glosses</div>
    <div class="body rich">{{Translation}}</div>
  </div>
  {{/Translation}}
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
.context-text { color: #57534e; font-style: italic; }
.context-front .context-text { display: none; }
.context-back .context-text,
.context-front.is-revealed .context-text {
  display: block; flex-basis: 100%; margin-top: 0.35rem;
  border-left: 2px solid #d6d3d1; padding-left: 0.75rem;
}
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
.translation { margin-top: 0.5rem; font-weight: 500; }
.sense-list { margin: 0; }
.sense-group + .sense-group { margin-top: 0.85rem; }
.pos-tag {
  font-family: ui-sans-serif, system-ui, sans-serif;
  font-size: 0.8rem; font-style: italic; font-weight: 500;
  color: #78716c; margin: 0 0 0.35rem;
}
.sense-list ol { margin: 0; padding-left: 1.35rem; }
.sense-list li { margin: 0.4rem 0; }
.sense-list li + li { margin-top: 0.55rem; }
.sense-label {
  display: inline-block; font-family: ui-sans-serif, system-ui, sans-serif;
  font-size: 0.72em; font-weight: 650; letter-spacing: 0.02em;
  text-transform: lowercase; border-radius: 0.3rem; padding: 0.05em 0.4em;
  margin-right: 0.3em; vertical-align: 0.05em;
}
.sense-label-domain { color: #a16207; background: #fef3c7; }
.sense-label-grammar { color: #57534e; background: #e7e5e4; }
.sense-label-register { color: #6b21a8; background: #f3e8ff; }
.sense-label-qualifier {
  color: #78716c; background: transparent; font-style: italic; font-weight: 500;
  border: 1px solid #d6d3d1;
}
.sense-nested { margin-left: 0.75rem; }
.nightMode .card, .night_mode .card { color: #f5f5f4; background: #1c1917; }
.nightMode .pos-tag, .night_mode .pos-tag { color: #a8a29e; }
.nightMode .sense-label-domain, .night_mode .sense-label-domain {
  color: #fbbf24; background: #422006;
}
.nightMode .sense-label-grammar, .night_mode .sense-label-grammar {
  color: #d6d3d1; background: #292524;
}
.nightMode .sense-label-register, .night_mode .sense-label-register {
  color: #e9d5ff; background: #3b0764;
}
.nightMode .sense-label-qualifier, .night_mode .sense-label-qualifier {
  color: #a8a29e; border-color: #44403c;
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
