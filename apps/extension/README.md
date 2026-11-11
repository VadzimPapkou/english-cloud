# English Cloud Extension

YouTube caption paint + dictionary lookup + Anki cards via `apps/web`.

## What it does

1. Splits YouTube captions into words and paints them like the web player (`unknown` / `learning` / …)
2. Click a word → lookup in your preferred dictionary + status / Anki actions
3. Create Anki card (API enrich → AnkiConnect)

## Layout

```
apps/extension/           ← load this folder in Chrome
  manifest.json
  options/                ← popup (API URL + login)
  extension/src/          ← content + background (Vite)
  extension/dist/         ← build output
```

## Build

```bash
npm run extension:install
npm run extension:setup
npm run extension:build
```

Chrome → `chrome://extensions` → Load unpacked → `apps/extension`.

Click the icon → set API URL → log in (same user as the site). AnkiConnect on `127.0.0.1:8765` for card push.
