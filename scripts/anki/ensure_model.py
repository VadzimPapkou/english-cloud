#!/usr/bin/env python3
"""Create (or migrate) the English Vocab Enrich note type + card templates.

Cambridge fills Word / Phonetic / Sound / Definitions / Examples / Translation.
Groq appends AI RU glosses into Translation and translates the Context sentence
into ContextTranslation. Image / Origin stay optional.
ContextTranslation (full sentence) is on the back only, hidden until Show.
Word Translation (glosses) stays visible on the back. Mnemonic has been removed.
"""

from __future__ import annotations

import json
import sys

from anki_connect import AnkiConnect, AnkiConnectError
from env_util import get_config

FIELDS = [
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
]

# Dropped from the model; removed on migrate when AnkiConnect allows it.
REMOVED_FIELDS = ["Mnemonic", "Associations"]

# Kept on old notes; still migrated if missing so we don't break templates that reference them.
LEGACY_FIELDS = ["Morphology", "Etymology"]

_SHOW_TOGGLE_JS = """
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
  wire("show-more-examples", "more-examples");
})();
</script>
""".strip()

FRONT = f"""
<div class="card-shell">
  <div class="word-row">
    <div class="word">{{{{Word}}}}</div>
    {{{{#Sound}}}}<span class="word-sound">{{{{Sound}}}}</span>{{{{/Sound}}}}
  </div>
  {{{{#Phonetic}}}}
  <div class="phonetic">{{{{Phonetic}}}}</div>
  {{{{/Phonetic}}}}
  {{{{#Context}}}}
  <div class="context-block context-front">
    <div class="context-audio-row">
      <span class="context-label">In context</span>
      {{{{Context}}}}
    </div>
    <button type="button" id="show-context" class="show-btn">Show context</button>
  </div>
  {{{{/Context}}}}
  <div class="hint">recall meaning · then flip</div>
</div>

{_SHOW_TOGGLE_JS}
""".strip()

BACK = f"""
<div class="card-shell">
  <div class="word-row">
    <div class="word">{{{{Word}}}}</div>
    {{{{#Sound}}}}<span class="word-sound">{{{{Sound}}}}</span>{{{{/Sound}}}}
  </div>
  {{{{#Phonetic}}}}
  <div class="phonetic">{{{{Phonetic}}}}</div>
  {{{{/Phonetic}}}}
  {{{{#Context}}}}
  <div class="context-block context-back">
    <div class="context-audio-row">
      <span class="context-label">In context</span>
      {{{{Context}}}}
    </div>
  </div>
  {{{{/Context}}}}

  {{{{#ContextTranslation}}}}
  <div class="section translation-block">
    <button type="button" id="show-translation" class="show-btn">Show translation</button>
    <div id="translation" class="body translation" hidden>{{{{ContextTranslation}}}}</div>
  </div>
  {{{{/ContextTranslation}}}}

  {{{{#Definitions}}}}
  <div class="section">
    <div class="label">Definitions</div>
    <div class="body rich">{{{{Definitions}}}}</div>
  </div>
  {{{{/Definitions}}}}

  {{{{#Examples}}}}
  <div class="section">
    <div class="label">Examples</div>
    <div class="body rich">{{{{Examples}}}}</div>
  </div>
  {{{{/Examples}}}}

  {{{{#Translation}}}}
  <div class="section">
    <div class="label">Word glosses</div>
    <div class="body rich">{{{{Translation}}}}</div>
  </div>
  {{{{/Translation}}}}

  {{{{#Image}}}}
  <div class="section">
    <div class="label">Image</div>
    <div class="body rich scene-image">{{{{Image}}}}</div>
  </div>
  {{{{/Image}}}}

  {{{{#Origin}}}}
  <div class="section">
    <div class="label">Origin</div>
    <div class="body">{{{{Origin}}}}</div>
  </div>
  {{{{/Origin}}}}
</div>

{_SHOW_TOGGLE_JS}
""".strip()

