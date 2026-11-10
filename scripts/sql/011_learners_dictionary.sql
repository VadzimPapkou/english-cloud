-- Allow Merriam-Webster Learner's Dictionary as Anki dictionary source.

ALTER TABLE users DROP CONSTRAINT IF EXISTS users_anki_dictionary_source_check;

DO $$
BEGIN
  ALTER TABLE users
    ADD CONSTRAINT users_anki_dictionary_source_check
    CHECK (anki_dictionary_source IN ('cambridge', 'freedictionary', 'wordnet', 'learners'));
EXCEPTION
  WHEN duplicate_object THEN NULL;
END $$;
