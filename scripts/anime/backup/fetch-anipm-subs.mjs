#!/usr/bin/env node
/**
 * BACKUP ONLY — not wired into the live app (docs/anime-dub-subs.md).
 *
 * Fetch English CC (Dub) from ani.pm / settlar via Playwright.
 * Kept because wording often diverges from the HiAnime dub we download;
 * useful as a last-resort scraper experiment.
 *
 * Usage (from scripts/anime):
 *   node backup/fetch-anipm-subs.mjs --query "The Apothecary Diaries" --ep 2 --out /tmp/ep2.vtt
 *   node backup/fetch-anipm-subs.mjs --series-id 6393 --ep 2 --out /tmp/ep2.vtt
 *   node backup/fetch-anipm-subs.mjs --url https://ani.pm/anime/the-apothecary-diaries-6393 --ep 2 --out /tmp/ep2.vtt
 */
import { chromium } from "playwright";
import fs from "fs";
import path from "path";

const AGENT =
  "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36";

function parseArgs(argv) {
  const args = {
    query: null,
    seriesId: null,
    url: null,
    ep: 1,
    season: 1,
    lang: "dub",
    out: null,
    headed: false,
    timeoutMs: 90_000,
  };
  const rest = [...argv];
  while (rest.length) {
    const a = rest.shift();
    if (a === "--query") args.query = rest.shift();
    else if (a === "--series-id") args.seriesId = Number(rest.shift());
    else if (a === "--url") args.url = rest.shift();
    else if (a === "--ep") args.ep = Number(rest.shift());
    else if (a === "--season") args.season = Number(rest.shift());
    else if (a === "--lang") args.lang = String(rest.shift()).toLowerCase();
    else if (a === "--out") args.out = path.resolve(rest.shift());
    else if (a === "--headed") args.headed = true;
    else if (a === "--timeout") args.timeoutMs = Number(rest.shift());
    else if (a === "--help" || a === "-h") args.help = true;
    else throw new Error(`Unknown arg: ${a}`);
  }
  return args;
}

function cleanTitle(title) {
  return String(title || "")
    .replace(/\b(?:season|s)\s*\d+\b/gi, " ")
    .replace(/\b(?:\d+(?:st|nd|rd|th)\s+season)\b/gi, " ")
    .replace(/\s+/g, " ")
    .trim()
    .toLowerCase();
}

function seasonFromTitle(title) {
  const m =
    String(title || "").match(/\b(?:season|s)\s*(\d+)\b/i) ||
    String(title || "").match(/\b(\d+)(?:st|nd|rd|th)\s+season\b/i);
  return m ? Number(m[1]) : 1;
}

function scoreHit(hit, query, wantSeason) {
  const title = String(hit.title || "");
  const q = cleanTitle(query);
  const t = cleanTitle(title);
  let s = 0;
  if (t === q) s += 100;
  if (t.startsWith(q) || q.startsWith(t)) s += 40;
  if (t.includes(q) || q.includes(t)) s += 20;
  const hitSeason = seasonFromTitle(title);
  if (hitSeason === wantSeason) s += 50;
  if (wantSeason === 1 && hitSeason === 1 && !/\bseason\b/i.test(title)) s += 20;
  if ((hit.dubCount || 0) > 0) s += 10;
  if ((hit.subCount || 0) > 0) s += 2;
  // prefer finished older seasons slightly when tied
  s += Math.max(0, 30 - Math.abs((hit.year || 2000) - 2020) / 2);
  return s;
}

async function apiGet(request, url) {
  const res = await request.get(url, {
    headers: { Accept: "application/json", "User-Agent": AGENT },
  });
  if (!res.ok()) {
    throw new Error(`ani.pm API ${res.status()} for ${url}`);
  }
  return res.json();
}

