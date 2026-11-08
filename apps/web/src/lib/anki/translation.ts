/**
 * Context field helpers for Anki notes.
 */

const SOUND_TAG_RE = /\[sound:[^\]]+\]/gi;
const CONTEXT_WRAP_RE =
  /<\/?span\b[^>]*\bcontext-(?:sound|text)\b[^>]*>/gi;

function esc(text: string): string {
  return text
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

export function stripContextMarkup(text: string): string {
  let t = (text || "").replace(CONTEXT_WRAP_RE, "");
  t = t.replace(SOUND_TAG_RE, "");
  t = t.replace(/<br\s*\/?>/gi, " ");
  t = t.replace(/<[^>]+>/g, "");
  return t.replace(/\s+/g, " ").trim();
}

export function composeContext(
  text: string,
  audioFilename: string | null | undefined = null,
): string {
  const line = stripContextMarkup(text || "");
  const parts: string[] = [];
  if (audioFilename) {
    parts.push(
      `<span class="context-sound">[sound:${audioFilename}]</span>`,
    );
  }
  if (line) {
    parts.push(`<span class="context-text">${esc(line)}</span>`);
  }
  return parts.join("");
}
