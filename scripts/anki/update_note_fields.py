#!/usr/bin/env python3
"""Update Anki note fields (for anki-fill-card skill).

Usage:
  python3 scripts/anki/update_note_fields.py --note-id 123 --morphology "..." ...
  python3 scripts/anki/update_note_fields.py --lemma apothecary --translation "..."
  python3 scripts/anki/update_note_fields.py --lemma gawk \\
    --mnemonic "hawk → …" --mnemonic-image /path/to/hawk.jpg
  python3 scripts/anki/update_note_fields.py --lemma skewer \\
    --mnemonic "" --image /path/to/skewer.png
  python3 scripts/anki/update_note_fields.py --lemma abduction \\
    --context "They're saying abductions are on the rise." \\
    --context-audio tmp/context-clips/context_abduction_s01e01.mp3
  python3 scripts/anki/update_note_fields.py --lemma WORD \\
    --translation-ai "глосс sense 1" --translation-ai "глосс sense 2"
"""

from __future__ import annotations

import argparse
import base64
import html
import json
import re
import sys
from pathlib import Path

from anki_connect import AnkiConnect, AnkiConnectError
from env_util import get_config

FIELD_FLAGS = {
    "phonetic": "Phonetic",
    "sound": "Sound",
    "definitions": "Definitions",
    "examples": "Examples",
    "mnemonic": "Mnemonic",
    "origin": "Origin",
    "translation": "Translation",
    "context": "Context",
    "word": "Word",
    # legacy (still on some notes)
    "morphology": "Morphology",
    "etymology": "Etymology",
}

_IMG_TAG_RE = re.compile(
    r"(?:<br\s*/?>\s*)?<img\b[^>]*>",
    re.IGNORECASE,
)
_SOUND_TAG_RE = re.compile(r"\[sound:[^\]]+\]", re.IGNORECASE)
# Agent-authored RU glosses live in this block; Cambridge content stays outside.
_AI_TRANSLATION_BLOCK_RE = re.compile(
    r"(?:<br\s*/?>\s*)?<div\b[^>]*\btranslation-ai\b[^>]*>[\s\S]*?</div>\s*",
    re.IGNORECASE,
)
_AUDIO_EXTS = {".mp3", ".ogg", ".wav", ".m4a"}


def strip_ai_translations(text: str) -> str:
    """Remove agent AI translation block(s); keep Cambridge (or other) content."""
    return _AI_TRANSLATION_BLOCK_RE.sub("", text or "").strip()


def extract_ai_translation_block(text: str) -> str:
    """First AI translation <div>…</div>, or empty."""
    m = _AI_TRANSLATION_BLOCK_RE.search(text or "")
    if not m:
        return ""
    inner = re.search(
        r"<div\b[^>]*\btranslation-ai\b[^>]*>[\s\S]*?</div>",
        m.group(0),
        re.IGNORECASE,
    )
    return (inner.group(0) if inner else "").strip()


def format_ai_translations(glosses: list[str]) -> str:
    """HTML block of AI RU glosses under one pos-style AI heading."""
    cleaned = [g.strip() for g in glosses if g and g.strip()]
    if not cleaned:
        return ""
    items = "".join(f"<li>{html.escape(g)}</li>" for g in cleaned)
    # Heading is <p>, not <div>, so the single-level translation-ai regex stays valid.
    return (
        '<div class="translation-ai sense-group">'
        '<p class="pos-tag ai-heading">AI</p>'
        f'<ul class="translation-list">{items}</ul>'
        "</div>"
    )


def merge_translation_with_ai(existing_or_cambridge: str, glosses: list[str]) -> str:
    """Keep non-AI translation text; replace any prior AI block with new glosses."""
    base = strip_ai_translations(existing_or_cambridge)
    ai = format_ai_translations(glosses)
    if not ai:
        return base
    return f"{base}<br>{ai}" if base else ai


def refresh_cambridge_translation(existing: str, cambridge: str) -> str:
    """On Cambridge re-fetch: write new Cambridge glosses, preserve prior AI block."""
    ai = extract_ai_translation_block(existing)
    base = (cambridge or "").strip()
    if not ai:
        return base
    return f"{base}<br>{ai}" if base else ai


def find_note_id(ac: AnkiConnect, lemma: str) -> int:
    cfg = get_config()
    found = ac.invoke(
        "findNotes",
        query=f'deck:"{cfg["anki_deck"]}" Word:"{lemma.strip().lower()}"',
    ) or []
    if not found:
        raise ValueError(f"no Anki note found for lemma={lemma!r} in deck {cfg['anki_deck']}")
    return int(found[0])


def _safe_media_stem(lemma: str, *, prefix: str) -> str:
    slug = re.sub(r"[^a-z0-9]+", "_", lemma.strip().lower()).strip("_") or "word"
    return f"{prefix}_{slug}"