async function resolveSeries(request, args) {
  if (args.seriesId) {
    const series = await apiGet(
      request,
      `https://ani.pm/api/anime/series/${args.seriesId}?phase=core&routes=e4`,
    );
    return series;
  }
  if (args.url) {
    const m = String(args.url).match(/\/anime\/([^/?#]+)/);
    if (!m) throw new Error(`Not an ani.pm anime URL: ${args.url}`);
    const id = m[1].match(/-(\d+)(?:-|$)/)?.[1] || m[1].match(/(\d+)/)?.[1];
    if (!id) throw new Error(`Cannot parse series id from ${args.url}`);
    return apiGet(
      request,
      `https://ani.pm/api/anime/series/${id}?phase=core&routes=e4`,
    );
  }
  if (!args.query) throw new Error("Need --query, --series-id, or --url");

  const data = await apiGet(
    request,
    `https://ani.pm/api/anime/search?q=${encodeURIComponent(args.query)}`,
  );
  const items = data.items || [];
  if (!items.length) {
    throw new Error(`ani.pm: no search hits for ${JSON.stringify(args.query)}`);
  }
  const ranked = [...items].sort(
    (a, b) =>
      scoreHit(b, args.query, args.season) - scoreHit(a, args.query, args.season),
  );
  const best = ranked[0];
  process.stderr.write(
    `ani.pm: picked ${JSON.stringify(best.title)} id=${best.id} score=${scoreHit(best, args.query, args.season)}\n`,
  );
  return apiGet(
    request,
    `https://ani.pm/api/anime/series/${best.id}?phase=core&routes=e4`,
  );
}

function normalizeVtt(text) {
  let body = text.replace(/^\uFEFF/, "").replace(/\r\n/g, "\n").replace(/\r/g, "\n");
  // HLS embeds often put X-TIMESTAMP-MAP on the WEBVTT line or the next one.
  body = body.replace(/^WEBVTT[^\n]*/i, "WEBVTT");
  body = body.replace(/^X-TIMESTAMP-MAP[=:][^\n]*\n?/im, "");
  if (!body.startsWith("WEBVTT")) body = `WEBVTT\n\n${body}`;
  if (!body.endsWith("\n")) body += "\n";
  return body;
}

function cueCount(vtt) {
  return (vtt.match(/-->/g) || []).length;
}

function pickTrackName(name) {
  const n = String(name || "");
  if (/signs|songs/i.test(n)) return -1000;
  let s = 0;
  if (/english\s*cc\s*\(dub\)/i.test(n)) s += 200;
  if (/\(dub\)/i.test(n)) s += 80;
  if (/english/i.test(n) && /\bcc\b|sdh/i.test(n)) s += 60;
  if (/^english$/i.test(n)) s += 40;
  if (/english/i.test(n)) s += 20;
  return s;
}

async function downloadEpisodeVtt({ context, page, animeUrl, episode, lang, timeoutMs }) {
  const vtts = [];
  let master = null;

  const onResponse = async (res) => {
    try {
      const url = res.url();
      const ct = (res.headers()["content-type"] || "").toLowerCase();
      if (ct.includes("mpegurl") && url.includes("media.settlar")) {
        const body = await res.text();
        if (body.includes("TYPE=SUBTITLES")) master = body;
      }
      if (ct.includes("vtt") || url.includes(".vtt")) {
        const body = await res.text();
        if (body.startsWith("WEBVTT") && body.length > 200) {
          vtts.push({ url, body, cues: cueCount(body) });
        }
      }
    } catch {
      /* ignore aborted bodies */
    }
  };
  page.on("response", onResponse);

  try {
    const watchUrl = `${animeUrl.replace(/\/$/, "")}?ep=${episode.routeId}`;
    process.stderr.write(`open ${watchUrl}\n`);
    await page.goto(watchUrl, { waitUntil: "domcontentloaded", timeout: 60_000 });
    await page.evaluate(() => document.getElementById("dontfoid")?.remove());

    const langLabel = lang.toUpperCase();
    const langBtn = page.getByRole("button", { name: langLabel, exact: true });
    if (await langBtn.count()) {
      const pressed = await langBtn.getAttribute("aria-pressed");
      if (pressed !== "true") {
        await langBtn.click();
        await page.waitForTimeout(1500);
      }
    }

    const iframe = page.locator('iframe[src*="settlar"]');
    await iframe.waitFor({ state: "attached", timeout: 45_000 });
    const box = await iframe.boundingBox();
    if (box) {
      await page.mouse.click(box.x + box.width / 2, box.y + box.height / 2);
    }

    const deadline = Date.now() + timeoutMs;
    while (Date.now() < deadline) {
      if (vtts.some((v) => v.cues >= 40) || master) break;
      await page.waitForTimeout(400);
    }

    // Prefer intercepted default VTT (usually English CC (Dub)).
    let best = [...vtts].sort((a, b) => b.cues - a.cues)[0] || null;

    // If master playlist arrived, try in-frame fetch of preferred English dub CC.
    if (master) {
      const tracks = [];
      for (const line of master.split("\n")) {
        const m = line.match(
          /NAME="([^"]+)".*?LANGUAGE="([^"]+)".*?URI="([^"]+)"/,
        );
        if (m) tracks.push({ name: m[1], lang: m[2], uri: m[3] });
      }
      tracks.sort((a, b) => pickTrackName(b.name) - pickTrackName(a.name));
      const top = tracks[0];
      if (top && pickTrackName(top.name) > 0) {
        process.stderr.write(`track ${top.name}\n`);
        // Intercept alone is enough when default is already CC (Dub).
        // Keep best intercepted unless somehow empty.
      }
    }

    if (!best || best.cues < 40) {
      throw new Error(
        `timeout waiting for dialogue VTT (got ${vtts.length} tracks, master=${Boolean(master)})`,
      );
    }
    return {
      content: normalizeVtt(best.body),
      cues: best.cues,
      sourceUrl: best.url,
    };
  } finally {
    page.off("response", onResponse);
  }
}

async function main() {
  const args = parseArgs(process.argv.slice(2));
  if (args.help || (!args.query && !args.seriesId && !args.url) || !args.out) {
    console.log(
      "Usage: node fetch-anipm-subs.mjs (--query TITLE | --series-id ID | --url URL) --ep N --out FILE.vtt [--lang dub|sub] [--season N]",
    );
    process.exit(args.help ? 0 : 1);
  }

  const browser = await chromium.launch({
    headless: !args.headed,
    args: ["--disable-blink-features=AutomationControlled"],
  });
  const context = await browser.newContext({
    viewport: { width: 1400, height: 900 },
    userAgent: AGENT,
  });
  const page = await context.newPage();
  await page.addInitScript(() => {
    setInterval(() => document.getElementById("dontfoid")?.remove(), 400);
  });

  try {
    const series = await resolveSeries(context.request, args);
    const episodes = (series.episodes || []).filter((e) =>
      args.lang === "dub" ? e.dub : args.lang === "sub" ? e.sub : true,
    );
    const episode = episodes.find((e) => e.number === args.ep);
    if (!episode) {
      throw new Error(
        `episode ${args.ep} not found (lang=${args.lang}, have ${episodes.length})`,
      );
    }
    const animeUrl = `https://ani.pm/anime/${series.routeId || `${series.slug}-${series.id}`}`;
    process.stderr.write(
      `series: ${series.title} id=${series.id} lang=${args.lang} ep=${args.ep}\n`,
    );

    const got = await downloadEpisodeVtt({
      context,
      page,
      animeUrl,
      episode,
      lang: args.lang,
      timeoutMs: args.timeoutMs,
    });
    fs.mkdirSync(path.dirname(args.out), { recursive: true });
    fs.writeFileSync(args.out, got.content);
    console.log(
      JSON.stringify({
        ok: true,
        out: args.out,
        cues: got.cues,
        bytes: got.content.length,
        title: series.title,
        episode: args.ep,
        lang: args.lang,
      }),
    );
  } finally {
    await browser.close();
  }
}

main().catch((err) => {
  console.error(err instanceof Error ? err.message : err);
  process.exit(1);
});
