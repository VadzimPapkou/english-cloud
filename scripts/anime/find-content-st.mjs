#!/usr/bin/env node
/**
 * Open a watch page and report whether any video / media URL is on content.st.
 *
 * Avoids false negatives by also scanning:
 * - <video src>, <source src>, currentSrc
 * - iframe src (and recursively their documents when same-origin)
 * - network responses / requests whose URL host contains content.st
 * - common player attributes (data-src, data-url, poster-adjacent media)
 *
 * Usage (from scripts/anime):
 *   node find-content-st.mjs --url "https://example.com/watch/..."
 *   node find-content-st.mjs --url "..." --out output/hits.jsonl
 *   node find-content-st.mjs --url "..." --headed --wait 20
 */
import { chromium } from "playwright";
import fs from "fs";
import path from "path";

const AGENT =
  "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36";

// Match host content.st / *.content.st — not JS like content.style
const CONTENT_ST_RE = /(?:^|[./])content\.st(?=[/:?]|$)/i;

function parseArgs(argv) {
  const args = {
    url: null,
    out: path.resolve("output/content-st-hits.jsonl"),
    headed: false,
    waitSec: 12,
    timeoutMs: 90_000,
    siteId: null,
    clickPlay: true,
  };
  const rest = [...argv];
  while (rest.length) {
    const a = rest.shift();
    if (a === "--url") args.url = rest.shift();
    else if (a === "--out") args.out = path.resolve(rest.shift());
    else if (a === "--headed") args.headed = true;
    else if (a === "--wait") args.waitSec = Number(rest.shift());
    else if (a === "--timeout") args.timeoutMs = Number(rest.shift());
    else if (a === "--site-id") args.siteId = rest.shift();
    else if (a === "--no-click-play") args.clickPlay = false;
    else if (a === "--help" || a === "-h") args.help = true;
    else throw new Error(`Unknown arg: ${a}`);
  }
  return args;
}

function isContentSt(url) {
  if (!url || typeof url !== "string") return false;
  try {
    const u = new URL(url, "https://example.invalid");
    return CONTENT_ST_RE.test(u.hostname) || CONTENT_ST_RE.test(url);
  } catch {
    return CONTENT_ST_RE.test(url);
  }
}

function collectFromFrame(frame) {
  return frame.evaluate(() => {
    const urls = new Set();
    const push = (v) => {
      if (!v) return;
      const s = String(v).trim();
      if (s && s !== "about:blank") urls.add(s);
    };

    for (const v of document.querySelectorAll("video")) {
      push(v.currentSrc);
      push(v.src);
      push(v.getAttribute("src"));
      push(v.getAttribute("data-src"));
      push(v.getAttribute("data-url"));
      for (const s of v.querySelectorAll("source")) {
        push(s.src);
        push(s.getAttribute("src"));
        push(s.getAttribute("data-src"));
      }
    }

    for (const s of document.querySelectorAll("source[src], source[data-src]")) {
      push(s.src);
      push(s.getAttribute("src"));
      push(s.getAttribute("data-src"));
    }

    for (const el of document.querySelectorAll(
      "[data-src],[data-url],[data-file],[data-video],[data-stream],[data-hls],[data-mp4]"
    )) {
      for (const attr of [
        "data-src",
        "data-url",
        "data-file",
        "data-video",
        "data-stream",
        "data-hls",
        "data-mp4",
      ]) {
        push(el.getAttribute(attr));
      }
    }

    for (const iframe of document.querySelectorAll("iframe")) {
      push(iframe.src);
      push(iframe.getAttribute("src"));
      push(iframe.getAttribute("data-src"));
    }

    // JWPlayer / Video.js / Plyr / Artplayer / Clappr leftovers in globals
    const candidates = [];
    try {
      if (window.jwplayer) candidates.push("jwplayer");
    } catch {}
    try {
      if (window.videojs) candidates.push("videojs");
    } catch {}
    try {
      if (window.Hls) candidates.push("hls.js");
    } catch {}

    return {
      urls: [...urls],
      players: candidates,
      href: location.href,
      title: document.title,
    };
  });
}

async function tryClickPlay(page) {
  const selectors = [
    'button[aria-label*="Play" i]',
    'button[title*="Play" i]',
    ".vjs-big-play-button",
    ".jw-icon-display",
    ".plyr__control--overlaid",
    ".ytp-large-play-button",
    '[class*="play-button" i]',
    '[class*="big-play" i]',
    "video",
  ];
  for (const sel of selectors) {
    try {
      const loc = page.locator(sel).first();
      if (await loc.count()) {
        await loc.click({ timeout: 1500, force: true }).catch(() => {});
      }
    } catch {
      // ignore
    }
  }
}

