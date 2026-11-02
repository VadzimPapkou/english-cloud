#!/usr/bin/env python3
"""RU glosses + sentence translation via Groq Chat Completions."""

from __future__ import annotations

import json
import os
import re
import urllib.error
import urllib.request

from cambridge import Sense
from env_util import load_dotenv

GROQ_URL = "https://api.groq.com/openai/v1/chat/completions"
DEFAULT_MODEL = "llama-3.3-70b-versatile"
_FENCE_RE = re.compile(r"^```(?:json)?\s*|\s*```$", re.IGNORECASE | re.MULTILINE)


class GroqError(RuntimeError):
    pass


def _model() -> str:
    return (os.environ.get("GROQ_MODEL") or DEFAULT_MODEL).strip()


def _api_key() -> str:
    load_dotenv()
    key = (os.environ.get("GROQ_API_KEY") or "").strip()
    if not key:
        raise GroqError("GROQ_API_KEY is not set")
    return key


def _build_user_prompt(lemma: str, senses: list[Sense], *, context: str = "") -> str:
    lines = [
        f"Lemma: {lemma}",
        "Cambridge senses (translate each into a short Russian gloss):",
    ]
    for i, s in enumerate(senses, start=1):
        pos = (s.pos or "").strip() or "?"
        lines.append(f"{i}. [{pos}] {s.definition.strip()}")
        if s.examples:
            lines.append(f"   e.g. {s.examples[0].strip()}")
    ctx = (context or "").strip()
    if ctx:
        lines.append(f"Optional subtitle context: {ctx}")
    lines.append(
        'Respond with JSON only: {"glosses":["..."]} — one gloss per sense, same order.'
    )
    return "\n".join(lines)


def parse_glosses_payload(raw: str, *, expected: int) -> list[str]:
    """Parse model JSON into exactly `expected` non-empty gloss strings when possible."""
    text = _FENCE_RE.sub("", (raw or "").strip()).strip()
    if not text:
        raise GroqError("empty Groq response")
    try:
        data = json.loads(text)
    except json.JSONDecodeError as e:
        # last-ditch: find first {...} object
        m = re.search(r"\{[\s\S]*\}", text)
        if not m:
            raise GroqError(f"Groq response is not JSON: {e}") from e
        data = json.loads(m.group(0))

    glosses: list[str]
    if isinstance(data, dict):
        raw_list = data.get("glosses")
        if raw_list is None and isinstance(data.get("translations"), list):
            raw_list = data["translations"]
        if not isinstance(raw_list, list):
            raise GroqError("JSON missing glosses array")
        glosses = [str(g).strip() for g in raw_list if str(g).strip()]
    elif isinstance(data, list):
        glosses = [str(g).strip() for g in data if str(g).strip()]
    else:
        raise GroqError("unexpected JSON shape from Groq")

    if not glosses:
        raise GroqError("Groq returned no glosses")
    if expected > 0 and len(glosses) > expected:
        glosses = glosses[:expected]
    return glosses


def _chat(
    *,
    messages: list[dict[str, str]],
    temperature: float = 0.2,
    response_format: dict | None = None,
    timeout: float = 45.0,
) -> str:
    body: dict = {
        "model": _model(),
        "temperature": temperature,
        "messages": messages,
    }
    if response_format is not None:
        body["response_format"] = response_format
    req = urllib.request.Request(
        GROQ_URL,
        data=json.dumps(body).encode("utf-8"),
        headers={
            "Authorization": f"Bearer {_api_key()}",
            "Content-Type": "application/json",
            "Accept": "application/json",
        },
        method="POST",
    )
    try:
        with urllib.request.urlopen(req, timeout=timeout) as resp:
            payload = json.loads(resp.read().decode("utf-8"))
    except urllib.error.HTTPError as e:
        detail = e.read().decode("utf-8", errors="replace")[:500]
        raise GroqError(f"Groq HTTP {e.code}: {detail}") from e
    except urllib.error.URLError as e:
        raise GroqError(f"Groq unreachable: {e}") from e

    try:
        content = payload["choices"][0]["message"]["content"]
    except (KeyError, IndexError, TypeError) as e:
        raise GroqError(f"unexpected Groq payload: {payload!r}") from e
    return str(content or "")


def translate_sentence(text: str, *, timeout: float = 45.0) -> str:
    """Natural Russian translation of one English subtitle / context line."""
    source = (text or "").strip()
    if not source:
        return ""

    raw = _chat(
        messages=[
            {
                "role": "system",
                "content": (
                    "You translate English subtitle lines into natural Russian. "
                    "Preserve tone and meaning. Reply with only the Russian translation, "
                    "no quotes or commentary."
                ),
            },
            {"role": "user", "content": source},
        ],
        timeout=timeout,
    )
    out = _FENCE_RE.sub("", raw).strip().strip('"').strip("'").strip()
    if not out:
        raise GroqError("empty Groq sentence translation")
    return out


def translate_senses(
    lemma: str,
    senses: list[Sense],
    *,
    context: str = "",
    timeout: float = 45.0,
) -> list[str]:
    """Return one short RU gloss per Cambridge sense (AI-only translations)."""
    cleaned = [s for s in senses if (s.definition or "").strip()]
    if not cleaned:
        return []

    content = _chat(
        messages=[
            {
                "role": "system",
                "content": (
                    "You write concise Russian vocabulary glosses for English learners. "
                    "One short natural RU translation per Cambridge sense. "
                    "No explanations, no English, no transliteration, no mnemonics. "
                    "Match sense order. Output JSON: {\"glosses\":[\"...\"]}."
                ),
            },
            {
                "role": "user",
                "content": _build_user_prompt(lemma, cleaned, context=context),
            },
        ],
        response_format={"type": "json_object"},
        timeout=timeout,
    )
    return parse_glosses_payload(content, expected=len(cleaned))


def main() -> None:
    import argparse
    import sys

    from cambridge import CambridgeError, fetch_entry

    ap = argparse.ArgumentParser(description="Groq RU glosses for a lemma")
    ap.add_argument("--lemma", required=True)
    ap.add_argument("--context", default="")
    args = ap.parse_args()
    try:
        entry = fetch_entry(args.lemma)
        glosses = translate_senses(args.lemma, entry.senses, context=args.context)
    except (CambridgeError, GroqError, ValueError) as e:
        print(json.dumps({"ok": False, "error": str(e)}, ensure_ascii=False))
        sys.exit(1)
    print(json.dumps({"ok": True, "lemma": args.lemma, "glosses": glosses}, ensure_ascii=False, indent=2))


if __name__ == "__main__":
    main()
