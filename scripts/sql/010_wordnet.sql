-- Open English Wordnet tables + allow wordnet as Anki dictionary source.

ALTER TABLE users DROP CONSTRAINT IF EXISTS users_anki_dictionary_source_check;

DO $$
BEGIN
  ALTER TABLE users
    ADD CONSTRAINT users_anki_dictionary_source_check
    CHECK (anki_dictionary_source IN ('cambridge', 'freedictionary', 'wordnet'));
EXCEPTION
  WHEN duplicate_object THEN NULL;
END $$;

CREATE TABLE IF NOT EXISTS wn_synset (
  id TEXT PRIMARY KEY,
  pos TEXT NOT NULL,
  definition TEXT NOT NULL,
  examples TEXT[] NOT NULL DEFAULT '{}',
  members TEXT[] NOT NULL DEFAULT '{}',
  ili TEXT
);

CREATE TABLE IF NOT EXISTS wn_entry (
  id SERIAL PRIMARY KEY,
  lemma TEXT NOT NULL,
  pos TEXT NOT NULL,
  phonetic_us TEXT,
  phonetic_gb TEXT,
  UNIQUE (lemma, pos)
);

CREATE INDEX IF NOT EXISTS idx_wn_entry_lemma ON wn_entry (lemma);

CREATE TABLE IF NOT EXISTS wn_sense (
  id TEXT PRIMARY KEY,
  entry_id INTEGER NOT NULL REFERENCES wn_entry(id) ON DELETE CASCADE,
  synset_id TEXT NOT NULL REFERENCES wn_synset(id) ON DELETE CASCADE,
  sense_n INTEGER NOT NULL DEFAULT 0
);

CREATE INDEX IF NOT EXISTS idx_wn_sense_entry ON wn_sense (entry_id);
CREATE INDEX IF NOT EXISTS idx_wn_sense_synset ON wn_sense (synset_id);

CREATE TABLE IF NOT EXISTS wn_rel (
  src_synset TEXT NOT NULL REFERENCES wn_synset(id) ON DELETE CASCADE,
  rel TEXT NOT NULL,
  dst_synset TEXT NOT NULL,
  PRIMARY KEY (src_synset, rel, dst_synset)
);

CREATE INDEX IF NOT EXISTS idx_wn_rel_dst ON wn_rel (dst_synset);
