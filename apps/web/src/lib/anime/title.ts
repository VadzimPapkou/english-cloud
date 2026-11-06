export function fallbackAnimeTitle(sourceId: string) {
  if (/^\d+$/.test(sourceId.trim())) return `AniList #${sourceId.trim()}`;
  return sourceId
    .replace(/-\d+$/, "")
    .replace(/-/g, " ")
    .replace(/\b\w/g, (c) => c.toUpperCase());
}
