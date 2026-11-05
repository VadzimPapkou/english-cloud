-- Provider catalog + per-row provider metadata (replaces source_kind).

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

ALTER TABLE anime_subtitle_files
  ADD COLUMN IF NOT EXISTS provider_id TEXT,
  ADD COLUMN IF NOT EXISTS provider_ref TEXT;

-- Backfill from legacy source_kind when present.
DO $$
BEGIN
  IF EXISTS (
    SELECT 1
    FROM information_schema.columns
    WHERE table_schema = 'public'
      AND table_name = 'anime_subtitle_files'
      AND column_name = 'source_kind'
  ) THEN
    UPDATE anime_subtitle_files
    SET provider_id = source_kind
    WHERE provider_id IS NULL
      AND source_kind IN (
        SELECT id FROM anime_subtitle_providers
      );
  END IF;
END $$;

UPDATE anime_subtitle_files
SET provider_id = 'external'
WHERE provider_id IS NULL;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1
    FROM pg_constraint
    WHERE conname = 'anime_subtitle_files_provider_id_fkey'
  ) THEN
    ALTER TABLE anime_subtitle_files
      ADD CONSTRAINT anime_subtitle_files_provider_id_fkey
      FOREIGN KEY (provider_id) REFERENCES anime_subtitle_providers(id);
  END IF;
END $$;

ALTER TABLE anime_subtitle_files
  ALTER COLUMN provider_id SET NOT NULL;

ALTER TABLE anime_subtitle_files
  DROP COLUMN IF EXISTS source_kind;

CREATE INDEX IF NOT EXISTS idx_anime_subtitle_files_provider
  ON anime_subtitle_files (provider_id);
