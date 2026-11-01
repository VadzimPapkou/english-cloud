#!/usr/bin/env python3
"""Fetch US pronunciation, IPA, definitions, examples (and RU gloss) from Cambridge."""

from __future__ import annotations

import re
import urllib.error
import urllib.parse
import urllib.request
from dataclasses import dataclass, field

CAMBRIDGE_ORIGIN = "https://dictionary.cambridge.org"
USER_AGENT = (
    "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) "
    "AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36"
)


class CambridgeError(RuntimeError):
    pass


@dataclass
class Sense:
    pos: str
    definition: str
    examples: list[str] = field(default_factory=list)


@dataclass
class CambridgeEntry:
    lemma: str
    phonetic_us: str
    audio_us_url: str
    senses: list[Sense]
    translations_ru: list[str]
    corpus_examples: list[str] = field(default_factory=list)


def _http_get(url: str, *, timeout: float = 25.0) -> bytes:
    req = urllib.request.Request(
        url,
        headers={
            "User-Agent": USER_AGENT,
            "Accept-Language": "en-US,en;q=0.9",
            "Accept": "text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8",
        },
    )
    try:
        with urllib.request.urlopen(req, timeout=timeout) as resp:
            return resp.read()
    except urllib.error.HTTPError as e:
        raise CambridgeError(f"Cambridge HTTP {e.code} for {url}") from e
    except urllib.error.URLError as e:
        raise CambridgeError(f"Cambridge unreachable: {e}") from e


def _strip_tags(html: str) -> str:
    text = re.sub(r"<[^>]+>", "", html)
    text = (
        text.replace("\xa0", " ")
        .replace("&nbsp;", " ")
        .replace("&amp;", "&")
        .replace("&lt;", "<")
        .replace("&gt;", ">")
        .replace("&quot;", '"')
        .replace("&#39;", "'")
    )
    return re.sub(r"\s+", " ", text).strip()


def _extract_balanced_span_inners(html: str, open_re: re.Pattern[str]) -> list[str]:
    """Inner HTML of each balanced <span…> matching open_re (handles nested spans)."""
    out: list[str] = []
    for m in open_re.finditer(html):
        start = m.end()
        i = start
        depth = 1
        while i < len(html) and depth:
            if html.startswith("<span", i):
                gt = html.find(">", i)
                if gt < 0:
                    break
                i = gt + 1
                depth += 1
                continue
            if html.startswith("</span>", i):
                depth -= 1
                if depth == 0:
                    out.append(html[start:i])
                    break
                i += len("</span>")
                continue
            i += 1
    return out


def _extract_balanced_ipa(html_frag: str) -> str:
    """Read <span class="ipa…">…</span> including nested <span class="sp"> schwas."""
    inners = _extract_balanced_span_inners(
        html_frag, re.compile(r'<span class="ipa[^"]*">')
    )
    if not inners:
        return ""
    return f"/{_strip_tags(inners[0])}/"


def _first_us_audio_and_ipa(html: str) -> tuple[str, str]:
    """Return (absolute_mp3_url, /ipa/) from the first US pronunciation block."""
    src = re.search(r'src="(/media/english/us_pron/[^"]+\.mp3)"', html)
    if not src:
        raise CambridgeError("no US audio found on Cambridge page")
    url = CAMBRIDGE_ORIGIN + src.group(1)
    # IPA sits in the same header row shortly after the US <source> tags.
    window = html[src.start() : src.start() + 1200]
    ipa = _extract_balanced_ipa(window)
    if not ipa:
        # UK row sometimes precedes US; search forward from us dpron-i marker.
        us = re.search(r'<span class="us dpron-i[^"]*">', html)
        if us:
            ipa = _extract_balanced_ipa(html[us.start() : us.start() + 2000])
    return url, ipa