CSS = """
.card {
  font-family: "Iowan Old Style", "Palatino Linotype", Palatino, Georgia, serif;
  font-size: 20px;
  line-height: 1.45;
  color: #1c1917;
  background: #fafaf9;
  text-align: left;
}
.card-shell {
  max-width: 36rem;
  margin: 0 auto;
  padding: 1.25rem 1rem 1.75rem;
}
.word-row {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 0.45rem 0.55rem;
  margin-bottom: 0.25rem;
}
.word {
  font-size: 2rem;
  font-weight: 600;
  letter-spacing: -0.02em;
}
.word-sound {
  display: inline-flex;
  align-items: center;
  flex-shrink: 0;
  line-height: 1;
}
.word-sound .replay-button,
.word-sound a.replay-button {
  vertical-align: middle;
}
.phonetic {
  font-family: ui-sans-serif, system-ui, sans-serif;
  font-size: 1rem;
  color: #57534e;
  margin-bottom: 0.5rem;
}
.context-block {
  margin: 0.75rem 0 1.25rem;
}
.context-audio-row {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 0.35rem 0.45rem;
}
.context-label {
  font-size: 2rem;
  font-weight: 600;
  letter-spacing: -0.02em;
  line-height: 1.15;
  color: inherit;
}
.context-sound {
  display: inline-flex;
  align-items: center;
  line-height: 1;
}
.context-text {
  color: #57534e;
  font-style: italic;
}
.context-back .context-text,
.context-front.is-revealed .context-text {
  display: block;
  flex-basis: 100%;
  margin-top: 0.35rem;
  border-left: 2px solid #d6d3d1;
  padding-left: 0.75rem;
}
.context-front .context-text {
  display: none;
}
.context-front .show-btn {
  display: inline-block;
  margin-top: 0.45rem;
}
.context-front.is-revealed .show-btn {
  display: none;
}
.hint {
  margin-top: 2rem;
  font-size: 0.85rem;
  color: #a8a29e;
}
.section {
  margin-top: 1rem;
  padding-top: 0.75rem;
  border-top: 1px solid #e7e5e4;
}
.label {
  font-family: ui-sans-serif, system-ui, sans-serif;
  font-size: 0.7rem;
  text-transform: uppercase;
  letter-spacing: 0.08em;
  color: #78716c;
  margin-bottom: 0.35rem;
}
.body {
  white-space: pre-wrap;
}
.body.rich {
  white-space: normal;
}
.body.scene-image img,
.scene-img {
  display: block;
  max-width: min(100%, 18rem);
  max-height: 14rem;
  width: auto;
  height: auto;
  margin-top: 0;
  border-radius: 0.5rem;
  object-fit: contain;
}
.sense-list {
  display: flex;
  flex-direction: column;
  gap: 0.85rem;
}
.sense-group .pos-tag {
  font-family: ui-sans-serif, system-ui, sans-serif;
  font-size: 0.75rem;
  font-weight: 600;
  text-transform: lowercase;
  letter-spacing: 0.04em;
  color: #78716c;
  margin: 0 0 0.25rem;
}
.sense-group ol,
.example-list,
.translation-list {
  margin: 0;
  padding-left: 1.25rem;
}
.sense-group li,
.example-list li,
.translation-list li {
  margin: 0.35rem 0;
  padding-left: 0.15rem;
}
.example-list {
  list-style: disc;
}
.more-examples {
  margin-top: 0.35rem;
}
#show-more-examples {
  margin-top: 0.5rem;
}
.nightMode .sense-group .pos-tag,
.night_mode .sense-group .pos-tag {
  color: #a8a29e;
}
.show-btn {
  font-family: ui-sans-serif, system-ui, sans-serif;
  font-size: 0.85rem;
  padding: 0.45rem 0.9rem;
  border: 1px solid #d6d3d1;
  border-radius: 0.5rem;
  background: #fff;
  color: #292524;
  cursor: pointer;
}
.show-btn:hover {
  background: #f5f5f4;
}
.translation {
  margin-top: 0.5rem;
  font-weight: 500;
}
.translation-ai {
  margin-top: 0.75rem;
}
.pos-tag.ai-heading {
  text-transform: none;
  letter-spacing: 0.08em;
}
.nightMode .card, .night_mode .card {
  color: #f5f5f4;
  background: #1c1917;
}
.nightMode .phonetic, .night_mode .phonetic { color: #a8a29e; }
.nightMode .context-text, .night_mode .context-text { color: #a8a29e; }
.nightMode .context-back .context-text,
.night_mode .context-back .context-text,
.nightMode .context-front.is-revealed .context-text,
.night_mode .context-front.is-revealed .context-text {
  border-color: #44403c;
}
.nightMode .section, .night_mode .section { border-color: #44403c; }
.nightMode .label, .night_mode .label { color: #a8a29e; }
.nightMode .show-btn, .night_mode .show-btn {
  background: #292524;
  color: #f5f5f4;
  border-color: #57534e;
}
""".strip()


