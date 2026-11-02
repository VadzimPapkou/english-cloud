export function fallbackAnimeTitle(sourceId: string) {
  return sourceId
    .replace(/-\d+$/, "")
    .replace(/-/g, " ")
    .replace(/\b\w/g, (c) => c.toUpperCase());
}
