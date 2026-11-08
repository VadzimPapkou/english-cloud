/**
 * Translation / Context field helpers.
 * Port of scripts/anki/update_note_fields.py (merge + compose pieces).
 */

const AI_TRANSLATION_BLOCK_RE =
  /(?:<br\s*\/?>\s*)?<div\b[^>]*\btranslation-ai\b[^>]*>[\s\S]*?<\/div>\s*/gi;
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

export function stripAiTranslations(text: string): string {
  return (text || "").replace(AI_TRANSLATION_BLOCK_RE, "").trim();
}

export function extractAiTranslationBlock(text: string): string {
  const m = (text || "").match(AI_TRANSLATION_BLOCK_RE);
  if (!m?.[0]) return "";
  const inner = m[0].match(
    /<div\b[^>]*\btranslation-ai\b[^>]*>[\s\S]*?<\/div>/i,
  );
  return (inner?.[0] || "").trim();
}

export function formatAiTranslations(glosses: string[]): string {
  const cleaned = glosses.map((g) => g.trim()).filter(Boolean);
  if (!cleaned.length) return "";
  const items = cleaned.map((g) => `<li>${esc(g)}</li>`).join("");
  return (
    '<div class="translation-ai sense-group">' +
    '<p class="pos-tag ai-heading">AI</p>' +
    `<ul class="translation-list">${items}</ul>` +
    "</div>"
  );
}

export function mergeTranslationWithAi(
  existingOrCambridge: string,
  glosses: string[],
): string {
  const base = stripAiTranslations(existingOrCambridge);
  const ai = formatAiTranslations(glosses);
  if (!ai) return base;
  return base ? `${base}<br>${ai}` : ai;
}

export function refreshCambridgeTranslation(
  existing: string,
  cambridge: string,
): string {
  const ai = extractAiTranslationBlock(existing);
  const base = (cambridge || "").trim();
  if (!ai) return base;
  return base ? `${base}<br>${ai}` : ai;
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
