#!/usr/bin/env python3
"""One-shot migrate words + user_words from english vocab.sqlite into Postgres.

Usage (from english-cloud root):
  DATABASE_URL=postgres://english:english@localhost:5432/english \\
  VOCAB_SQLITE_PATH=/Users/vadim/projects/english/vocab.sqlite \\
  python3 scripts/migrate_vocab.py
"""

from __future__ import annotations

import os
import sqlite3
import sys
from pathlib import Path

try:
    import psycopg
except ImportError:
    print("Install psycopg: pip install 'psycopg[binary]'", file=sys.stderr)
    sys.exit(1)


DEFAULT_SQLITE = "/Users/vadim/projects/english/vocab.sqlite"
DEFAULT_DATABASE_URL = "postgres://english:english@127.0.0.1:5432/english"


def load_dotenv() -> None:
    root = Path(__file__).resolve().parents[1]
    for name in (".env", ".env.example"):
        path = root / name
        if not path.exists():
            continue
        for line in path.read_text(encoding="utf-8").splitlines():
            line = line.strip()
            if not line or line.startswith("#") or "=" not in line:
                continue
            key, _, value = line.partition("=")
            os.environ.setdefault(key.strip(), value.strip().strip('"').strip("'"))
        break


def ensure_schema(pg: psycopg.Connection) -> None:
    pg.execute(
        """
        CREATE TABLE IF NOT EXISTS users (
          id SERIAL PRIMARY KEY,
          username TEXT NOT NULL UNIQUE,
          password_hash TEXT NOT NULL,
          base_level TEXT NOT NULL DEFAULT 'B1'
            CHECK (base_level IN ('A1','A2','B1','B2','C1','C2')),
          created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
        );

        CREATE TABLE IF NOT EXISTS words (
          lemma TEXT PRIMARY KEY,
          cefr TEXT,
          freq_rank INTEGER,
          freq_count INTEGER,
          source TEXT,
          pos TEXT
        );

        CREATE TABLE IF NOT EXISTS user_words (
          user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
          lemma TEXT NOT NULL,
          status TEXT NOT NULL CHECK (status IN ('ignored','learning','known')),
          anki_note_id BIGINT,
          anki_interval INTEGER,
          updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
          PRIMARY KEY (user_id, lemma)
        );

        CREATE TABLE IF NOT EXISTS media_assets (
          id SERIAL PRIMARY KEY,
          user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
          title TEXT NOT NULL,
          video_path TEXT NOT NULL,
          subtitle_path TEXT NOT NULL,
          created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
        );

        CREATE TABLE IF NOT EXISTS sync_events (
          id SERIAL PRIMARY KEY,
          kind TEXT NOT NULL,
          status TEXT NOT NULL,
          detail TEXT,
          created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
        );
        """
    )


def ensure_admin(pg: psycopg.Connection) -> int:
    row = pg.execute(
        "SELECT id FROM users WHERE username = %s", ("admin",)
    ).fetchone()
    if row:
        return int(row[0])

    try:
        import bcrypt

        password_hash = bcrypt.hashpw(b"admin", bcrypt.gensalt(rounds=10)).decode()
    except Exception:
        # precomputed bcrypt for "admin"
        password_hash = (
            "$2b$10$.5bbAhyJIslX6pZYVI7FFuCVIPtbf6qv33wmBj/s/tj5.pRs1Ka8K"
        )

    row = pg.execute(
        """
        INSERT INTO users (username, password_hash, base_level)
        VALUES (%s, %s, %s)
        ON CONFLICT (username) DO UPDATE SET username = EXCLUDED.username
        RETURNING id
        """,
        ("admin", password_hash, "B1"),
    ).fetchone()
    return int(row[0])


def migrate(sqlite_path: Path, database_url: str) -> None:
    if not sqlite_path.exists():
        raise FileNotFoundError(f"sqlite not found: {sqlite_path}")

    sq = sqlite3.connect(str(sqlite_path))
    sq.row_factory = sqlite3.Row

    with psycopg.connect(database_url, autocommit=False) as pg:
        ensure_schema(pg)
        admin_id = ensure_admin(pg)

        # Prefer base_level from sqlite Default user
        src_user = sq.execute(
            "SELECT base_level FROM users ORDER BY id LIMIT 1"
        ).fetchone()
        if src_user and src_user["base_level"]:
            pg.execute(
                "UPDATE users SET base_level = %s WHERE id = %s",
                (src_user["base_level"], admin_id),
            )

        words = sq.execute(
            "SELECT lemma, cefr, freq_rank, freq_count, source, pos FROM words"
        ).fetchall()
        print(f"migrating {len(words)} words…")
        with pg.cursor() as cur:
            cur.executemany(
                """
                INSERT INTO words (lemma, cefr, freq_rank, freq_count, source, pos)
                VALUES (%s, %s, %s, %s, %s, %s)
                ON CONFLICT (lemma) DO UPDATE SET
                  cefr = EXCLUDED.cefr,
                  freq_rank = EXCLUDED.freq_rank,
                  freq_count = EXCLUDED.freq_count,
                  source = EXCLUDED.source,
                  pos = EXCLUDED.pos
                """,
                [
                    (
                        r["lemma"],
                        r["cefr"],
                        r["freq_rank"],
                        r["freq_count"],
                        r["source"],
                        r["pos"],
                    )
                    for r in words
                ],
            )

        uws = sq.execute(
            """
            SELECT lemma, status, anki_note_id, anki_interval, updated_at
            FROM user_words
            """
        ).fetchall()
        print(f"migrating {len(uws)} user_words → admin id={admin_id}…")
        with pg.cursor() as cur:
            cur.executemany(
                """
                INSERT INTO user_words
                  (user_id, lemma, status, anki_note_id, anki_interval, updated_at)
                VALUES (%s, %s, %s, %s, %s, COALESCE(%s::timestamptz, NOW()))
                ON CONFLICT (user_id, lemma) DO UPDATE SET
                  status = EXCLUDED.status,
                  anki_note_id = COALESCE(EXCLUDED.anki_note_id, user_words.anki_note_id),
                  anki_interval = COALESCE(EXCLUDED.anki_interval, user_words.anki_interval),
                  updated_at = EXCLUDED.updated_at
                """,
                [
                    (
                        admin_id,
                        r["lemma"],
                        r["status"],
                        r["anki_note_id"],
                        r["anki_interval"],
                        r["updated_at"],
                    )
                    for r in uws
                ],
            )

        pg.commit()
        word_count = pg.execute("SELECT COUNT(*) FROM words").fetchone()[0]
        uw_count = pg.execute(
            "SELECT COUNT(*) FROM user_words WHERE user_id = %s", (admin_id,)
        ).fetchone()[0]
        print(f"done. words={word_count} admin_user_words={uw_count}")

    sq.close()


def main() -> None:
    load_dotenv()
    sqlite_path = Path(
        os.environ.get("VOCAB_SQLITE_PATH", DEFAULT_SQLITE)
    ).expanduser()
    database_url = os.environ.get("DATABASE_URL", DEFAULT_DATABASE_URL)
    migrate(sqlite_path, database_url)


if __name__ == "__main__":
    try:
        main()
    except Exception as e:
        print(f"migrate failed: {e}", file=sys.stderr)
        sys.exit(1)
