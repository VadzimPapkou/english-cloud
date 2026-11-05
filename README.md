# English Cloud

Cloud MVP for English vocab learning: Postgres vocab DB, self-hosted Anki sync (`admin`/`admin`), headless AnkiConnect, and a Next.js app with **/videos** and **/anki** routes.

## Stack

| Service | Role |
|---------|------|
| `postgres` | users, words, user_words, media, sync_events |
| `anki-sync` | Anki syncserver (`SYNC_USER1=admin:admin`) |
| `anki` | headless collection + AnkiConnect on `:8765` |
| `web` | Next.js app (`admin` / `admin`) on `:3000` |

## Quick start

```bash
cp .env.example .env
# set GROQ_API_KEY in .env (AI RU glosses on card create)
docker compose up --build
```

Open http://localhost:3000 and sign in with **admin / admin**.

Card create pulls Cambridge fields, then calls **Groq** for AI Russian glosses only (appended under an `AI` heading in Translation). No Cursor skills / mnemonics.

### Local web (without full compose)

```bash
# start at least postgres (+ anki services if you need sync)
npm run web:install
npm run migrate          # schema
npm run dev
```

## App tabs

- **Video** — browse anime via HiAnime, resolve HLS from ZokoAnime (Consumet-shaped sources; optional `CONSUMET_API_BASE` mirror), proxy `.m3u8`/`.ts` through the Next.js backend (signed tokens + short memory cache). Unused episode rows expire after `ANIME_CACHE_TTL_HOURS` (default 2h); subtitle rows in Postgres are kept indefinitely. Pick/upload subtitles in Postgres, or open local video + `.vtt`/`.srt`. Word hover pauses playback; LMB/RMB opens Anki/known/ignore menu. **Dub** captions: SubVault → OpenSubtitles / SubDL (pluggable via `DUB_SUBS_PROVIDERS`). **Sub**: ZokoAnime English softsubs. Notes: `docs/anime-dub-subs.md`.
- **/videos** — hub cards → `/videos/anime`, `/videos/upload`; watch at `/videos/anime/[season]/[ep]`.
- **/anki** — sync URL + `admin`/`admin`, AnkiConnect status, force sync.
  In Anki’s login dialog the first field is labeled **Email / AnkiWeb ID** — type `admin` there (not a real email). Sync server must be running (`docker compose up anki-sync` or `npm run anki:syncserver`).

## Cloud Agent

This repo is on GitHub (`VadzimPapkou/english-cloud`). Start a Cloud Agent from:

1. Open this folder in Cursor (**File → Open Folder → english-cloud**), or
2. [cursor.com/agents](https://cursor.com/agents) targeting the `VadzimPapkou/english-cloud` GitHub repo.

Do **not** launch Cloud Agents from the local-only `english` workspace (it has no remotes).
