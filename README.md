# English Cloud

Cloud MVP for English vocab learning: Postgres vocab DB, Next.js **/videos** + **/anki**, and **browser → AnkiConnect** card create (with an IndexedDB queue when Anki is closed).

## Stack

| Service                    | Role                                                        |
| -------------------------- | ----------------------------------------------------------- |
| `postgres`                 | users, words, user_words (status + optional `anki_note_id`) |
| `web`                      | Next.js app (`admin` / `admin`) on `:3000`                  |
| Anki Desktop + AnkiConnect | on your machine (`:8765`) — where notes actually live       |

## Quick start

```bash
cp .env.example .env
docker compose up --build
```

Open http://localhost:3000 and sign in with **admin / admin**.

### AnkiConnect (required for cards)

1. Install add-on `2055492159`, restart Anki.
2. Tools → Add-ons → AnkiConnect → Config — paste the JSON from the **/anki** page (includes `http://localhost:3000`), restart Anki.
3. Keep Anki open. Offline cards wait in **Profile** (IndexedDB) until Connect is back.

### Local web (without full compose)

```bash
# start postgres
npm run web:install
npm run migrate   # schema + seed words if table is empty
npm run dev
```

### Vocabulary seed

`words` comes from the same sources as the sibling `english` repo (`scripts/vocab-db`):

- CEFR-J A1–B2 + Octanove C1–C2 + OpenSubtitles 2018 frequency fallback
- raw files: `data/words/raw/` · attributions: `data/words/SOURCES.txt`
- rebuild CSV: `npm run vocab:build`
- `npm run migrate` seeds when `words` is empty
- manual upsert: `npm run seed:words` · replace: `npm run seed:words -- --replace`
- Docker entrypoint: full SQL migrate, then seed if empty (`SEED_WORDS=1` to force)

## App tabs

- **Video** — browse anime via **AniList** (search + filters). Streams: in-process providers (vendored Anivexa sources under `apps/web/src/lib/anime/vendor/anivexa`), tried in order until one returns playable HLS/MP4. Proxy `.m3u8`/`.ts` through Next.js. Unused episode rows expire after `ANIME_CACHE_TTL_HOURS` (default 2h); subtitle rows persist. **Dub** captions: AniList→IMDb/TVDB, then SubVault → SubDL → OpenSubtitles. Notes: `docs/anime-dub-subs.md`, `docs/anime-stream-proxy.md`.
- **/videos** — hub cards → `/videos/anime`, `/videos/upload`; watch at `/videos/anime/[season]/[ep]`.
- **/anki** — AnkiConnect status, setup steps, flush queue.
- **/profile** — CEFR base level + offline Anki card queue (IndexedDB).

## Browser extension (YouTube)

`apps/extension` — YouTube captions with CEFR paint, dictionary lookup on click, Anki cards. Popup is plain `options/`.

```bash
npm run extension:install && npm run extension:setup && npm run extension:build
```

Load unpacked: `apps/extension`. Details: `apps/extension/README.md`.

## Cloud Agent

This repo is on GitHub (`VadzimPapkou/english-cloud`). Start a Cloud Agent from:

1. Open this folder in Cursor (**File → Open Folder → english-cloud**), or
2. [cursor.com/agents](https://cursor.com/agents) targeting the `VadzimPapkou/english-cloud` GitHub repo.

Do **not** launch Cloud Agents from the local-only `english` workspace (it has no remotes).
