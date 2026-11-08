# content.st video probe

Find whether a watch page loads media from `content.st`.

## Scripts

```bash
cd scripts/anime

# Single watch page (only appends to hits file when content.st is found)
node find-content-st.mjs --url "https://example.com/watch/..." --wait 15
node find-content-st.mjs --url "..." --headed --site-id reanime

# Batch scan EverythingMoe anime catalog homes (heuristic watch discovery)
node scan-content-st.mjs --from 1 --to 30 --wait 12
node scan-content-st.mjs --only gotaku,anizone,xanime --headed
```

## Outputs

| File | Meaning |
|------|---------|
| `output/moe-anime-catalog.json` | Anime streaming list from [everythingmoe.com](https://everythingmoe.com/) |
| `output/content-st-results.jsonl` | Per-site probe log (hit / no / uncertain) |
| `output/content-st-hits.jsonl` | **Only** pages where a `content.st` media URL was captured |

## Notes

- Matching is host-based (`content.st` / `*.content.st`), not the JS substring `content.style`.
- Network requests are monitored in addition to `<video>` / `<iframe>` / `<source>`.
- Cloudflare / age walls / SPA episode pickers can yield `uncertain-no-media` — re-check those manually with a real episode URL via `find-content-st.mjs`.
