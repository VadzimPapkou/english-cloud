import fs from "fs";
import path from "path";
import { projectRoot } from "@/lib/env";

export function animeCacheDir(): string {
  const fromEnv = process.env.ANIME_CACHE_DIR;
  if (fromEnv) {
    return path.isAbsolute(fromEnv)
      ? fromEnv
      : path.resolve(projectRoot(), fromEnv);
  }
  return path.join(projectRoot(), "tmp", "anime-cache");
}

/** Hours before unused cache entries are deleted. Default 2. */
export function animeCacheTtlHours(): number {
  const raw = process.env.ANIME_CACHE_TTL_HOURS;
  const n = raw ? Number(raw) : 2;
  return Number.isFinite(n) && n > 0 ? n : 2;
}

export function animeCacheTtlMs(): number {
  return animeCacheTtlHours() * 60 * 60 * 1000;
}

export function ensureAnimeCacheDir(): string {
  const dir = animeCacheDir();
  fs.mkdirSync(dir, { recursive: true });
  return dir;
}

export function slugify(input: string): string {
  return input
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 80);
}

export function episodeVideoFilename(
  title: string,
  episode: string,
  mode: "sub" | "dub",
): string {
  return `${slugify(title)}-ep${episode}.${mode}.mp4`;
}
