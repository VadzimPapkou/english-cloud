import { anilistMedia, pickAnilistTitle } from "@/lib/anime/anilist";

export function fallbackAnimeTitle(sourceId: string) {
  if (/^\d+$/.test(sourceId.trim())) return `AniList #${sourceId.trim()}`;
  return sourceId
    .replace(/-\d+$/, "")
    .replace(/-/g, " ")
    .replace(/\b\w/g, (c) => c.toUpperCase());
}

/** Resolve display title from AniList; falls back to a readable slug. */
export async function resolveAnimeTitle(sourceId: string): Promise<string> {
  try {
    const media = await anilistMedia(sourceId);
    if (media) return pickAnilistTitle(media);
  } catch {
    // Network / GraphQL errors — keep watching with a fallback label.
  }
  return fallbackAnimeTitle(sourceId);
}
