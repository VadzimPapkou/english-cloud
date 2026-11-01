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
  source TEXT NOT NULL DEFAULT 'import',
  pos TEXT
);

CREATE INDEX IF NOT EXISTS idx_words_cefr ON words(cefr);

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

INSERT INTO users (username, password_hash, base_level)
VALUES (
  'admin',
  '$2b$10$.5bbAhyJIslX6pZYVI7FFuCVIPtbf6qv33wmBj/s/tj5.pRs1Ka8K',
  'B1'
)
ON CONFLICT (username) DO NOTHING;