def store_image_file(
    ac: AnkiConnect,
    lemma: str,
    image_path: Path,
    *,
    prefix: str,
    index: int | None = None,
) -> str:
    if not image_path.is_file():
        raise ValueError(f"image not found: {image_path}")
    ext = image_path.suffix.lower()
    if ext not in {".png", ".jpg", ".jpeg", ".gif", ".webp"}:
        raise ValueError(f"unsupported image type: {ext or '(none)'}")
    if ext == ".jpeg":
        ext = ".jpg"
    stem = _safe_media_stem(lemma, prefix=prefix)
    if index is not None:
        stem = f"{stem}_{index}"
    filename = f"{stem}{ext}"
    data = image_path.read_bytes()
    ac.invoke(
        "storeMediaFile",
        filename=filename,
        data=base64.b64encode(data).decode("ascii"),
    )
    return filename


def store_audio_file(
    ac: AnkiConnect,
    lemma: str,
    audio_path: Path,
    *,
    prefix: str = "context",
) -> str:
    if not audio_path.is_file():
        raise ValueError(f"audio not found: {audio_path}")
    ext = audio_path.suffix.lower()
    if ext not in _AUDIO_EXTS:
        raise ValueError(f"unsupported audio type: {ext or '(none)'}")
    filename = f"{_safe_media_stem(lemma, prefix=prefix)}{ext}"
    data = audio_path.read_bytes()
    ac.invoke(
        "storeMediaFile",
        filename=filename,
        data=base64.b64encode(data).decode("ascii"),
    )
    return filename


def strip_images(text: str) -> str:
    return _IMG_TAG_RE.sub("", text or "").strip()


def strip_sounds(text: str) -> str:
    return _SOUND_TAG_RE.sub("", text or "").strip()


_CONTEXT_WRAP_RE = re.compile(
    r"</?span\b[^>]*\bcontext-(?:sound|text)\b[^>]*>",
    re.IGNORECASE,
)


def strip_context_markup(text: str) -> str:
    """Remove context-sound/text wrappers and leftover breaks; keep plain line."""
    t = _CONTEXT_WRAP_RE.sub("", text or "")
    t = strip_sounds(t)
    t = re.sub(r"<br\s*/?>", " ", t, flags=re.IGNORECASE)
    t = re.sub(r"<[^>]+>", "", t)
    return re.sub(r"\s+", " ", t).strip()


def extract_context_sound(text: str) -> str | None:
    """Filename from first [sound:…] in Context, if any."""
    m = _SOUND_TAG_RE.search(text or "")
    if not m:
        return None
    inner = m.group(0)
    name = re.search(r"\[sound:([^\]]+)\]", inner, re.IGNORECASE)
    return name.group(1).strip() if name else None


def compose_context(text: str, audio_filename: str | None = None) -> str:
    """Context field: playable sound + separately hideable text spans."""
    line = strip_context_markup(text or "")
    parts: list[str] = []
    if audio_filename:
        parts.append(f'<span class="context-sound">[sound:{audio_filename}]</span>')
    if line:
        parts.append(f'<span class="context-text">{html.escape(line)}</span>')
    return "".join(parts)


def compose_images(
    text: str,
    image_filenames: list[str] | str | None = None,
    *,
    css_class: str = "mnemonic-img",
) -> str:
    text = (text or "").strip()
    if isinstance(image_filenames, str):
        image_filenames = [image_filenames]
    images = [f for f in (image_filenames or []) if f]
    if not images:
        return text
    imgs = "<br>".join(
        f'<img src="{name}" class="{css_class}" alt="">' for name in images
    )
    return f"{text}<br>{imgs}" if text else imgs


def compose_mnemonic(
    text: str,
    image_filenames: list[str] | str | None = None,
) -> str:
    return compose_images(text, image_filenames, css_class="mnemonic-img")


def _field_value(ac: AnkiConnect, note_id: int, field: str) -> str:
    info = (ac.invoke("notesInfo", notes=[note_id]) or [None])[0] or {}
    fields = info.get("fields") or {}
    return ((fields.get(field) or {}).get("value") or "")


def _normalize_image_paths(
    single: str | Path | None,
    many: list[str | Path] | None,
) -> list[Path]:
    paths: list[Path] = []
    if single is not None:
        paths.append(Path(single))
    for p in many or []:
        paths.append(Path(p))
    return paths


def _store_paths(
    ac: AnkiConnect,
    lemma: str,
    paths: list[Path],
    *,
    prefix: str,
) -> list[str]:
    stored: list[str] = []
    multi = len(paths) > 1
    for i, path in enumerate(paths, start=1):
        stored.append(
            store_image_file(
                ac,
                lemma,
                path,
                prefix=prefix,
                index=i if multi else None,
            )
        )
    return stored


