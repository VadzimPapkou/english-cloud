import { createHmac, timingSafeEqual } from "crypto";
import { sessionSecret } from "@/lib/env";

const AGENT =
  "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36";

type CacheEntry = {
  body: Buffer;
  contentType: string;
  expiresAt: number;
};

declare global {
  // eslint-disable-next-line no-var
  var __animeProxyCache: Map<string, CacheEntry> | undefined;
  // eslint-disable-next-line no-var
  var __animeProxyBytes: number | undefined;
}

const MAX_CACHE_BYTES = 64 * 1024 * 1024;
const PLAYLIST_TTL_MS = 5 * 60 * 1000;
const SEGMENT_TTL_MS = 30 * 60 * 1000;
const TOKEN_TTL_MS = 6 * 60 * 60 * 1000;

function cacheStore(): Map<string, CacheEntry> {
  if (!global.__animeProxyCache) global.__animeProxyCache = new Map();
  return global.__animeProxyCache;
}

function cacheBytes(): number {
  return global.__animeProxyBytes ?? 0;
}

function setCacheBytes(n: number) {
  global.__animeProxyBytes = n;
}

function evictIfNeeded(incoming: number) {
  const store = cacheStore();
  let total = cacheBytes();
  if (total + incoming <= MAX_CACHE_BYTES) return;
  const entries = [...store.entries()].sort(
    (a, b) => a[1].expiresAt - b[1].expiresAt,
  );
  for (const [key, entry] of entries) {
    store.delete(key);
    total -= entry.body.length;
    if (total + incoming <= MAX_CACHE_BYTES * 0.8) break;
  }
  setCacheBytes(Math.max(0, total));
}

function putCache(
  key: string,
  body: Buffer,
  contentType: string,
  ttlMs: number,
) {
  const store = cacheStore();
  const prev = store.get(key);
  let total = cacheBytes();
  if (prev) total -= prev.body.length;
  evictIfNeeded(body.length);
  store.set(key, {
    body,
    contentType,
    expiresAt: Date.now() + ttlMs,
  });
  setCacheBytes(total + body.length);
}

function getCache(key: string): CacheEntry | null {
  const store = cacheStore();
  const hit = store.get(key);
  if (!hit) return null;
  if (hit.expiresAt < Date.now()) {
    store.delete(key);
    setCacheBytes(Math.max(0, cacheBytes() - hit.body.length));
    return null;
  }
  return hit;
}

type ProxyTokenPayload = {
  u: string;
  r: string;
  exp: number;
};

function b64url(buf: Buffer | string): string {
  const b = typeof buf === "string" ? Buffer.from(buf, "utf8") : buf;
  return b
    .toString("base64")
    .replace(/\+/g, "-")
    .replace(/\//g, "_")
    .replace(/=+$/, "");
}

function fromB64url(s: string): Buffer {
  const pad = s.length % 4 === 0 ? "" : "=".repeat(4 - (s.length % 4));
  return Buffer.from(s.replace(/-/g, "+").replace(/_/g, "/") + pad, "base64");
}

function sign(payloadB64: string): string {
  return createHmac("sha256", sessionSecret())
    .update(payloadB64)
    .digest("base64url");
}

/** Signed proxy token so the open proxy cannot fetch arbitrary URLs. */
export function makeProxyToken(url: string, referer: string): string {
  const payload: ProxyTokenPayload = {
    u: url,
    r: referer,
    exp: Date.now() + TOKEN_TTL_MS,
  };
  const payloadB64 = b64url(JSON.stringify(payload));
  return `${payloadB64}.${sign(payloadB64)}`;
}

export function parseProxyToken(token: string): ProxyTokenPayload {
  const [payloadB64, sig] = token.split(".");
  if (!payloadB64 || !sig) throw new Error("bad proxy token");
  const expect = sign(payloadB64);
  const a = Buffer.from(sig);
  const b = Buffer.from(expect);
  if (a.length !== b.length || !timingSafeEqual(a, b)) {
    throw new Error("bad proxy signature");
  }
  const payload = JSON.parse(
    fromB64url(payloadB64).toString("utf8"),
  ) as ProxyTokenPayload;
  if (!payload.u || !payload.r || !payload.exp) {
    throw new Error("bad proxy payload");
  }
  if (payload.exp < Date.now()) throw new Error("proxy token expired");
  return payload;
}

export function proxyUrlFor(targetUrl: string, referer: string): string {
  const t = makeProxyToken(targetUrl, referer);
  return `/api/anime/proxy?t=${encodeURIComponent(t)}`;
}

function isPlaylist(url: string, contentType: string, body: Buffer): boolean {
  if (/\.m3u8(\?|$)/i.test(url)) return true;
  if (/mpegurl|m3u8/i.test(contentType)) return true;
  const head = body.subarray(0, 64).toString("utf8");
  return head.includes("#EXTM3U");
}

/** Rewrite absolute/relative playlist URIs to our signed proxy. */
export function rewritePlaylist(
  playlistText: string,
  playlistUrl: string,
  referer: string,
): string {
  const base = new URL(playlistUrl);
  return playlistText
    .split(/\r?\n/)
    .map((line) => {
      const trimmed = line.trim();
      if (!trimmed || trimmed.startsWith("#")) {
        // URI="..." attributes inside tags (EXT-X-KEY, EXT-X-MAP, …)
        return line.replace(/URI="([^"]+)"/gi, (_m, uri: string) => {
          try {
            const abs = new URL(uri, base).toString();
            return `URI="${proxyUrlFor(abs, referer)}"`;
          } catch {
            return _m;
          }
        });
      }
      try {
        const abs = new URL(trimmed, base).toString();
        return proxyUrlFor(abs, referer);
      } catch {
        return line;
      }
    })
    .join("\n");
}