def _parse_senses(html: str, *, max_senses: int = 4, max_examples_each: int = 5) -> list[Sense]:
    """Parse CALD-style def-blocks: POS + definition + examples."""
    senses: list[Sense] = []
    # Prefer British/American Learner dictionary body; fall back to whole page.
    body = html
    cald = re.search(
        r'id="cald4[\s\S]*?(?=<div class="pr dictionary"|id="cacd-|$)',
        html,
    )
    if cald:
        body = cald.group(0)

    entries = re.findall(
        r'<div class="pr entry-body__el">([\s\S]*?)(?=<div class="pr entry-body__el">|$)',
        body,
    )
    if not entries:
        entries = [body]

    for entry in entries:
        pos_m = re.search(r'<span class="pos dpos"[^>]*>([^<]+)</span>', entry)
        pos = (pos_m.group(1).strip().lower() if pos_m else "").rstrip(".")
        # Each sense: def-block … until next def-block (examples live in def-body after ddef_h)
        blocks = re.split(r'<div class="def-block ddef_block[^"]*"', entry)[1:]
        for block in blocks:
            def_m = re.search(
                r'<div class="def ddef_d[^"]*"[^>]*>([\s\S]*?)</div>',
                block,
            )
            if not def_m:
                continue
            definition = _strip_tags(def_m.group(1)).rstrip(":")
            if not definition:
                continue
            # Examples are <span class="eg deg">…</span> (may nest <span class="b db">)
            examples = [
                _strip_tags(eg)
                for eg in _extract_balanced_span_inners(
                    block, re.compile(r'<span class="eg deg"[^>]*>')
                )
            ]
            examples = [e for e in examples if e][:max_examples_each]
            senses.append(Sense(pos=pos, definition=definition, examples=examples))
            if len(senses) >= max_senses:
                return senses
    return senses


def _parse_corpus_examples(html: str, *, max_n: int = 15) -> list[str]:
    """Examples from the Cambridge English Corpus block under the entry."""
    m = re.search(
        r'id="dataset_examples"[\s\S]*?(?=<div class="dataset |$)',
        html,
    )
    if not m:
        return []
    out: list[str] = []
    # Corpus lines use <span class="deg">…</span> (not eg deg); may nest <em>.
    for raw in _extract_balanced_span_inners(
        m.group(0), re.compile(r'<span class="deg">')
    ):
        t = _strip_tags(raw)
        if t and t not in out:
            out.append(t)
        if len(out) >= max_n:
            break
    return out


def _parse_ru_translations(html: str, *, max_n: int = 4) -> list[str]:
    out: list[str] = []
    for raw in re.findall(r'<span class="trans[^"]*"[^>]*>([\s\S]*?)</span>', html):
        t = _strip_tags(raw)
        if t and t not in out:
            out.append(t)
        if len(out) >= max_n:
            break
    return out


def _pos_label(pos: str) -> str:
    """Full POS word for card headers (noun, verb, adjective, …)."""
    aliases = {
        "v": "verb",
        "n": "noun",
        "adj": "adjective",
        "adv": "adverb",
        "prep": "preposition",
        "conj": "conjunction",
        "pron": "pronoun",
        "excl": "exclamation",
        "exclam": "exclamation",
    }
    key = (pos or "").strip().lower().rstrip(".")
    if not key:
        return ""
    return aliases.get(key, key)


def _esc(text: str) -> str:
    return (
        text.replace("&", "&amp;")
        .replace("<", "&lt;")
        .replace(">", "&gt;")
        .replace('"', "&quot;")
    )


def format_definitions(senses: list[Sense]) -> str:
    """HTML list grouped by POS so senses don't run together on the card."""
    if not senses:
        return ""
    groups: list[tuple[str, list[str]]] = []
    for s in senses:
        tag = _pos_label(s.pos)
        definition = s.definition.strip()
        if not definition:
            continue
        if groups and groups[-1][0] == tag:
            groups[-1][1].append(definition)
        else:
            groups.append((tag, [definition]))

    parts: list[str] = ['<div class="sense-list">']
    for tag, defs in groups:
        parts.append('<div class="sense-group">')
        if tag:
            parts.append(f'<div class="pos-tag">{_esc(tag)}</div>')
        parts.append("<ol>")
        for d in defs:
            parts.append(f"<li>{_esc(d)}</li>")
        parts.append("</ol>")
        parts.append("</div>")
    parts.append("</div>")
    return "".join(parts)


