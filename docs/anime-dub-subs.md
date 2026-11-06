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
Each row has `provider_id` → `anime_subtitle_providers` plus optional `provider_ref` (release/filename/url).
`ensureModeSubtitles` reuses a matching DB row; only if missing it downloads and inserts.

## Preferred download sources (ranked)

Providers live under `apps/web/src/lib/anime/subs/providers/`. Add a new
`DubSubsProvider` there, register it in `providers/index.ts`, and optionally
put its id in `DUB_SUBS_PROVIDERS`. Default order when the env is unset:

`subvault → subdl → opensubtitles`

Lookup is by **external id**, not fuzzy title when possible:

1. Numeric `source_id` = AniList id
2. ARM (`arm.haglund.dev`) + ani.zip → IMDb / TVDB / season+episode
3. Providers query by those ids (SubDL/OpenSubtitles → IMDb, SubVault → TVDB)

If a provider is unavailable (`isAvailable` false) or `fetch` throws, the next
one in the chain is tried; only after all fail does the download error out.

### 1. Community / official EN dialogue CC (best text)

Closed captions written for the English script (hearing-impaired / SDH preferred).

| Source | Notes |
|--------|--------|
| SubVault / Gestdown (no key) | TVDB id; Addic7ed + SuperSubtitles; prefer `hearingImpaired` |
| SubDL (`SUBDL_API_KEY`) | IMDb id; prefer `hi` / `sdh` / `dub` (season zips often only ship E01) |
| OpenSubtitles REST (`OPENSUBTITLES_API_KEY`) | IMDb id; `hearing_impaired` preferred; quota-limited |
| Sibling `english/scripts/subtitles/download.py` (`english-script`) | Opt-in via `DUB_SUBS_PROVIDERS`; uses that repo’s API keys |

Timing can drift vs HiAnime cuts (different intro length). Text quality is usually best when the release matches.

### 2. Manual / community EN Dub CC packs

- Blu-ray groups that mux English Dub + Closed Captions (e.g. KaiDubs-style releases)
- Community Drive packs tagged “Anime English Dub CC/SDH” (often paid / invite)
- GitHub dumps like EDATRIBE-derived repos — coverage spotty, license unclear

Not automated in this repo.

### 3. What does **not** work for dub

- HiAnime dub softsubs → signs/songs only
- HiAnime / Jimaku / Kitsunekko English softsubs from **sub** streams → JP timing
- Pairing JP softsubs with EN audio → wrong wording and often wrong timing
- Crunchyroll web: many titles still lack EN dub CC after Funimation merge

## Live pipeline

1. **DB hit** — existing `English (dub)` / `English (sub)` row for the episode
2. Else download:
   - **dub** — `fetchDubDialogueSubtitles`: AniList→IMDb/TVDB, then SubVault → SubDL → OpenSubtitles (`DUB_SUBS_PROVIDERS`)
   - **sub** — softsubs from the stream provider watch response when present; legacy HiAnime/Zoko for old slug ids
3. Insert into Postgres and serve via `/api/anime/subs/:id`

Streams come from in-process providers (AniList id). ani.pm is **out** of this chain; restore only via the backup script above.
