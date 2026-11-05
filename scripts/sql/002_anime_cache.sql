CREATE TABLE IF NOT EXISTS anime_episode_files (
  id SERIAL PRIMARY KEY,
  source_id TEXT NOT NULL,
  title TEXT NOT NULL,
  episode TEXT NOT NULL,
  mode TEXT NOT NULL CHECK (mode IN ('sub', 'dub')),
  status TEXT NOT NULL CHECK (status IN ('queued', 'downloading', 'ready', 'error')),
  video_path TEXT,
  bytes BIGINT,
  error TEXT,
  last_used_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (source_id, episode, mode)
);

CREATE INDEX IF NOT EXISTS idx_anime_episode_files_last_used
  ON anime_episode_files (last_used_at);
CREATE INDEX IF NOT EXISTS idx_anime_episode_files_status
  ON anime_episode_files (status);

CREATE TABLE IF NOT EXISTS anime_subtitle_providers (
  id TEXT PRIMARY KEY,
  label TEXT NOT NULL,
  description TEXT
);

INSERT INTO anime_subtitle_providers (id, label, description) VALUES
  ('subvault', 'SubVault', 'Gestdown aggregator (Addic7ed + SuperSubtitles)'),
  ('opensubtitles', 'OpenSubtitles', 'OpenSubtitles.com REST API'),
  ('subdl', 'SubDL', 'SubDL API'),
  ('english-script', 'english download.py', 'Sibling english repo subtitle script'),
  ('stream', 'Stream softsubs', 'HiAnime / ZokoAnime embed softsubs'),
  ('upload', 'Upload', 'Manual user upload'),
  ('external', 'External (legacy)', 'Pre-provider external download')
ON CONFLICT (id) DO NOTHING;

CREATE TABLE IF NOT EXISTS anime_subtitle_files (
  id SERIAL PRIMARY KEY,
  episode_file_id INTEGER REFERENCES anime_episode_files(id) ON DELETE SET NULL,
  source_id TEXT NOT NULL,
  title TEXT NOT NULL,
  episode TEXT NOT NULL,
  lang TEXT NOT NULL DEFAULT 'en',
  label TEXT NOT NULL,
  provider_id TEXT NOT NULL REFERENCES anime_subtitle_providers(id),
  provider_ref TEXT,
  content TEXT NOT NULL,
  last_used_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_anime_subtitle_files_episode
  ON anime_subtitle_files (source_id, episode);
CREATE INDEX IF NOT EXISTS idx_anime_subtitle_files_last_used
  ON anime_subtitle_files (last_used_at);
CREATE INDEX IF NOT EXISTS idx_anime_subtitle_files_episode_file
  ON anime_subtitle_files (episode_file_id);
CREATE INDEX IF NOT EXISTS idx_anime_subtitle_files_provider
  ON anime_subtitle_files (provider_id);
