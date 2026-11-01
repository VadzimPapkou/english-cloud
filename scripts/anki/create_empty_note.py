#!/usr/bin/env python3
"""Create/update an Anki vocab note from Cambridge (US audio + IPA + defs).

Same entrypoint for Cursor skill and viewer “create card” API.

Usage (from repo root):
  python3 scripts/anki/create_empty_note.py --lemma huddle [--context "..."] [--user Default]
  npm run anki:create -- --lemma huddle

Fills Word, Phonetic, Sound, Definitions, Examples, Translation (RU from Cambridge).
Leaves Mnemonic / Image / Origin empty for the agent / anki-fill-card skill.
"""

from __future__ import annotations

import argparse
import base64
import json
import os
import re
import sys

from anki_connect import AnkiConnect, AnkiConnectError
from cambridge import (
    CambridgeError,
    download_audio,
    fetch_entry,
    format_definitions,
    format_examples,
    format_translations,
)
from db_util import connect, get_user_id, upsert_user_word
from ensure_model import ensure_model
from env_util import get_config
from update_note_fields import compose_context, refresh_cambridge_translation


def _safe_media_name(lemma: str) -> str:
    slug = re.sub(r"[^a-z0-9]+", "_", lemma.strip().lower()).strip("_") or "word"
    return f"cambridge_us_{slug}.mp3"


def _store_us_audio(ac: AnkiConnect, lemma: str, audio_url: str) -> str:
    data = download_audio(audio_url)
    filename = _safe_media_name(lemma)
    ac.invoke(
        "storeMediaFile",
        filename=filename,
        data=base64.b64encode(data).decode("ascii"),
    )
    return f"[sound:{filename}]"


def _find_note_id(ac: AnkiConnect, deck: str, lemma: str) -> int | None:
    found = ac.invoke(
        "findNotes",
        query=f'deck:"{deck}" Word:"{lemma}"',
    ) or []
    return int(found[0]) if found else None


