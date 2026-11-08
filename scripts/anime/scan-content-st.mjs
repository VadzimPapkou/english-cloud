#!/usr/bin/env node
/**
 * Batch-scan EverythingMoe anime homes for content.st on a real watch page.
 *
 * For each catalog entry:
 *  1. open home
 *  2. pick a watch/episode URL (heuristic)
 *  3. open it, click play, wait
 *  4. collect video/iframe/network URLs; flag content.st
 *
 * Writes JSONL to output/content-st-results.jsonl (append).
 *
 * Usage:
 *   node scan-content-st.mjs
 *   node scan-content-st.mjs --only reanime,gotaku,anizone
 *   node scan-content-st.mjs --from 1 --to 20
 *   node scan-content-st.mjs --headed --wait 15
 */
import { chromium } from "playwright";
import fs from "fs";
import path from "path";
import { fileURLToPath } from "url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const CATALOG = path.join(__dirname, "output/moe-anime-catalog.json");
const OUT = path.join(__dirname, "output/content-st-results.jsonl");

const AGENT =
  "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36";

const CONTENT_ST_RE = /(?:^|[./])content\.st(?:[/:?]|$)/i;

function parseArgs(argv) {
  const args = {
    only: null,
    from: 1,
    to: 999,
    headed: false,
    waitSec: 10,
    timeoutMs: 45_000,
    skipLicensed: true,
  };
  const rest = [...argv];
  while (rest.length) {
    const a = rest.shift();
    if (a === "--only") args.only = new Set(rest.shift().split(",").map((s) => s.trim()));
    else if (a === "--from") args.from = Number(rest.shift());
    else if (a === "--to") args.to = Number(rest.shift());
    else if (a === "--headed") args.headed = true;
    else if (a === "--wait") args.waitSec = Number(rest.shift());
    else if (a === "--timeout") args.timeoutMs = Number(rest.shift());
    else if (a === "--include-licensed") args.skipLicensed = false;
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

function hostOf(url) {
  try {
    return new URL(url).hostname;
  } catch {
    return null;
  }
}

async function discoverWatchUrl(page, homeUrl) {
  const found = await page.evaluate((home) => {
    const homeHost = new URL(home).hostname.replace(/^www\./, "");
    const score = (href, text) => {
      let s = 0;
      const h = href.toLowerCase();
      const t = (text || "").toLowerCase();
      if (/watch2gether|watch-together|watch-party|watchparty/.test(h)) s -= 120;
      if (/\/watch|\/episode|\/ep[-/]|\/play\/|\/viewer|\/video\//.test(h)) s += 50;
      if (/[?&]ep=|episode[=-]?\d+|\/ep\d+/i.test(h)) s += 40;
      if (/watch now|episode|play now|start watching/.test(t)) s += 20;
      if (/^watch2gether$|^watch together$|^watch party$/i.test(t.trim())) s -= 120;
      if (/\/anime\/[^/]+\/\d+/.test(h)) s += 30;
      if (/\/anime\/[^/]+$/.test(h)) s += 10;
      if (/login|signup|discord|github|mal|anilist|twitter|reddit/.test(h)) s -= 100;
      return s;
    };
    const links = [...document.querySelectorAll("a[href]")].map((a) => ({
      href: a.href,
      text: (a.textContent || "").trim().slice(0, 80),
      s: 0,
    }));
    for (const l of links) {
      try {
        const u = new URL(l.href);
        if (!u.hostname.replace(/^www\./, "").endsWith(homeHost) && u.hostname.replace(/^www\./, "") !== homeHost) {
          // allow subdomain of same registrable-ish host
          if (!u.hostname.includes(homeHost.split(".").slice(-2).join("."))) {
            l.s = -50;
            continue;
          }
        }
        l.s = score(l.href, l.text);
      } catch {
        l.s = -100;
      }
    }
    links.sort((a, b) => b.s - a.s);
    const best = links.find((l) => l.s >= 10);
    return { best, top: links.filter((l) => l.s > 0).slice(0, 8) };
  }, homeUrl);

  return found;
}

async function collectMedia(page) {
  const network = new Set();
  const onReq = (req) => {
    const u = req.url();
    if (isContentSt(u) || /\.(m3u8|mp4)(\?|$)/i.test(u) || /\/e\/|embed|stream|cdn/i.test(u)) {
      network.add(u);
    }
  };
  page.on("request", onReq);

  const clickPlay = async () => {
    for (const sel of [
      'button[aria-label*="Play" i]',
      ".vjs-big-play-button",
      ".jw-icon-display",
      ".plyr__control--overlaid",
      '[class*="big-play" i]',
      "video",
    ]) {
      try {
        const loc = page.locator(sel).first();
        if ((await loc.count()) > 0) await loc.click({ timeout: 800, force: true }).catch(() => {});
      } catch {}
    }
  };

  await clickPlay();
  await page.waitForTimeout(1500);
  await clickPlay();

  const dom = await page.evaluate(() => {
    const urls = new Set();
    const push = (v) => {
      if (v && String(v).trim() && String(v) !== "about:blank") urls.add(String(v));
    };
    for (const v of document.querySelectorAll("video")) {
      push(v.currentSrc);
      push(v.src);
      push(v.getAttribute("data-src"));
      for (const s of v.querySelectorAll("source")) push(s.src);
    }
    for (const iframe of document.querySelectorAll("iframe")) {
      push(iframe.src);
      push(iframe.getAttribute("data-src"));
    }
    // raw HTML/URL mention — avoid matching JS like content.style
    const htmlHit =
      /(?:https?:)?\/\/(?:[\w-]+\.)*content\.st\b/i.test(document.documentElement.innerHTML) ||
      /["'`][^"'`]*content\.st[^"'`]*["'`]/i.test(document.documentElement.innerHTML);
    return { urls: [...urls], htmlHit, title: document.title, href: location.href };
  });

  // also scan frames
  for (const frame of page.frames()) {
    if (frame === page.mainFrame()) continue;
    try {
      const fu = await frame.evaluate(() => {
        const urls = [];
        for (const v of document.querySelectorAll("video")) {
          if (v.currentSrc) urls.push(v.currentSrc);
          if (v.src) urls.push(v.src);
        }
        for (const iframe of document.querySelectorAll("iframe")) {
          if (iframe.src) urls.push(iframe.src);
        }
        return { urls, href: location.href, htmlHit: /content\.st/i.test(document.documentElement.innerHTML) };
      });
      for (const u of fu.urls) dom.urls.push(u);
      if (fu.href) dom.urls.push(fu.href);
      if (fu.htmlHit) dom.htmlHit = true;
    } catch {}
  }

  page.off("request", onReq);
  return { dom, network: [...network] };
}

async function scanOne(context, site, args) {
  const result = {
    id: site.id,
    title: site.title,
    rank: site.rank,
    home: site.home,
    watchUrl: null,
    contentSt: false,
    contentStUrls: [],
    mediaHosts: [],
    notes: [],
    status: "unknown",
    checkedAt: new Date().toISOString(),
  };

  const page = await context.newPage();
  const netHits = new Set();
  page.on("request", (req) => {
    if (isContentSt(req.url())) netHits.add(req.url());
  });

  try {
    await page.goto(site.home, { waitUntil: "domcontentloaded", timeout: args.timeoutMs });
    await page.waitForTimeout(2000);

    // dismiss common overlays loosely
    await page.keyboard.press("Escape").catch(() => {});

    let watchUrl = null;
    const discovered = await discoverWatchUrl(page, site.home);
    if (discovered.best) {
      watchUrl = discovered.best.href;
      result.notes.push(`discovered score=${discovered.best.s} text=${JSON.stringify(discovered.best.text)}`);
    } else {
      result.notes.push("no watch link found on home");
      result.status = "no-watch-link";
      // still scan home HTML for content.st mention
      const htmlHit = await page.evaluate(() => /content\.st/i.test(document.documentElement.innerHTML));
      if (htmlHit || netHits.size) {
        result.contentSt = true;
        result.contentStUrls = [...netHits];
        result.status = "hit-on-home";
      }
      return result;
    }

    result.watchUrl = watchUrl;
    await page.goto(watchUrl, { waitUntil: "domcontentloaded", timeout: args.timeoutMs });
    await page.waitForTimeout(args.waitSec * 1000);

    // if landed on anime detail, try one more hop to episode
    const again = await discoverWatchUrl(page, site.home);
    if (again.best && again.best.s >= 40 && again.best.href !== watchUrl) {
      result.notes.push(`second-hop -> ${again.best.href}`);
      result.watchUrl = again.best.href;
      await page.goto(again.best.href, { waitUntil: "domcontentloaded", timeout: args.timeoutMs });
      await page.waitForTimeout(args.waitSec * 1000);
    }

    const { dom, network } = await collectMedia(page);
    const all = [...dom.urls, ...network, ...netHits];
    const hits = [...new Set(all.filter(isContentSt))];
    const hosts = [...new Set(all.map(hostOf).filter(Boolean))].slice(0, 40);

    result.contentStUrls = hits;
    result.contentSt = hits.length > 0;
    result.mediaHosts = hosts;
    result.status = result.contentSt
      ? "HIT"
      : all.some((u) => /\.(m3u8|mp4)(\?|$)/i.test(u) || /iframe|embed|player/i.test(u))
        ? "no-content-st"
        : "uncertain-no-media";
    if (dom.htmlHit && hits.length === 0) {
      result.notes.push(
        "html mentions content.st string but no media URL captured — NOT counted as hit (avoid false positive)"
      );
      result.status = result.status === "uncertain-no-media" ? "suspect-html-mention" : result.status;
    }
    if (!result.contentSt && result.status === "uncertain-no-media") {
      result.notes.push("no clear media — possible false negative, needs manual");
    }
  } catch (err) {
    result.status = "error";
    result.notes.push(String(err?.message || err));
  } finally {
    await page.close().catch(() => {});
  }

  return result;
}

async function main() {
  const args = parseArgs(process.argv.slice(2));
  if (args.help) {
    console.log("Usage: node scan-content-st.mjs [--only id,id] [--from N] [--to N] [--headed]");
    process.exit(0);
  }

  const catalog = JSON.parse(fs.readFileSync(CATALOG, "utf8"));
  const doneIds = new Set();
  if (fs.existsSync(OUT)) {
    for (const line of fs.readFileSync(OUT, "utf8").split("\n")) {
      if (!line.trim()) continue;
      try {
        const row = JSON.parse(line);
        const terminal = new Set(["HIT", "no-content-st", "skip-licensed"]);
        if (row.id && terminal.has(row.status)) doneIds.add(row.id);
      } catch {}
    }
  }

  let sites = catalog.filter((s) => s.rank >= args.from && s.rank <= args.to);
  if (args.only) sites = sites.filter((s) => args.only.has(s.id) || args.only.has(s.title));
  if (args.skipLicensed) sites = sites.filter((s) => !s.skip);
  sites = sites.filter((s) => !doneIds.has(s.id));

  console.log(`Scanning ${sites.length} sites (skip already-done=${doneIds.size})`);

  const browser = await chromium.launch({
    headless: !args.headed,
    args: ["--disable-blink-features=AutomationControlled"],
  });
  const context = await browser.newContext({
    userAgent: AGENT,
    viewport: { width: 1400, height: 900 },
    ignoreHTTPSErrors: true,
  });

  fs.mkdirSync(path.dirname(OUT), { recursive: true });

  for (const site of sites) {
    process.stdout.write(`[${site.rank}] ${site.title} ... `);
    const result = await scanOne(context, site, args);
    fs.appendFileSync(OUT, JSON.stringify(result) + "\n");
    console.log(`${result.status}${result.contentSt ? " *** HIT ***" : ""} hosts=${result.mediaHosts.slice(0, 5).join(",")}`);
  }

  await browser.close();
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
