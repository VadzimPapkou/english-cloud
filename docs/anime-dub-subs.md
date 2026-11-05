# Anime English dub dialogue captions

Goal: full English dialogue timed to the **English dub** audio (not JP softsubs / signs-only).

HiAnime / MegaCloud **dub** embeds only ship sparse Signs/Songs softsubs. Sub-mode English softsubs are timed to Japanese audio and desync with dub.

## Backup: ani.pm / settlar (deprecated)

**Status:** kept for reference, **not used** in the live pipeline (wording often diverges from the HiAnime/Funimation-style dub you hear).

**Code:** [`scripts/anime/backup/fetch-anipm-subs.mjs`](../scripts/anime/backup/fetch-anipm-subs.mjs)

**How it worked:**
1. Search/resolve series on `ani.pm` JSON API
2. Open watch page in Playwright Chromium
3. Click DUB, play settlar iframe
4. Intercept HLS master (`media.settlar.io`) + `.vtt` bodies
5. Prefer track named `English CC (Dub)`, strip `X-TIMESTAMP-MAP`, write WebVTT

```bash
cd scripts/anime
npm i && npx playwright install chromium
PLAYWRIGHT_BROWSERS_PATH="$HOME/Library/Caches/ms-playwright" \
  node backup/fetch-anipm-subs.mjs \
  --query "The Apothecary Diaries" --ep 2 --lang dub --out /tmp/ep2.anipm.vtt
```

**Why demoted:** CC text does not fully match the English dub lines on the video we download (adaptation / source mismatch). Fine as a last-resort scraper, not “ideal”.

## Storage

All episode captions used by the player live in Postgres (`anime_subtitle_files`) and are kept indefinitely (episode cache TTL does not delete them).
`ensureModeSubtitles` reuses a matching DB row; only if missing it downloads and inserts.

## Preferred download sources (ranked)

### 1. Official EN Dub SDH / HI (best text)

Closed captions written for the English dub script (hearing-impaired / SDH).

| Source | Notes |
|--------|--------|
| OpenSubtitles REST (`OPENSUBTITLES_API_KEY`) | Prefer `hearing_impaired`, filenames with `sdh` / `dub` |
| SubDL (`SUBDL_API_KEY`) | Same scoring; `hi=1` first |
| Sibling `english/scripts/subtitles/download.py` | Uses that repo’s API keys; result is then stored in Postgres |

Timing can drift vs HiAnime cuts (different intro length). Text quality is usually best when the release matches.

### 2. ASR from the local dub file (best sync)

Transcribe the **same** `.mp4` we play → cues lock to what you hear.

| Approach | Notes |
|----------|--------|
| **Groq Whisper** (`GROQ_API_KEY`, already in this app) | `whisper-large-v3` / turbo, `verbose_json` segments → VTT. Chunk if >25MB free-tier. Current primary unrestricted path when video is on disk. |
| Local faster-whisper / [verbatim](https://github.com/wastedpadre/verbatim) | GPU/CPU offline; Verbatim is purpose-built “dubtitles” + glossary from JP softsubs |
| mlx-whisper (Apple Silicon) | Same idea, local |

Tradeoff: ASR typos / name misspellings vs perfect timing. Good for learning; optional glossary prompt helps names.

### 3. Manual / community EN Dub CC packs

- Blu-ray groups that mux English Dub + Closed Captions (e.g. KaiDubs-style releases)
- Community Drive packs tagged “Anime English Dub CC/SDH” (often paid / invite)
- GitHub dumps like EDATRIBE-derived repos — coverage spotty, license unclear

Not automated in this repo.

### 4. What does **not** work for dub

- HiAnime dub softsubs → signs/songs only
- HiAnime / Jimaku / Kitsunekko English softsubs from **sub** streams → JP timing
- Pairing JP softsubs with EN audio → wrong wording and often wrong timing
- Crunchyroll web: many titles still lack EN dub CC after Funimation merge

## Live pipeline

1. **DB hit** — existing `English (dub)` / `English (sub)` row for the episode
2. Else download via `fetchDubDialogueSubtitles` / HiAnime softsubs:
   - OpenSubtitles API → SubDL → `english` `download.py` → Groq Whisper on `video_path`
3. Insert into Postgres and serve via `/api/anime/subs/:id`

ani.pm is **out** of this chain; restore only via the backup script above.