def create_empty_note(
    lemma: str,
    *,
    context: str = "",
    user: str = "Default",
    allow_duplicate: bool = False,
    mnemonic: str = "",
) -> dict:
    cfg = get_config()
    lemma = lemma.strip().lower()
    if not lemma:
        raise ValueError("lemma is required")

    entry = fetch_entry(lemma)
    definitions = format_definitions(entry.senses)
    examples = format_examples(entry.senses, entry.corpus_examples)
    cambridge_translation = format_translations(entry.translations_ru)

    ac = AnkiConnect()
    ensure_model(ac)
    sound = _store_us_audio(ac, lemma, entry.audio_us_url)

    existing_id = _find_note_id(ac, cfg["anki_deck"], lemma)
    # On refresh, keep agent AI glosses; only replace the Cambridge portion.
    existing_translation = ""
    if existing_id is not None:
        try:
            info0 = (ac.invoke("notesInfo", notes=[existing_id]) or [None])[0] or {}
            existing_translation = (
                ((info0.get("fields") or {}).get("Translation") or {}).get("value") or ""
            )
        except AnkiConnectError:
            existing_translation = ""
    translation = refresh_cambridge_translation(existing_translation, cambridge_translation)

    cambridge_fields = {
        "Word": lemma,
        "Phonetic": entry.phonetic_us,
        "Sound": sound,
        "Definitions": definitions,
        "Examples": examples,
        "Translation": translation,
    }
    # Agent-filled fields: set on create; on update only when explicitly passed.
    optional_fields: dict[str, str] = {}
    if mnemonic.strip():
        optional_fields["Mnemonic"] = mnemonic.strip()
    context_html = compose_context(context) if context.strip() else ""
    if context_html:
        optional_fields["Context"] = context_html

    create_fields = {
        **cambridge_fields,
        "Mnemonic": mnemonic.strip(),
        "Context": context_html,
        **optional_fields,
    }

    note = {
        "deckName": cfg["anki_deck"],
        "modelName": cfg["anki_model_name"],
        "fields": create_fields,
        "options": {
            "allowDuplicate": allow_duplicate,
            "duplicateScope": "deck",
        },
        "tags": ["english-vocab", "cambridge"],
    }

    created = False
    if existing_id is not None and not allow_duplicate:
        note_id = existing_id
        update_fields = {**cambridge_fields, **optional_fields}
        ac.invoke("updateNoteFields", note={"id": note_id, "fields": update_fields})
        # Refresh tags: drop empty, ensure cambridge
        try:
            info = (ac.invoke("notesInfo", notes=[note_id]) or [None])[0] or {}
            tags = [t for t in (info.get("tags") or []) if t != "empty"]
            if "cambridge" not in tags:
                tags.append("cambridge")
            if "english-vocab" not in tags:
                tags.append("english-vocab")
            ac.invoke("updateNoteTags", note=note_id, tags=" ".join(tags))
        except AnkiConnectError:
            pass
    else:
        try:
            note_id = int(ac.invoke("addNote", note=note))
            created = True
        except AnkiConnectError as e:
            if "duplicate" not in str(e).lower():
                raise
            note_id = _find_note_id(ac, cfg["anki_deck"], lemma)
            if note_id is None:
                raise
            # Duplicate race: preserve any AI block that landed on the other note.
            try:
                info_d = (ac.invoke("notesInfo", notes=[note_id]) or [None])[0] or {}
                existing_d = (
                    ((info_d.get("fields") or {}).get("Translation") or {}).get("value")
                    or ""
                )
                cambridge_fields["Translation"] = refresh_cambridge_translation(
                    existing_d, cambridge_translation
                )
            except AnkiConnectError:
                pass
            update_fields = {**cambridge_fields, **optional_fields}
            ac.invoke("updateNoteFields", note={"id": note_id, "fields": update_fields})

    # In english-cloud, Next.js owns Postgres user_words. Skip sqlite when
    # SKIP_VOCAB_DB=1 or VOCAB_DB_PATH is unset/missing.
    skip_db = os.environ.get("SKIP_VOCAB_DB", "").lower() in ("1", "true", "yes")
    if not skip_db:
        try:
            con = connect()
            try:
                user_id = get_user_id(con, user)
                upsert_user_word(
                    con,
                    user_id=user_id,
                    lemma=lemma,
                    status="learning",
                    anki_note_id=note_id,
                )
            finally:
                con.close()
        except FileNotFoundError:
            pass

    return {
        "ok": True,
        "created": created,
        "note_id": note_id,
        "lemma": lemma,
        "user": user,
        "deck": cfg["anki_deck"],
        "status": "learning",
        "phonetic": entry.phonetic_us,
        "audio_url": entry.audio_us_url,
        "sound": sound,
        "definitions": definitions,
        "examples": examples,
        "translation": translation,
        "mnemonic": mnemonic.strip(),
        "source": "cambridge",
    }


def main() -> None:
    ap = argparse.ArgumentParser(
        description="Create Anki vocab note from Cambridge Dictionary (US)"
    )
    ap.add_argument("--lemma", required=True)
    ap.add_argument("--context", default="")
    ap.add_argument("--user", default="Default")
    ap.add_argument("--allow-duplicate", action="store_true")
    ap.add_argument(
        "--mnemonic",
        default="",
        help="optional; normally left empty for anki-fill-card skill",
    )
    args = ap.parse_args()
    try:
        result = create_empty_note(
            args.lemma,
            context=args.context,
            user=args.user,
            allow_duplicate=args.allow_duplicate,
            mnemonic=args.mnemonic,
        )
    except (AnkiConnectError, CambridgeError, ValueError, FileNotFoundError) as e:
        print(json.dumps({"ok": False, "error": str(e)}, ensure_ascii=False))
        sys.exit(1)
    print(json.dumps(result, ensure_ascii=False, indent=2))


if __name__ == "__main__":
    main()
