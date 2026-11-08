-- Per-user anime continue-watching: one row per show (last episode + mode).
CREATE TABLE IF NOT EXISTS user_anime_progress (
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  source_id TEXT NOT NULL,
  title TEXT NOT NULL,
  cover_image TEXT,
  last_episode TEXT NOT NULL,
  last_mode TEXT NOT NULL DEFAULT 'dub'
    CHECK (last_mode IN ('sub', 'dub')),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  PRIMARY KEY (user_id, source_id)
);

CREATE INDEX IF NOT EXISTS idx_user_anime_progress_updated
  ON user_anime_progress (user_id, updated_at DESC);
