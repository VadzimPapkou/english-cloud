#!/usr/bin/env python3
"""Create/update an Anki vocab note from Cambridge + Groq AI RU glosses.

Usage (from repo root):
  python3 scripts/anki/create_empty_note.py --lemma huddle [--context "..."] [--user Default]
  python3 scripts/anki/create_empty_note.py --lemma huddle --payload-only
  npm run anki:create -- --lemma huddle

Default: writes via AnkiConnect.
--payload-only: enrich only (no Anki); returns fields + media base64 for the browser client.
"""

from __future__ import annotations

import argparse
import base64
import json
import re
import sys
from pathlib import Path

from anki_connect import AnkiConnect, AnkiConnectError
from cambridge import (
    CambridgeError,
    download_audio,
    fetch_entry,
    format_definitions,
    format_examples,
    format_translations,
)
from ensure_model import ensure_model
from env_util import get_config
from groq_translate import GroqError, translate_sentence, translate_senses
from update_note_fields import (
    compose_context,
    merge_translation_with_ai,
    refresh_cambridge_translation,
    store_audio_file,
)


def _safe_media_name(lemma: str) -> str:
    slug = re.sub(r"[^a-z0-9]+", "_", lemma.strip().lower()).strip("_") or "word"
    return f"cambridge_us_{slug}.mp3"


def _safe_context_name(lemma: str, ext: str) -> str:
    slug = re.sub(r"[^a-z0-9]+", "_", lemma.strip().lower()).strip("_") or "word"
    return f"context_{slug}{ext}"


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


def _enrich(
    lemma: str,
    *,
    context: str = "",
    skip_ai: bool = False,
) -> tuple[dict, list[str], str | None, str]:
    """Cambridge + Groq → field texts (Sound/Context audio filled by caller)."""
    entry = fetch_entry(lemma)
    definitions = format_definitions(entry.senses)
    examples = format_examples(entry.senses, entry.corpus_examples)
    cambridge_translation = format_translations(entry.translations_ru)

    ai_glosses: list[str] = []
    ai_error: str | None = None
    context_translation = ""
    if not skip_ai:
        try:
            ai_glosses = translate_senses(lemma, entry.senses, context=context)
        except GroqError as e:
            ai_error = str(e)
        if context.strip():
            try:
                context_translation = translate_sentence(context)
            except GroqError as e:
                if ai_error:
                    ai_error = f"{ai_error}; sentence: {e}"
                else:
                    ai_error = str(e)

    translation = merge_translation_with_ai(cambridge_translation, ai_glosses) if ai_glosses else cambridge_translation

    return (
        {
            "entry": entry,
            "definitions": definitions,
            "examples": examples,
            "translation": translation,
            "cambridge_translation": cambridge_translation,
            "context_translation": context_translation,
        },
        ai_glosses,
        ai_error,
        context_translation,
    )


def build_payload(
    lemma: str,
    *,
    context: str = "",
    context_audio: str | Path | None = None,
    user: str = "Default",
    skip_ai: bool = False,
) -> dict:
    """Enrich without Anki — browser client stores media + addNote."""
    cfg = get_config()
    lemma = lemma.strip().lower()
    if not lemma:
        raise ValueError("lemma is required")

    enriched, ai_glosses, ai_error, context_translation = _enrich(
        lemma, context=context, skip_ai=skip_ai
    )
    entry = enriched["entry"]
    us_audio = download_audio(entry.audio_us_url)
    us_filename = _safe_media_name(lemma)

    media: list[dict] = [
        {
            "filename": us_filename,
            "data": base64.b64encode(us_audio).decode("ascii"),
            "role": "sound",
        }
    ]

    context_filename: str | None = None
    if context_audio is not None:
        path = Path(context_audio)
        if not path.is_file():
            raise FileNotFoundError(f"context audio not found: {path}")
        ext = path.suffix.lower() or ".wav"
        context_filename = _safe_context_name(lemma, ext)
        media.append(
            {
                "filename": context_filename,
                "data": base64.b64encode(path.read_bytes()).decode("ascii"),
                "role": "context",
            }
        )

    context_html = (
        compose_context(context, context_filename)
        if (context.strip() or context_filename)
        else ""
    )

    fields = {
        "Word": lemma,
        "Phonetic": entry.phonetic_us,
        "Sound": f"[sound:{us_filename}]",
        "Definitions": enriched["definitions"],
        "Examples": enriched["examples"],
        "Translation": enriched["translation"],
        "Context": context_html,
        "ContextTranslation": context_translation,
        "Image": "",
        "Origin": "",
    }

    return {
        "ok": True,
        "payload_only": True,
        "created": False,
        "note_id": None,
        "lemma": lemma,
        "user": user,
        "deck": cfg["anki_deck"],
        "model": cfg["anki_model_name"],
        "fields": fields,
        "media": media,
        "tags": ["english-vocab", "cambridge"],
        "status": "learning",
        "phonetic": entry.phonetic_us,
        "audio_url": entry.audio_us_url,
        "definitions": enriched["definitions"],
        "examples": enriched["examples"],
        "translation": enriched["translation"],
        "translation_ai": ai_glosses or None,
        "context_translation": context_translation or None,
        "ai_error": ai_error,
        "context_audio": context_filename,
        "source": "cambridge+groq"
        if (ai_glosses or context_translation)
        else "cambridge",
    }