async function upstreamGet(
  url: string,
  referer: string,
): Promise<{ body: Buffer; contentType: string }> {
  // Prefer got-scraping (better TLS fingerprint) when available; fall back to fetch.
  try {
    const { gotScraping } = await import("got-scraping");
    const res = await gotScraping({
      url,
      responseType: "buffer",
      throwHttpErrors: false,
      timeout: { request: 25_000 },
      headers: {
        Referer: referer,
        "User-Agent": AGENT,
        Accept: "*/*",
        Origin: new URL(referer).origin,
      },
      headerGeneratorOptions: {
        browsers: [{ name: "chrome" }],
        operatingSystems: ["windows"],
      },
      https: { rejectUnauthorized: true },
    });
    if (res.statusCode >= 400) {
      throw new Error(`got-scraping HTTP ${res.statusCode}`);
    }
    const contentType =
      String(res.headers["content-type"] || "application/octet-stream");
    return { body: Buffer.from(res.body as Buffer), contentType };
  } catch {
    const res = await fetch(url, {
      headers: {
        Referer: referer,
        "User-Agent": AGENT,
        Accept: "*/*",
        Origin: new URL(referer).origin,
      },
      signal: AbortSignal.timeout(25_000),
    });
    if (!res.ok) {
      throw new Error(`Upstream ${res.status} for ${url.slice(0, 120)}`);
    }
    const contentType =
      res.headers.get("content-type") || "application/octet-stream";
    const ab = await res.arrayBuffer();
    return { body: Buffer.from(ab), contentType };
  }
}

export async function fetchProxied(input: {
  url: string;
  referer: string;
}): Promise<{ body: Buffer; contentType: string; rewritten: boolean }> {
  const cacheKey = `${input.referer}|${input.url}`;
  const cached = getCache(cacheKey);
  if (cached) {
    const rewritten = isPlaylist(input.url, cached.contentType, cached.body);
    return {
      body: cached.body,
      contentType: cached.contentType,
      rewritten,
    };
  }

  const upstream = await upstreamGet(input.url, input.referer);
  const playlist = isPlaylist(input.url, upstream.contentType, upstream.body);

  if (playlist) {
    const text = rewritePlaylist(
      upstream.body.toString("utf8"),
      input.url,
      input.referer,
    );
    const body = Buffer.from(text, "utf8");
    const contentType = "application/vnd.apple.mpegurl";
    putCache(cacheKey, body, contentType, PLAYLIST_TTL_MS);
    return { body, contentType, rewritten: true };
  }

  putCache(cacheKey, upstream.body, upstream.contentType, SEGMENT_TTL_MS);
  return {
    body: upstream.body,
    contentType: upstream.contentType,
    rewritten: false,
  };
}
