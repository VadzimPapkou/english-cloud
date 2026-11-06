# Anime stream proxy

Playback resolves HLS/MP4 into a Consumet-shaped payload, then proxies playlists and segments through Next.js.

## Pipeline

1. **Catalog / search** — AniList GraphQL (`apps/web/src/lib/anime/anilist.ts`). No API key.
2. **Identity** — `sourceId` is the numeric AniList media id.
3. **Episodes + streams** — in-process providers vendored from [Anivexa-API](https://github.com/walterwhite-69/Anivexa-API) at `apps/web/src/lib/anime/vendor/anivexa/`.
   - Orchestrator: `apps/web/src/lib/anime/anivexa.ts`
   - Tries providers **in order** until one returns episodes / playable direct streams
   - Default order: `kaa → anikoto → animegg → aniwaves → anizone → animenosub → senshi → reanime → animeonsen → anipm → animedunya → mkissa`
   - Override: `ANIME_STREAM_PROVIDERS=kaa,anikoto,animegg`
4. **Proxy** — signed hop for child playlists / `.ts` / keys.

No separate Anivexa HTTP process. Legacy HiAnime/Zoko remains only for old non-numeric `sourceId` rows.

## Proxy

| Route | Role |
|-------|------|
| `GET /api/anime/cache/:id/video` | Resolve sources, fetch master playlist, rewrite URIs |
| `GET /api/anime/proxy?t=…` | Signed hop for child playlists / `.ts` / keys |

Tokens are HMAC-signed (`SESSION_SECRET`) with url + referer + expiry. Upstream fetches prefer `got-scraping` (TLS fingerprint), with `fetch` fallback.

## Env

```bash
ANIME_CACHE_TTL_HOURS=2
# ANIME_STREAM_PROVIDERS=kaa,anikoto,animegg
```