def update_fields(
    *,
    note_id: int | None = None,
    lemma: str | None = None,
    fields: dict[str, str],
    mnemonic_image: str | Path | None = None,
    mnemonic_images: list[str | Path] | None = None,
    image_file: str | Path | None = None,
    image_files: list[str | Path] | None = None,
    context_audio: str | Path | None = None,
    translation_ai: list[str] | None = None,
) -> dict:
    ac = AnkiConnect()
    if note_id is None:
        if not lemma:
            raise ValueError("note_id or lemma required")
        note_id = find_note_id(ac, lemma)

    payload_fields = {k: v for k, v in fields.items() if v is not None}

    mnemonic_paths = _normalize_image_paths(mnemonic_image, mnemonic_images)
    scene_paths = _normalize_image_paths(image_file, image_files)
    stored_mnemonic: list[str] = []
    stored_scene: list[str] = []
    stored_context_audio: str | None = None

    if mnemonic_paths or scene_paths or context_audio:
        if not lemma:
            info = (ac.invoke("notesInfo", notes=[note_id]) or [None])[0] or {}
            lemma = ((info.get("fields") or {}).get("Word") or {}).get("value") or "word"

    if mnemonic_paths:
        stored_mnemonic = _store_paths(ac, lemma, mnemonic_paths, prefix="mnemonic")
        text = payload_fields.get("Mnemonic")
        if text is None:
            text = strip_images(_field_value(ac, note_id, "Mnemonic"))
        else:
            text = strip_images(text)
        payload_fields["Mnemonic"] = compose_images(
            text, stored_mnemonic, css_class="mnemonic-img"
        )

    if scene_paths:
        stored_scene = _store_paths(ac, lemma, scene_paths, prefix="image")
        # standalone Image field is images only (ignore any prior text)
        payload_fields["Image"] = compose_images(
            "", stored_scene, css_class="scene-img"
        )

    if context_audio is not None:
        stored_context_audio = store_audio_file(
            ac, lemma, Path(context_audio), prefix="context"
        )
        text = payload_fields.get("Context")
        if text is None:
            text = _field_value(ac, note_id, "Context")
        payload_fields["Context"] = compose_context(text, stored_context_audio)
    elif "Context" in payload_fields:
        # Text-only update: keep existing sound, wrap for front/back template.
        existing = _field_value(ac, note_id, "Context")
        payload_fields["Context"] = compose_context(
            payload_fields["Context"],
            extract_context_sound(existing) or extract_context_sound(
                payload_fields["Context"]
            ),
        )

    if translation_ai is not None:
        if "Translation" in payload_fields:
            base = payload_fields["Translation"]
        else:
            base = _field_value(ac, note_id, "Translation")
        payload_fields["Translation"] = merge_translation_with_ai(base, translation_ai)

    if not payload_fields:
        raise ValueError("no fields to update")

    ac.invoke("updateNoteFields", note={"id": note_id, "fields": payload_fields})
    info = (ac.invoke("notesInfo", notes=[note_id]) or [None])[0]
    return {
        "ok": True,
        "note_id": note_id,
        "fields": payload_fields,
        "mnemonic_image": stored_mnemonic[0] if len(stored_mnemonic) == 1 else None,
        "mnemonic_images": stored_mnemonic or None,
        "image": stored_scene[0] if len(stored_scene) == 1 else None,
        "images": stored_scene or None,
        "context_audio": stored_context_audio,
        "translation_ai": [g.strip() for g in (translation_ai or []) if g and g.strip()]
        or None,
        "note": info,
    }


def main() -> None:
    ap = argparse.ArgumentParser()
    ap.add_argument("--note-id", type=int)
    ap.add_argument("--lemma")
    ap.add_argument(
        "--mnemonic-image",
        action="append",
        dest="mnemonic_images",
        help="path to mnemonic scene image; repeat for several senses. "
        "Stored in Anki media, appended inside Mnemonic as <img>",
    )
    ap.add_argument(
        "--image",
        action="append",
        dest="image_files",
        help="path to standalone meaning image → Image field (not Mnemonic). "
        "Repeat for several. Prefer this when there is no good mnemonic.",
    )
    ap.add_argument(
        "--clear-image",
        action="store_true",
        help="clear the Image field",
    )
    ap.add_argument(
        "--context-audio",
        help="path to context clip (mp3/ogg/wav/m4a). Stored in Anki media "
        "and appended inside Context as [sound:…]. Pair with --context text.",
    )
    ap.add_argument(
        "--translation-ai",
        action="append",
        dest="translation_ai",
        help="RU gloss for one Cambridge definition (AI). Repeat per sense. "
        "Appends/replaces the AI block only; does not wipe Cambridge Translation. "
        "Prefer this over --translation.",
    )
    for flag in FIELD_FLAGS:
        ap.add_argument(f"--{flag}")
    args = ap.parse_args()

    fields = {}
    for flag, anki_name in FIELD_FLAGS.items():
        val = getattr(args, flag)
        if val is not None:
            fields[anki_name] = val
    if args.clear_image:
        fields["Image"] = ""

    try:
        result = update_fields(
            note_id=args.note_id,
            lemma=args.lemma,
            fields=fields,
            mnemonic_images=args.mnemonic_images,
            image_files=args.image_files,
            context_audio=args.context_audio,
            translation_ai=args.translation_ai,
        )
    except (AnkiConnectError, ValueError) as e:
        print(json.dumps({"ok": False, "error": str(e)}, ensure_ascii=False))
        sys.exit(1)
    print(json.dumps(result, ensure_ascii=False, indent=2))


if __name__ == "__main__":
    main()
