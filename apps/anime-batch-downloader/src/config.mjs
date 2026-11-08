import fs from "fs";
import path from "path";
import { fileURLToPath } from "url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
export const APP_ROOT = path.resolve(__dirname, "..");
export const DATA_DIR = path.join(APP_ROOT, "data");
export const DOWNLOAD_DIR = path.join(DATA_DIR, "downloads");
export const STATE_DIR = path.join(DATA_DIR, "state");

function loadDotEnv() {
  const envPath = path.join(APP_ROOT, ".env");
  if (!fs.existsSync(envPath)) return;
  for (const line of fs.readFileSync(envPath, "utf8").split("\n")) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith("#")) continue;
    const i = trimmed.indexOf("=");
    if (i < 0) continue;
    const key = trimmed.slice(0, i).trim();
    let val = trimmed.slice(i + 1).trim();
    if (
      (val.startsWith('"') && val.endsWith('"')) ||
      (val.startsWith("'") && val.endsWith("'"))
    ) {
      val = val.slice(1, -1);
    }
    if (!(key in process.env)) process.env[key] = val;
  }
}

loadDotEnv();

export const CONTENT_ST_API_KEY = (process.env.CONTENT_ST_API_KEY || "").trim();
export const CONTENT_ST_API_BASE = (
  process.env.CONTENT_ST_API_BASE || "https://content.st/api"
).replace(/\/$/, "");
export const HIANIME_BASE = (
  process.env.ANIME_SOURCE_BASE || "https://hianime.at"
).replace(/\/$/, "");

export const AGENT =
  "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/136.0.0.0 Safari/537.36";

export function requireContentStKey() {
  if (!CONTENT_ST_API_KEY) {
    throw new Error(
      "CONTENT_ST_API_KEY missing. Set it in apps/anime-batch-downloader/.env",
    );
  }
  return CONTENT_ST_API_KEY;
}

export function ensureDirs() {
  fs.mkdirSync(DOWNLOAD_DIR, { recursive: true });
  fs.mkdirSync(STATE_DIR, { recursive: true });
}
