#!/usr/bin/env python3
"""Sync user_words with Anki deck intervals.

- Walk notes in ANKI_DECK, match Word → lemma
- interval >= ANKI_KNOWN_INTERVAL_DAYS → known, else learning
- Report orphans:
  - sqlite learning without Anki note
  - Anki notes without sqlite row

Usage:
  python3 scripts/anki/sync_deck.py [--user Default] [--json]
"""

from __future__ import annotations

import argparse
import json
import sys

from anki_connect import AnkiConnect, AnkiConnectError
from db_util import connect, get_user_id, upsert_user_word
from env_util import get_config


def sync_deck(user: str = "Default") -> dict:
    cfg = get_config()
    known_days = cfg["anki_known_interval_days"]
    deck = cfg["anki_deck"]
    ac = AnkiConnect()

    note_ids = ac.invoke("findNotes", query=f'deck:"{deck}"') or []
    notes_info = ac.invoke("notesInfo", notes=note_ids) if note_ids else []

    # cards for intervals — notesInfo doesn't include interval; use cards
    card_ids = ac.invoke("findCards", query=f'deck:"{deck}"') or []
    cards_info = ac.invoke("cardsInfo", cards=card_ids) if card_ids else []

    note_interval: dict[int, int] = {}
    for card in cards_info:
        nid = int(card["note"])
        ivl = int(card.get("interval") or 0)
        # keep max interval across cards of the same note
        note_interval[nid] = max(note_interval.get(nid, 0), ivl)

    con = connect()
    try:
        user_id = get_user_id(con, user)
        existing = {
            row["lemma"]: dict(row)
            for row in con.execute(
                "SELECT lemma, status, anki_note_id, anki_interval FROM user_words WHERE user_id = ?",
                (user_id,),
            )
        }

        synced = []
        anki_lemmas: set[str] = set()
        notes_without_sqlite = []

        for note in notes_info:
            nid = int(note["noteId"])
            fields = note.get("fields") or {}
            word_field = fields.get("Word") or {}
            lemma = (word_field.get("value") or "").strip().lower()
            if not lemma:
                continue
            anki_lemmas.add(lemma)
            ivl = note_interval.get(nid, 0)
            status = "known" if ivl >= known_days else "learning"

            prev = existing.get(lemma)
            # Don't overwrite ignored unless they have a note we're syncing —
            # if ignored but note exists, leave ignored alone.
            if prev and prev["status"] == "ignored":
                notes_without_sqlite.append(
                    {
                        "lemma": lemma,
                        "note_id": nid,
                        "reason": "sqlite status is ignored; skipped status update",
                        "interval": ivl,
                    }
                )
                continue

            upsert_user_word(
                con,
                user_id=user_id,
                lemma=lemma,
                status=status,
                anki_note_id=nid,
                anki_interval=ivl,
            )
            synced.append(
                {
                    "lemma": lemma,
                    "note_id": nid,
                    "interval": ivl,
                    "status": status,
                }
            )

            if lemma not in existing:
                notes_without_sqlite.append(
                    {
                        "lemma": lemma,
                        "note_id": nid,
                        "reason": "created sqlite row from Anki note",
                        "interval": ivl,
                        "resolved": True,
                    }
                )

        # Orphans: sqlite learning/known with missing/invalid Anki note
        sqlite_without_note = []
        for lemma, row in existing.items():
            if row["status"] == "ignored":
                continue
            nid = row["anki_note_id"]
            if lemma in anki_lemmas:
                continue
            # verify note still exists if we have an id
            missing = True
            if nid is not None:
                info = ac.invoke("notesInfo", notes=[int(nid)]) or []
                if info and info[0].get("noteId"):
                    # note exists but maybe different deck / empty Word
                    missing = False
            if missing:
                sqlite_without_note.append(
                    {
                        "lemma": lemma,
                        "status": row["status"],
                        "anki_note_id": nid,
                        "actions": [
                            "create_empty_card",
                            "ignore",
                            "remove_from_table",
                        ],
                    }
                )

        return {
            "ok": True,
            "user": user,
            "deck": deck,
            "known_interval_days": known_days,
            "synced_count": len(synced),
            "synced": synced,
            "orphans": {
                "sqlite_without_anki_note": sqlite_without_note,
                "anki_notes_info": [
                    n for n in notes_without_sqlite if not n.get("resolved")
                ],
            },
        }
    finally:
        con.close()


def main() -> None:
    ap = argparse.ArgumentParser(description="Sync user_words with Anki deck")
    ap.add_argument("--user", default="Default")
    args = ap.parse_args()
    try:
        result = sync_deck(args.user)
    except (AnkiConnectError, ValueError, FileNotFoundError) as e:
        print(json.dumps({"ok": False, "error": str(e)}, ensure_ascii=False))
        sys.exit(1)
    print(json.dumps(result, ensure_ascii=False, indent=2))


if __name__ == "__main__":
    main()
