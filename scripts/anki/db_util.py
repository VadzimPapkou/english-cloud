"""SQLite helpers for users / user_words."""

from __future__ import annotations

import sqlite3
from pathlib import Path

from env_util import get_config

USER_SCHEMA = """
CREATE TABLE IF NOT EXISTS users (
  id INTEGER PRIMARY KEY,
  name TEXT NOT NULL UNIQUE,
  base_level TEXT NOT NULL DEFAULT 'B1' CHECK(base_level IN ('A1','A2','B1','B2','C1','C2')),
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS user_words (
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  lemma TEXT NOT NULL,
  status TEXT NOT NULL CHECK(status IN ('ignored','learning','known')),
  anki_note_id INTEGER,
  anki_interval INTEGER,
  updated_at TEXT NOT NULL DEFAULT (datetime('now')),
  PRIMARY KEY (user_id, lemma)
);
"""


def connect(db_path: Path | None = None) -> sqlite3.Connection:
    cfg = get_config()
    path = db_path or cfg["vocab_db_path"]
    if not Path(path).exists():
        raise FileNotFoundError(f"vocab DB not found: {path}")
    con = sqlite3.connect(path)
    con.row_factory = sqlite3.Row
    con.execute("PRAGMA foreign_keys = ON")
    con.executescript(USER_SCHEMA)
    row = con.execute("SELECT id FROM users WHERE name = ?", ("Default",)).fetchone()
    if row is None:
        con.execute(
            "INSERT INTO users(name, base_level) VALUES (?, ?)",
            ("Default", "B1"),
        )
        con.commit()
    return con


def get_user_id(con: sqlite3.Connection, name: str = "Default") -> int:
    row = con.execute("SELECT id FROM users WHERE name = ?", (name,)).fetchone()
    if row is None:
        raise ValueError(f"user not found: {name}")
    return int(row["id"])


def upsert_user_word(
    con: sqlite3.Connection,
    *,
    user_id: int,
    lemma: str,
    status: str,
    anki_note_id: int | None = None,
    anki_interval: int | None = None,
) -> None:
    con.execute(
        """
        INSERT INTO user_words(user_id, lemma, status, anki_note_id, anki_interval, updated_at)
        VALUES (?, ?, ?, ?, ?, datetime('now'))
        ON CONFLICT(user_id, lemma) DO UPDATE SET
          status = excluded.status,
          anki_note_id = COALESCE(excluded.anki_note_id, user_words.anki_note_id),
          anki_interval = COALESCE(excluded.anki_interval, user_words.anki_interval),
          updated_at = datetime('now')
        """,
        (user_id, lemma.lower(), status, anki_note_id, anki_interval),
    )
    con.commit()
