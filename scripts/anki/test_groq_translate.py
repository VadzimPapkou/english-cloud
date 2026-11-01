#!/usr/bin/env python3
"""Offline unit checks for Groq gloss parsing + AI translation HTML merge."""

from __future__ import annotations

import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))

from groq_translate import GroqError, parse_glosses_payload
from update_note_fields import (
    format_ai_translations,
    merge_translation_with_ai,
    refresh_cambridge_translation,
    strip_ai_translations,
)


def test_parse_glosses_json_object() -> None:
    out = parse_glosses_payload(
        '{"glosses":["ястреб","глазеть"]}',
        expected=2,
    )
    assert out == ["ястреб", "глазеть"]


def test_parse_glosses_fenced_and_trim() -> None:
    out = parse_glosses_payload(
        '```json\n{"glosses":["a","b","c","extra"]}\n```',
        expected=3,
    )
    assert out == ["a", "b", "c"]


def test_parse_glosses_rejects_empty() -> None:
    try:
        parse_glosses_payload('{"glosses":[]}', expected=1)
    except GroqError:
        return
    raise AssertionError("expected GroqError")


def test_merge_keeps_cambridge_and_replaces_ai() -> None:
    cambridge = '<ul class="translation-list"><li>аптекарь</li></ul>'
    first = merge_translation_with_ai(cambridge, ["фармацевт"])
    assert "аптекарь" in first
    assert "translation-ai" in first
    assert "фармацевт" in first
    second = merge_translation_with_ai(first, ["провизор"])
    assert "аптекарь" in second
    assert "провизор" in second
    assert "фармацевт" not in second
    assert strip_ai_translations(second) == cambridge


def test_refresh_preserves_ai() -> None:
    existing = merge_translation_with_ai("old", ["ии"])
    refreshed = refresh_cambridge_translation(existing, "new-cam")
    assert refreshed.startswith("new-cam")
    assert "ии" in refreshed
    assert "old" not in refreshed


def test_format_ai_block() -> None:
    html = format_ai_translations(["один", "два"])
    assert 'class="translation-ai sense-group"' in html
    assert ">AI<" in html
    assert "<li>один</li>" in html


def main() -> None:
    tests = [
        test_parse_glosses_json_object,
        test_parse_glosses_fenced_and_trim,
        test_parse_glosses_rejects_empty,
        test_merge_keeps_cambridge_and_replaces_ai,
        test_refresh_preserves_ai,
        test_format_ai_block,
    ]
    for fn in tests:
        fn()
        print(f"ok {fn.__name__}")
    print(f"passed {len(tests)}")


if __name__ == "__main__":
    main()
