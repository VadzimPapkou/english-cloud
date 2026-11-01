#!/usr/bin/env python3
"""Ensure ani-cli episode video in tmp/ and extract a Context audio clip.

Usage (repo root):
  python3 scripts/anki/context_clip.py \\
    --show "The Apothecary Diaries" --episode 1 \\
    --lemma abduction --line "They're saying abductions are on the rise."

  # or search VTTs for the lemma:
  python3 scripts/anki/context_clip.py \\
    --show "The Apothecary Diaries" --episode 1 --lemma abductions

Does not delete the video after. Reuses tmp/<Show> Episode <N>.dub.mp4 when present.
"""

from __future__ import annotations

import argparse
import json
import os
import re
import subprocess
import sys
from dataclasses import dataclass
from pathlib import Path

REPO_ROOT = Path(__file__).resolve().parents[2]
DEFAULT_TMP = REPO_ROOT / "tmp"
DEFAULT_VTT_DIRS = [
    REPO_ROOT / "tmp" / "apothecary-diaries-s01-en-dub-sdh",
    REPO_ROOT / "apothecary-diaries-s01-en-dub-sdh",
    REPO_ROOT / "apothecary-diaries-s01-en-opensubtitles",
]

_TS_RE = re.compile(
    r"(?:(\d{2}):)?(\d{2}):(\d{2})[.,](\d{3})\s*-->\s*(?:(\d{2}):)?(\d{2}):(\d{2})[.,](\d{3})"
)
_WORD_RE = re.compile(r"[a-z0-9']+", re.IGNORECASE)


@dataclass
class Cue:
    start: float
    end: float
    text: str


def _ts_to_seconds(
    h: str | None, m: str, s: str, ms: str
) -> float:
    hours = int(h or 0)
    return hours * 3600 + int(m) * 60 + int(s) + int(ms) / 1000.0


def parse_vtt(path: Path) -> list[Cue]:
    raw = path.read_text(encoding="utf-8", errors="replace")
    # Strip NOTE / STYLE blocks loosely; split on blank lines
    blocks = re.split(r"\n\s*\n", raw.strip())
    cues: list[Cue] = []
    for block in blocks:
        lines = [ln.rstrip() for ln in block.splitlines() if ln.strip() != ""]
        if not lines:
            continue
        ts_idx = None
        for i, ln in enumerate(lines):
            if "-->" in ln:
                ts_idx = i
                break
        if ts_idx is None:
            continue
        m = _TS_RE.search(lines[ts_idx])
        if not m:
            continue
        start = _ts_to_seconds(m.group(1), m.group(2), m.group(3), m.group(4))
        end = _ts_to_seconds(m.group(5), m.group(6), m.group(7), m.group(8))
        text_lines = lines[ts_idx + 1 :]
        text = " ".join(
            re.sub(r"<[^>]+>", "", t).strip() for t in text_lines
        ).strip()
        text = re.sub(r"\s+", " ", text)
        if text:
            cues.append(Cue(start=start, end=end, text=text))
    return cues


def _norm(s: str) -> str:
    return re.sub(r"\s+", " ", s.strip().lower())


def _lemma_forms(lemma: str) -> set[str]:
    """Light inflection set for subtitle word matching."""
    lemma = lemma.strip().lower()
    if not lemma:
        return set()
    forms = {lemma}
    if lemma.endswith("s") and len(lemma) > 1:
        forms.add(lemma[:-1])
    else:
        forms.add(lemma + "s")
    if lemma.endswith("y") and len(lemma) > 1:
        forms.add(lemma[:-1] + "ies")
    if lemma.endswith("e") and len(lemma) > 1:
        # swaddle→swaddled/swaddling, sincere→sincerest
        forms.add(lemma + "d")
        forms.add(lemma[:-1] + "ing")
        forms.add(lemma[:-1] + "er")
        forms.add(lemma[:-1] + "est")
    forms.update(
        {
            lemma + "ed",
            lemma + "ing",
            lemma + "ly",
            lemma + "er",
            lemma + "est",
        }
    )
    return forms


def _contains_lemma(text: str, lemma: str) -> bool:
    words = set(_WORD_RE.findall(text.lower()))
    return bool(_lemma_forms(lemma) & words)


def find_vtt_for_episode(episode: int, vtt_dirs: list[Path]) -> Path | None:
    names = [
        f"S01E{episode:02d}.en.vtt",
        f"S01E{episode}.en.vtt",
        f"S01E{episode:02d}.vtt",
    ]
    for d in vtt_dirs:
        if not d.is_dir():
            continue
        for name in names:
            p = d / name
            if p.is_file():
                return p
    return None


