-- Per-user FreeDictionary lookup: ignore senses/translations by Wiktionary tags.

ALTER TABLE users
  ADD COLUMN IF NOT EXISTS fd_ignored_tags TEXT[] NOT NULL
    DEFAULT ARRAY['manglish', 'india', 'obsolete']::TEXT[];