def _collect_examples(
    senses: list[Sense],
    corpus: list[str] | None = None,
    *,
    max_total: int = 20,
) -> list[str]:
    """Dictionary examples first, then corpus; de-dupe, cap at max_total."""
    seen: set[str] = set()
    items: list[str] = []

    def add(eg: str) -> bool:
        eg = eg.strip()
        if not eg:
            return False
        key = eg.casefold()
        if key in seen:
            return False
        seen.add(key)
        items.append(eg)
        return len(items) >= max_total

    for s in senses:
        for eg in s.examples:
            if add(eg):
                return items
    for eg in corpus or []:
        if add(eg):
            return items
    return items


def format_examples(
    senses: list[Sense],
    corpus: list[str] | None = None,
    *,
    visible: int = 3,
    max_total: int = 20,
) -> str:
    """HTML bullet list; extras collapse behind Show more (wired in card template)."""
    examples = _collect_examples(senses, corpus, max_total=max_total)
    if not examples:
        return ""

    def ul(chunk: list[str]) -> str:
        return (
            '<ul class="example-list">'
            + "".join(f"<li>{_esc(eg)}</li>" for eg in chunk)
            + "</ul>"
        )

    head = examples[:visible]
    rest = examples[visible:]
    parts = [ul(head)]
    if rest:
        parts.append(
            '<button type="button" id="show-more-examples" class="show-btn">'
            "Show more</button>"
        )
        parts.append(f'<div id="more-examples" class="more-examples" hidden>{ul(rest)}</div>')
    return "".join(parts)


def format_translations(translations: list[str]) -> str:
    cleaned = [t.strip() for t in translations if t and t.strip()]
    if not cleaned:
        return ""
    if len(cleaned) == 1:
        return _esc(cleaned[0])
    return (
        '<ul class="translation-list">'
        + "".join(f"<li>{_esc(t)}</li>" for t in cleaned)
        + "</ul>"
    )


def fetch_entry(lemma: str) -> CambridgeEntry:
    lemma = lemma.strip().lower()
    if not lemma:
        raise CambridgeError("empty lemma")
    slug = urllib.parse.quote(lemma)
    en_url = f"{CAMBRIDGE_ORIGIN}/dictionary/english/{slug}"
    en_html = _http_get(en_url).decode("utf-8", errors="replace")
    if "dpos-h" not in en_html and "def ddef_d" not in en_html:
        raise CambridgeError(f"no Cambridge entry for {lemma!r}")

    audio_url, phonetic = _first_us_audio_and_ipa(en_html)
    senses = _parse_senses(en_html)
    if not senses:
        raise CambridgeError(f"no definitions for {lemma!r}")
    corpus_examples = _parse_corpus_examples(en_html)

    translations: list[str] = []
    try:
        ru_html = _http_get(
            f"{CAMBRIDGE_ORIGIN}/dictionary/english-russian/{slug}"
        ).decode("utf-8", errors="replace")
        translations = _parse_ru_translations(ru_html)
    except CambridgeError:
        translations = []

    return CambridgeEntry(
        lemma=lemma,
        phonetic_us=phonetic,
        audio_us_url=audio_url,
        senses=senses,
        translations_ru=translations,
        corpus_examples=corpus_examples,
    )


def download_audio(url: str) -> bytes:
    data = _http_get(url, timeout=30.0)
    if len(data) < 500:
        raise CambridgeError(f"audio too small ({len(data)} bytes) from {url}")
    return data
