# Anime stream proxy

Playback no longer downloads mp4 via `ani-cli`. The app resolves HLS from **ZokoAnime** (via HiAnime servers) into a Consumet-shaped payload, then proxies playlists and segments through Next.js.

## Why not public Consumet?

- `api.consumet.org` redirects to self-host docs (shut down).
- Current `@consumet/extensions` (1.8.x) **removed Gogoanime**; remaining scrapers (`Hianime`, `AnimeKai`, …) are flaky against live CF.

## Default provider path

1. Search / episode list — HiAnime HTML/API (`ANIME_SOURCE_BASE`, default `https://hianime.at`).
2. Stream — ZokoAnime embed (`window.__P` XOR `otaku-embed-v1`) → `src` master `.m3u8`.
3. Optional — if `CONSUMET_API_BASE` is set, try that REST mirror first, then fall back to ZokoAnime.

## Proxy

| Route | Role |
|-------|------|
| `GET /api/anime/cache/:id/video` | Resolve sources, fetch master playlist, rewrite URIs |
| `GET /api/anime/proxy?t=…` | Signed hop for child playlists / `.ts` / keys |

Tokens are HMAC-signed (`SESSION_SECRET`) with url + referer + expiry. Upstream fetches prefer `got-scraping` (TLS fingerprint), with `fetch` fallback. Playlists cached ~5m, segments ~30m (in-process, ~64MB cap).

## Client

Anime episodes use `@videojs/react` **HlsJsVideo** (Chrome/Firefox). Local uploads stay on native `<Video>`.

## Env

```bash
ANIME_SOURCE_BASE=https://hianime.at
ANIME_CACHE_TTL_HOURS=2          # episode DB row TTL (subtitles persist)
# CONSUMET_API_BASE=http://localhost:3001
# CONSUMET_PROVIDER=gogoanime
```
