#!/usr/bin/env python3
"""Merge CEFR wordlists + OpenSubtitles frequency into data/words/cefr-lemmas.csv.

Same pipeline as sibling repo `english/scripts/vocab-db/build_vocab_db.py`.

Sources (in data/words/raw/):
  - cefrj-vocabulary-profile-1.5.csv  (A1–B2, CEFR-J / Tono Lab)
  - octanove-vocabulary-profile-c1c2-1.0.csv  (C1–C2, Octanove, CC BY-SA 4.0)
  - en_50k.txt  (OpenSubtitles FrequencyWords 2018)

Usage (from repo root):
  python3 scripts/vocab-db/build_vocab_csv.py
  npm run vocab:build
"""

from __future__ import annotations

import argparse
import csv
import re
from pathlib import Path

CEFR_ORDER = {"A1": 1, "A2": 2, "B1": 3, "B2": 4, "C1": 5, "C2": 6}
# Skip OpenSubtitles junk like "'a", "'bout", digits, etc.
LEMMA_RE = re.compile(r"^[a-z]+(?:'[a-z]+)?(?:-[a-z]+)*$")


def cefr_min(a: str | None, b: str | None) -> str | None:
    if a is None:
        return b
    if b is None:
        return a
    return a if CEFR_ORDER[a] <= CEFR_ORDER[b] else b


def expand_headwords(raw: str) -> list[str]:
    """Split slash/alt forms and normalize."""
    parts = []
    for chunk in raw.replace(";", "/").split("/"):
        w = chunk.strip().lower()
        if not w:
            continue
        w = w.strip(".,;:!?\"'()[]{}")
        if w:
            parts.append(w)
    seen: set[str] = set()
    out: list[str] = []
    for w in parts:
        if w not in seen:
            seen.add(w)
            out.append(w)
    return out


def is_clean_lemma(lemma: str) -> bool:
    return bool(LEMMA_RE.fullmatch(lemma))


def freq_fallback_cefr(rank: int) -> str:
    if rank <= 1000:
        return "A1"
    if rank <= 2000:
        return "A2"
    if rank <= 4000:
        return "B1"
    if rank <= 8000:
        return "B2"
    if rank <= 16000:
        return "C1"
    return "C2"


def load_cefr_csv(path: Path, source_name: str) -> dict[str, dict]:
    """lemma -> {cefr, pos:set, source}."""
    rows: dict[str, dict] = {}
    with path.open(encoding="utf-8-sig", newline="") as f:
        reader = csv.DictReader(f)
        for row in reader:
            head = row.get("headword") or row.get("Headword")
            level = (row.get("CEFR") or row.get("cefr") or "").strip().upper()
            pos = (row.get("pos") or row.get("POS") or "").strip().lower()
            if not head or level not in CEFR_ORDER:
                continue
            for lemma in expand_headwords(head):
                if not is_clean_lemma(lemma):
                    continue
                cur = rows.get(lemma)
                if cur is None:
                    rows[lemma] = {
                        "cefr": level,
                        "pos": {pos} if pos else set(),
                        "source": source_name,
                    }
                else:
                    cur["cefr"] = cefr_min(cur["cefr"], level)
                    if pos:
                        cur["pos"].add(pos)
                    if source_name not in cur["source"]:
                        cur["source"] = f"{cur['source']}+{source_name}"
    return rows


def load_frequency(path: Path) -> dict[str, tuple[int, int]]:
    """lemma -> (rank, count). Rank is 1-based file order."""
    out: dict[str, tuple[int, int]] = {}
    with path.open(encoding="utf-8") as f:
        for i, line in enumerate(f, start=1):
            line = line.strip()
            if not line:
                continue
            parts = line.split()
            if len(parts) < 2:
                continue
            word, count_s = parts[0], parts[1]
            try:
                count = int(count_s)
            except ValueError:
                continue
            lemma = word.lower()
            if not is_clean_lemma(lemma):
                continue
            if lemma not in out or i < out[lemma][0]:
                out[lemma] = (i, count)
    return out