async function main() {
  const args = parseArgs(process.argv.slice(2));
  if (args.help || !args.url) {
    console.log(`Usage: node find-content-st.mjs --url <watch-page-url> [--out file] [--headed] [--wait N]`);
    process.exit(args.help ? 0 : 1);
  }

  const networkHits = new Set();
  const browser = await chromium.launch({
    headless: !args.headed,
    args: ["--disable-blink-features=AutomationControlled"],
  });
  const context = await browser.newContext({
    userAgent: AGENT,
    viewport: { width: 1400, height: 900 },
    ignoreHTTPSErrors: true,
  });
  const page = await context.newPage();

  page.on("request", (req) => {
    const u = req.url();
    if (isContentSt(u)) networkHits.add(u);
  });
  page.on("response", (res) => {
    const u = res.url();
    if (isContentSt(u)) networkHits.add(u);
  });

  const result = {
    ok: false,
    siteId: args.siteId,
    pageUrl: args.url,
    finalUrl: null,
    title: null,
    contentSt: false,
    contentStUrls: [],
    videoUrls: [],
    iframeUrls: [],
    networkContentSt: [],
    notes: [],
    checkedAt: new Date().toISOString(),
  };

  try {
    await page.goto(args.url, {
      waitUntil: "domcontentloaded",
      timeout: args.timeoutMs,
    });
    await page.waitForTimeout(1500);
    if (args.clickPlay) await tryClickPlay(page);
    await page.waitForTimeout(Math.max(0, args.waitSec) * 1000);
    if (args.clickPlay) await tryClickPlay(page);
    await page.waitForTimeout(2000);

    result.finalUrl = page.url();
    result.title = await page.title();

    const allVideoUrls = new Set();
    const allIframeUrls = new Set();

    for (const frame of page.frames()) {
      try {
        const info = await collectFromFrame(frame);
        for (const u of info.urls) {
          if (/\.m3u8(\?|$)/i.test(u) || /\.mp4(\?|$)/i.test(u) || /video|stream|cdn|player/i.test(u)) {
            allVideoUrls.add(u);
          }
          if (/iframe|embed|player/i.test(u) || frame !== page.mainFrame()) {
            // keep all urls from nested frames as potential media
            allVideoUrls.add(u);
          }
          if (/iframe|embed/i.test(u)) allIframeUrls.add(u);
          // Always keep every discovered URL for content.st matching
          if (isContentSt(u)) allVideoUrls.add(u);
        }
        // Also push raw urls always into a working set
        for (const u of info.urls) allVideoUrls.add(u);
      } catch (err) {
        result.notes.push(`frame-scan-failed: ${err.message}`);
      }
    }

    // iframe src list from main doc
    try {
      const iframes = await page.$$eval("iframe", (nodes) =>
        nodes.map((n) => n.src || n.getAttribute("src") || n.getAttribute("data-src")).filter(Boolean)
      );
      for (const u of iframes) allIframeUrls.add(u);
    } catch {}

    const contentStUrls = [...allVideoUrls, ...allIframeUrls, ...networkHits].filter(isContentSt);
    const uniq = [...new Set(contentStUrls)];

    result.videoUrls = [...allVideoUrls].slice(0, 80);
    result.iframeUrls = [...allIframeUrls].slice(0, 40);
    result.networkContentSt = [...networkHits];
    result.contentStUrls = uniq;
    result.contentSt = uniq.length > 0;
    result.ok = true;

    if (!result.contentSt && allVideoUrls.size === 0 && networkHits.size === 0) {
      result.notes.push(
        "no video/src and no content.st network traffic — may need a better watch URL, consent click, or longer --wait"
      );
    }
  } catch (err) {
    result.notes.push(String(err?.message || err));
  } finally {
    await browser.close();
  }

  fs.mkdirSync(path.dirname(args.out), { recursive: true });
  // Only persist hits (content.st media URLs) to the output file.
  if (result.contentSt) {
    fs.appendFileSync(args.out, JSON.stringify(result) + "\n");
  }

  console.log(JSON.stringify(result, null, 2));
  process.exit(result.contentSt ? 0 : 2);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