def find_cue(
    cues: list[Cue],
    *,
    line: str | None,
    lemma: str | None,
) -> Cue:
    """Pick a subtitle cue.

    When *lemma* is set, the chosen cue must contain that lemma (or a light
    inflection). This guards against short SDH fragments like ``a`` / ``Could``
    matching as substrings of a longer requested line.
    """

    def with_lemma(pool: list[Cue]) -> list[Cue]:
        if not lemma:
            return pool
        return [c for c in pool if _contains_lemma(c.text, lemma)]

    if line:
        target = _norm(line)
        exact = with_lemma([c for c in cues if _norm(c.text) == target])
        if exact:
            return exact[0]

        # Containment: both sides must be long enough. Short SDH fragments
        # ("a", "Could") must not match as substrings of a longer line, and a
        # short requested line must not match every cue that merely contains it.
        min_len = min(20, max(8, len(target) // 2))
        contained: list[Cue] = []
        for cue in cues:
            n = _norm(cue.text)
            if len(target) >= min_len and target in n:
                contained.append(cue)
            elif len(n) >= min_len and n in target:
                contained.append(cue)
        contained = with_lemma(contained)
        if contained:
            contained.sort(key=lambda c: (-len(_norm(c.text)), c.start))
            return contained[0]

        # fuzzy: all significant words present
        tokens = [t for t in _WORD_RE.findall(target) if len(t) > 2]
        if tokens:
            fuzzy = with_lemma(
                [
                    c
                    for c in cues
                    if all(t in _norm(c.text) for t in tokens)
                ]
            )
            if fuzzy:
                fuzzy.sort(key=lambda c: (-len(_norm(c.text)), c.start))
                return fuzzy[0]
        raise ValueError(
            f"no VTT cue matching line={line!r}"
            + (f" with lemma={lemma!r}" if lemma else "")
        )
    if not lemma:
        raise ValueError("line or lemma required to pick a cue")
    matches = [c for c in cues if _contains_lemma(c.text, lemma)]
    if not matches:
        raise ValueError(f"no VTT cue containing lemma={lemma!r}")
    # Prefer a dialogue-length line over a one-word title
    matches.sort(key=lambda c: (-min(len(c.text), 80), c.start))
    return matches[0]


def video_path(tmp_dir: Path, show: str, episode: int, mode: str) -> Path:
    return tmp_dir / f"{show} Episode {episode}.{mode}.mp4"


def legacy_video_path(tmp_dir: Path, show: str, episode: int) -> Path:
    return tmp_dir / f"{show} Episode {episode}.mp4"


def ensure_episode_video(
    *,
    show: str,
    episode: int,
    mode: str,
    tmp_dir: Path,
    select_nth: int = 1,
) -> tuple[Path, bool]:
    """Return (video_path, downloaded_now). Never deletes the kept episode file."""
    tmp_dir.mkdir(parents=True, exist_ok=True)
    final = video_path(tmp_dir, show, episode, mode)
    if final.is_file() and final.stat().st_size > 1_000_000:
        return final, False

    legacy = legacy_video_path(tmp_dir, show, episode)
    # Reuse unmarked file only for sub mode (historical ani-cli default name)
    if (
        mode == "sub"
        and legacy.is_file()
        and legacy.stat().st_size > 1_000_000
    ):
        legacy.rename(final)
        return final, False

    if not shutil_which("ani-cli"):
        raise RuntimeError("ani-cli not found on PATH")

    env = os.environ.copy()
    env["ANI_CLI_DOWNLOAD_DIR"] = str(tmp_dir.resolve())
    cmd = [
        "ani-cli",
        "-d",
        "-e",
        str(episode),
        "-S",
        str(select_nth),
    ]
    if mode == "dub":
        cmd.append("--dub")
    cmd.append(show)

    # If an unmarked mp4 exists from the other mode, move it aside first
    if legacy.is_file():
        aside = tmp_dir / f"{show} Episode {episode}.other.mp4"
        if not aside.is_file():
            legacy.rename(aside)
        else:
            legacy.unlink()

    proc = subprocess.run(
        cmd,
        cwd=str(REPO_ROOT),
        env=env,
        capture_output=True,
        text=True,
    )
    if proc.returncode != 0:
        raise RuntimeError(
            "ani-cli failed:\n"
            f"cmd={' '.join(cmd)}\n"
            f"stdout:\n{proc.stdout[-2000:]}\n"
            f"stderr:\n{proc.stderr[-2000:]}"
        )

    if not legacy.is_file():
        # sometimes title casing differs — search
        candidates = sorted(
            tmp_dir.glob(f"*Episode {episode}.mp4"),
            key=lambda p: p.stat().st_mtime,
            reverse=True,
        )
        candidates = [
            p
            for p in candidates
            if not p.name.endswith(f".{mode}.mp4")
            and ".other." not in p.name
        ]
        if not candidates:
            raise RuntimeError(
                f"ani-cli finished but video not found in {tmp_dir} "
                f"for episode {episode}"
            )
        legacy = candidates[0]

    legacy.replace(final)
    if not final.is_file() or final.stat().st_size < 1_000_000:
        raise RuntimeError(f"downloaded video looks empty: {final}")
    return final, True


def shutil_which(cmd: str) -> str | None:
    from shutil import which

    return which(cmd)


def extract_mp3(
    video: Path,
    *,
    start: float,
    end: float,
    out: Path,
    pad_before: float = 0.3,
    pad_after: float = 0.3,
) -> Path:
    if not shutil_which("ffmpeg"):
        raise RuntimeError("ffmpeg not found on PATH")
    ss = max(0.0, start - pad_before)
    to = max(ss + 0.05, end + pad_after)
    out.parent.mkdir(parents=True, exist_ok=True)
    cmd = [
        "ffmpeg",
        "-y",
        "-ss",
        f"{ss:.3f}",
        "-to",
        f"{to:.3f}",
        "-i",
        str(video),
        "-vn",
        "-acodec",
        "libmp3lame",
        "-q:a",
        "4",
        str(out),
    ]
    proc = subprocess.run(cmd, capture_output=True, text=True)
    if proc.returncode != 0 or not out.is_file():
        raise RuntimeError(
            f"ffmpeg failed:\n{proc.stderr[-1500:] or proc.stdout[-1500:]}"
        )
    return out


def _safe_stem(lemma: str) -> str:
    slug = re.sub(r"[^a-z0-9]+", "_", lemma.strip().lower()).strip("_") or "word"
    return slug


def run(
    *,
    show: str,
    episode: int,
    lemma: str,
    line: str | None,
    mode: str,
    tmp_dir: Path,
    vtt_dirs: list[Path],
    select_nth: int,
    pad_before: float,
    pad_after: float,
) -> dict:
    vtt = find_vtt_for_episode(episode, vtt_dirs)
    if vtt is None:
        raise FileNotFoundError(
            f"no S01E{episode:02d} VTT in {[str(d) for d in vtt_dirs]}"
        )
    cues = parse_vtt(vtt)
    cue = find_cue(cues, line=line, lemma=lemma)
    video, downloaded = ensure_episode_video(
        show=show,
        episode=episode,
        mode=mode,
        tmp_dir=tmp_dir,
        select_nth=select_nth,
    )
    clips_dir = tmp_dir / "context-clips"
    out = clips_dir / f"context_{_safe_stem(lemma)}_s01e{episode:02d}.mp3"
    extract_mp3(
        video,
        start=cue.start,
        end=cue.end,
        out=out,
        pad_before=pad_before,
        pad_after=pad_after,
    )
    return {
        "ok": True,
        "show": show,
        "episode": episode,
        "mode": mode,
        "lemma": lemma,
        "line": cue.text,
        "start": cue.start,
        "end": cue.end,
        "vtt": str(vtt),
        "video": str(video),
        "audio": str(out),
        "downloaded": downloaded,
    }


def main() -> None:
    ap = argparse.ArgumentParser(description=__doc__)
    ap.add_argument("--show", required=True, help='Full anime title for ani-cli')
    ap.add_argument("--episode", type=int, required=True)
    ap.add_argument("--lemma", required=True)
    ap.add_argument(
        "--line",
        help="Exact/partial subtitle line (preferred). Else search VTT by lemma.",
    )
    ap.add_argument(
        "--mode",
        choices=("dub", "sub"),
        default="dub",
        help="ani-cli audio mode (default dub — matches EN dialogue lines)",
    )
    ap.add_argument("--tmp-dir", type=Path, default=DEFAULT_TMP)
    ap.add_argument(
        "--vtt-dir",
        action="append",
        dest="vtt_dirs",
        type=Path,
        help="VTT search dir (repeatable). Defaults cover dub-sdh + opensubtitles.",
    )
    ap.add_argument("--select-nth", type=int, default=1)
    ap.add_argument("--pad-before", type=float, default=0.3)
    ap.add_argument("--pad-after", type=float, default=0.3)
    args = ap.parse_args()

    vtt_dirs = list(args.vtt_dirs) if args.vtt_dirs else list(DEFAULT_VTT_DIRS)
    try:
        result = run(
            show=args.show.strip(),
            episode=args.episode,
            lemma=args.lemma.strip(),
            line=(args.line.strip() if args.line else None),
            mode=args.mode,
            tmp_dir=args.tmp_dir if args.tmp_dir.is_absolute() else REPO_ROOT / args.tmp_dir,
            vtt_dirs=[
                d if d.is_absolute() else REPO_ROOT / d for d in vtt_dirs
            ],
            select_nth=args.select_nth,
            pad_before=args.pad_before,
            pad_after=args.pad_after,
        )
    except Exception as e:
        print(json.dumps({"ok": False, "error": str(e)}, ensure_ascii=False))
        sys.exit(1)
    print(json.dumps(result, ensure_ascii=False, indent=2))


if __name__ == "__main__":
    main()