def _update_templates(ac: AnkiConnect, model_name: str) -> None:
    ac.invoke(
        "updateModelTemplates",
        model={
            "name": model_name,
            "templates": {
                "Recall": {
                    "Front": FRONT,
                    "Back": BACK,
                }
            },
        },
    )
    ac.invoke(
        "updateModelStyling",
        model={"name": model_name, "css": CSS},
    )


def _migrate_fields(ac: AnkiConnect, model_name: str, fields: list[str]) -> list[str]:
    """Drop Mnemonic/Associations, add missing fields, reorder toward FIELDS."""
    changes: list[str] = []

    for name in REMOVED_FIELDS:
        if name not in fields:
            continue
        try:
            ac.invoke(
                "modelFieldRemove",
                modelName=model_name,
                fieldName=name,
            )
            fields = [f for f in fields if f != name]
            changes.append(f"removed {name}")
        except AnkiConnectError as e:
            changes.append(f"could not remove {name}: {e}")

    for name in FIELDS:
        if name not in fields:
            index = len(fields)
            if "Translation" in fields:
                index = fields.index("Translation")
            ac.invoke(
                "modelFieldAdd",
                modelName=model_name,
                fieldName=name,
                index=index,
            )
            fields.insert(index, name)
            changes.append(f"added {name}")

    fields = ac.invoke("modelFieldNames", modelName=model_name) or fields
    for i, name in enumerate(FIELDS):
        if name not in fields:
            continue
        cur = fields.index(name)
        if cur != i:
            ac.invoke(
                "modelFieldReposition",
                modelName=model_name,
                fieldName=name,
                index=i,
            )
            fields.insert(i, fields.pop(cur))
            changes.append(f"moved {name}→{i}")

    return changes


def ensure_model(client: AnkiConnect | None = None) -> dict:
    cfg = get_config()
    model_name = cfg["anki_model_name"]
    deck = cfg["anki_deck"]
    ac = client or AnkiConnect()

    decks = ac.invoke("deckNames") or []
    if deck not in decks:
        ac.invoke("createDeck", deck=deck)

    models = ac.invoke("modelNames") or []
    if model_name not in models:
        ac.invoke(
            "createModel",
            modelName=model_name,
            inOrderFields=FIELDS,
            css=CSS,
            cardTemplates=[
                {
                    "Name": "Recall",
                    "Front": FRONT,
                    "Back": BACK,
                }
            ],
        )
        return {
            "ok": True,
            "created": True,
            "migrated": False,
            "model": model_name,
            "deck": deck,
            "fields": FIELDS,
            "missing_fields": [],
            "changes": ["model created"],
            "message": "model created",
        }

    fields = list(ac.invoke("modelFieldNames", modelName=model_name) or [])
    changes = _migrate_fields(ac, model_name, fields)
    _update_templates(ac, model_name)
    changes.append("templates/css synced")

    fields = list(ac.invoke("modelFieldNames", modelName=model_name) or [])
    missing = [f for f in FIELDS if f not in fields]
    return {
        "ok": True,
        "created": False,
        "migrated": bool(changes),
        "model": model_name,
        "deck": deck,
        "fields": fields,
        "legacy_fields_present": [f for f in LEGACY_FIELDS if f in fields],
        "missing_fields": missing,
        "changes": changes,
        "message": "model updated" if changes else "model already up to date",
    }


def main() -> None:
    try:
        result = ensure_model()
    except AnkiConnectError as e:
        print(json.dumps({"ok": False, "error": str(e)}, ensure_ascii=False))
        sys.exit(1)
    print(json.dumps(result, ensure_ascii=False, indent=2))


if __name__ == "__main__":
    main()