def build(raw_dir: Path, out_path: Path) -> None:
    cefrj = raw_dir / "cefrj-vocabulary-profile-1.5.csv"
    octanove = raw_dir / "octanove-vocabulary-profile-c1c2-1.0.csv"
    freq_path = raw_dir / "en_50k.txt"

    for p in (cefrj, octanove, freq_path):
        if not p.exists():
            raise SystemExit(f"missing source file: {p}")

    cefr_rows = load_cefr_csv(cefrj, "cefrj")
    for lemma, data in load_cefr_csv(octanove, "octanove").items():
        if lemma not in cefr_rows:
            cefr_rows[lemma] = data
        else:
            cefr_rows[lemma]["pos"] |= data["pos"]

    freq = load_frequency(freq_path)
    lemmas = set(cefr_rows) | set(freq)

    batch: list[tuple] = []
    stats = {"cefrj": 0, "octanove": 0, "freq_fallback": 0, "skipped_no_cefr": 0}

    for lemma in sorted(lemmas):
        cefr = None
        source_bits: list[str] = []
        pos = None

        if lemma in cefr_rows:
            info = cefr_rows[lemma]
            cefr = info["cefr"]
            source_bits.append(info["source"])
            if "cefrj" in info["source"]:
                stats["cefrj"] += 1
            if "octanove" in info["source"]:
                stats["octanove"] += 1
            pos = ";".join(sorted(p for p in info["pos"] if p)) or None

        freq_rank = None
        freq_count = None
        if lemma in freq:
            freq_rank, freq_count = freq[lemma]
            source_bits.append("opensubtitles_2018")

        if cefr is None and freq_rank is not None:
            # OpenSubtitles has stutter/OCR noise (a-a, uh-uh-uh); keep hyphens
            # only when a CEFR list already validated the headword.
            if "-" in lemma:
                stats["skipped_hyphen_freq"] = stats.get("skipped_hyphen_freq", 0) + 1
                continue
            cefr = freq_fallback_cefr(freq_rank)
            source_bits.append("freq_fallback")
            stats["freq_fallback"] += 1
        elif cefr is None:
            stats["skipped_no_cefr"] += 1
            continue

        source = "+".join(dict.fromkeys(source_bits))
        batch.append((lemma, cefr, freq_rank, freq_count, source, pos))

    out_path.parent.mkdir(parents=True, exist_ok=True)
    with out_path.open("w", encoding="utf-8", newline="") as f:
        writer = csv.writer(f)
        writer.writerow(["lemma", "cefr", "freq_rank", "freq_count", "source", "pos"])
        for row in batch:
            writer.writerow(
                [
                    row[0],
                    row[1],
                    "" if row[2] is None else row[2],
                    "" if row[3] is None else row[3],
                    row[4],
                    "" if row[5] is None else row[5],
                ]
            )

    by_level: dict[str, int] = {}
    for _, cefr, *_ in batch:
        by_level[cefr] = by_level.get(cefr, 0) + 1

    print(f"wrote {out_path}")
    print(f"words: {len(batch)}")
    print(f"stats: {stats}")
    print(f"by_cefr: {dict(sorted(by_level.items(), key=lambda kv: CEFR_ORDER[kv[0]]))}")


def main() -> None:
    here = Path(__file__).resolve().parent
    project_root = here.parent.parent
    ap = argparse.ArgumentParser(
        description="Build CEFR+frequency CSV for Postgres seed"
    )
    ap.add_argument("--raw", type=Path, default=project_root / "data" / "words" / "raw")
    ap.add_argument(
        "--out",
        type=Path,
        default=project_root / "data" / "words" / "cefr-lemmas.csv",
    )
    args = ap.parse_args()
    build(args.raw, args.out)


if __name__ == "__main__":
    main()
