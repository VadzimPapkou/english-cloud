-- Per-user UI language (chrome / labels), independent of content language.

ALTER TABLE users
  ADD COLUMN IF NOT EXISTS ui_locale TEXT NOT NULL DEFAULT 'en';

ALTER TABLE users
  DROP CONSTRAINT IF EXISTS users_ui_locale_check;

ALTER TABLE users
  ADD CONSTRAINT users_ui_locale_check
  CHECK (ui_locale IN ('en', 'ru'));
