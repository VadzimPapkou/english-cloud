-- Per-user Anki preferences + permanent dictionary API cache.

ALTER TABLE users
  ADD COLUMN IF NOT EXISTS anki_deck TEXT;

ALTER TABLE users
  ADD COLUMN IF NOT EXISTS anki_dictionary_source TEXT NOT NULL DEFAULT 'freedictionary';

DO $$
BEGIN
  ALTER TABLE users
    ADD CONSTRAINT users_anki_dictionary_source_check
    CHECK (anki_dictionary_source IN ('cambridge', 'freedictionary'));
EXCEPTION
  WHEN duplicate_object THEN NULL;
END $$;

CREATE TABLE IF NOT EXISTS dictionary_cache (
  source TEXT NOT NULL,
  lemma TEXT NOT NULL,
  payload JSONB NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  PRIMARY KEY (source, lemma)
);

CREATE INDEX IF NOT EXISTS idx_dictionary_cache_created
  ON dictionary_cache (created_at);