def create_empty_note(
    lemma: str,
    *,
    context: str = "",
    context_audio: str | Path | None = None,
    user: str = "Default",
    allow_duplicate: bool = False,
    skip_ai: bool = False,
) -> dict:
    cfg = get_config()
    lemma = lemma.strip().lower()
    if not lemma:
        raise ValueError("lemma is required")

    enriched, ai_glosses, ai_error, context_translation = _enrich(
        lemma, context=context, skip_ai=skip_ai
    )
    entry = enriched["entry"]
    definitions = enriched["definitions"]
    examples = enriched["examples"]
    cambridge_translation = enriched["cambridge_translation"]

    ac = AnkiConnect()
    ensure_model(ac)
    sound = _store_us_audio(ac, lemma, entry.audio_us_url)

    existing_id = _find_note_id(ac, cfg["anki_deck"], lemma)
    # On refresh, keep prior AI glosses unless Groq returned new ones.
    existing_translation = ""
    existing_context_translation = ""
    if existing_id is not None:
        try:
            info0 = (ac.invoke("notesInfo", notes=[existing_id]) or [None])[0] or {}
            fields0 = info0.get("fields") or {}
            existing_translation = (
                (fields0.get("Translation") or {}).get("value") or ""
            )
            existing_context_translation = (
                (fields0.get("ContextTranslation") or {}).get("value") or ""
            )
        except AnkiConnectError:
            existing_translation = ""
            existing_context_translation = ""
    translation = refresh_cambridge_translation(existing_translation, cambridge_translation)
    if ai_glosses:
        translation = merge_translation_with_ai(translation, ai_glosses)
    if not context_translation:
        context_translation = existing_context_translation.strip()

    cambridge_fields = {
        "Word": lemma,
        "Phonetic": entry.phonetic_us,
        "Sound": sound,
        "Definitions": definitions,
        "Examples": examples,
        "Translation": translation,
    }
    optional_fields: dict[str, str] = {}
    stored_context_audio: str | None = None
    if context_audio is not None:
        stored_context_audio = store_audio_file(
            ac, lemma, Path(context_audio), prefix="context"
        )
    context_html = (
        compose_context(context, stored_context_audio)
        if (context.strip() or stored_context_audio)
        else ""
    )
    if context_html:
        optional_fields["Context"] = context_html
    if context_translation:
        optional_fields["ContextTranslation"] = context_translation

    create_fields = {
        **cambridge_fields,
        "Context": context_html,
        "ContextTranslation": context_translation,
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
            try:
                info_d = (ac.invoke("notesInfo", notes=[note_id]) or [None])[0] or {}
                existing_d = (
                    ((info_d.get("fields") or {}).get("Translation") or {}).get("value")
                    or ""
                )
                merged = refresh_cambridge_translation(existing_d, cambridge_translation)
                if ai_glosses:
                    merged = merge_translation_with_ai(merged, ai_glosses)
                cambridge_fields["Translation"] = merged
            except AnkiConnectError:
                pass
            update_fields = {**cambridge_fields, **optional_fields}
            ac.invoke("updateNoteFields", note={"id": note_id, "fields": update_fields})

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
        "translation_ai": ai_glosses or None,
        "context_translation": context_translation or None,
        "ai_error": ai_error,
        "context_audio": stored_context_audio,
        "source": "cambridge+groq"
        if (ai_glosses or context_translation)
        else "cambridge",
    }


def main() -> None:
    ap = argparse.ArgumentParser(
        description="Create Anki vocab note from Cambridge + Groq AI RU glosses"
    )
    ap.add_argument("--lemma", required=True)
    ap.add_argument("--context", default="")
    ap.add_argument(
        "--context-audio",
        help="path to context clip (wav/mp3/ogg/m4a) from the episode subtitle",
    )
    ap.add_argument("--user", default="Default")
    ap.add_argument("--allow-duplicate", action="store_true")
    ap.add_argument(
        "--skip-ai",
        action="store_true",
        help="skip Groq AI glosses (Cambridge Translation only)",
    )
    ap.add_argument(
        "--payload-only",
        action="store_true",
        help="enrich only; return fields+media for browser AnkiConnect (no Anki write)",
    )
    args = ap.parse_args()
    try:
        if args.payload_only:
            result = build_payload(
                args.lemma,
                context=args.context,
                context_audio=args.context_audio,
                user=args.user,
                skip_ai=args.skip_ai,
            )
        else:
            result = create_empty_note(
                args.lemma,
                context=args.context,
                context_audio=args.context_audio,
                user=args.user,
                allow_duplicate=args.allow_duplicate,
                skip_ai=args.skip_ai,
            )
    except (AnkiConnectError, CambridgeError, ValueError, FileNotFoundError) as e:
        print(json.dumps({"ok": False, "error": str(e)}, ensure_ascii=False))
        sys.exit(1)
    print(json.dumps(result, ensure_ascii=False, indent=2))


if __name__ == "__main__":
    main()
