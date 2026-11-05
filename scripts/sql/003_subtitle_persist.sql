-- Keep subtitle rows when episode cache entries expire.
ALTER TABLE anime_subtitle_files
  DROP CONSTRAINT IF EXISTS anime_subtitle_files_episode_file_id_fkey;

ALTER TABLE anime_subtitle_files
  ADD CONSTRAINT anime_subtitle_files_episode_file_id_fkey
  FOREIGN KEY (episode_file_id) REFERENCES anime_episode_files(id)
  ON DELETE SET NULL;
