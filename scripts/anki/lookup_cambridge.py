#!/usr/bin/env python3
"""Cambridge Dictionary lookup (US IPA + audio + defs + RU) without Anki.

Same fetch path as create_empty_note.py / anki-create-card skill.
Used by the viewer context-menu Cambridge panel.

Usage (from repo root):
  python3 scripts/anki/lookup_cambridge.py --lemma huddle
"""

from __future__ import annotations

import argparse
import base64
import json
import sys

from cambridge import (
    CambridgeError,
    download_audio,
    fetch_entry,
    format_definitions,
    format_examples,
    format_translations,
)


def lookup(lemma: str, *, include_audio: bool = True) -> dict:
    lemma = lemma.strip().lower()
    if not lemma:
        raise ValueError("lemma is required")

    entry = fetch_entry(lemma)
    audio_b64 = ""
    if include_audio and entry.audio_us_url:
        try:
            audio_b64 = base64.b64encode(download_audio(entry.audio_us_url)).decode(
                "ascii"
            )
        except CambridgeError:
            audio_b64 = ""

    return {
        "ok": True,
        "lemma": entry.lemma,
        "phonetic_us": entry.phonetic_us,
        "audio_us_url": entry.audio_us_url,
        "audio_us_base64": audio_b64,
        "senses": [
            {
                "pos": s.pos,
                "definition": s.definition,
                "examples": list(s.examples),
            }
            for s in entry.senses
        ],
        "corpus_examples": list(entry.corpus_examples),
        "translations_ru": list(entry.translations_ru),
        # Same HTML as Anki card fields (for reuse / debugging).
        "definitions": format_definitions(entry.senses),
        "examples": format_examples(entry.senses, entry.corpus_examples),
        "translation": format_translations(entry.translations_ru),
        "source": "cambridge",
    }


def main() -> None:
    ap = argparse.ArgumentParser(
        description="Look up a lemma on Cambridge Dictionary (US)"
    )
    ap.add_argument("--lemma", required=True)
    ap.add_argument(
        "--no-audio",
        action="store_true",
        help="skip downloading US mp3 (faster; no playable audio bytes)",
    )
    args = ap.parse_args()
    try:
        result = lookup(args.lemma, include_audio=not args.no_audio)
    except (CambridgeError, ValueError) as e:
        print(json.dumps({"ok": False, "error": str(e)}, ensure_ascii=False))
        sys.exit(1)
    print(json.dumps(result, ensure_ascii=False, indent=2))


if __name__ == "__main__":
    main()
