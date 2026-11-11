import { surfaceFromCaptionWord } from "./lemma.ts";
import { sendToBackground } from "./messages.ts";
import { getSettings } from "./settings.ts";
import {
    HL_CLASSES,
    LEMMA_ATTR,
    STRONG_HIGHLIGHTS,
    SURFACE_ATTR,
    WORD_CLASS,
    type LookupResult,
    type WordHighlight,
} from "./types.ts";

const ALL_HL = Object.values(HL_CLASSES);

function classFor(highlight: WordHighlight, showAll: boolean): string {
  if (showAll || STRONG_HIGHLIGHTS.includes(highlight)) {
    return HL_CLASSES[highlight];
  }
  return "hl-plain";
}

export class PaintService {
  private lookupCache = new Map<string, LookupResult>();
  private surfaceToLemma = new Map<string, string>();
  private pendingSurfaces = new Set<string>();
  private timer: ReturnType<typeof setTimeout> | null = null;
  private showAll = false;
  private enabled = true;

  constructor() {
    void this.refreshSettings();
    chrome.storage.onChanged.addListener((changes, area) => {
      if (area === "sync" && changes.englishCloud) {
        void this.refreshSettings().then(() => this.reapplyAll());
      }
    });
  }

  async refreshSettings() {
    const s = await getSettings();
    this.showAll = s.showAllHighlights;
    this.enabled = s.enabled;
  }

  schedulePaint(root: ParentNode = document) {
    if (!this.enabled) return;
    const spans = root.querySelectorAll<HTMLElement>(`.${WORD_CLASS}`);
    spans.forEach((span) => {
      const surface = surfaceFromCaptionWord(span.textContent || "");
      if (!surface) return;
      const key = surface.toLowerCase();
      span.setAttribute(SURFACE_ATTR, key);
      const lemma = this.surfaceToLemma.get(key);
      if (lemma) {
        span.setAttribute(LEMMA_ATTR, lemma);
        const cached = this.lookupCache.get(lemma);
        if (cached) {
          this.applySpan(span, cached);
          return;
        }
      }
      this.pendingSurfaces.add(key);
    });
    if (this.pendingSurfaces.size === 0) return;
    if (this.timer) clearTimeout(this.timer);
    this.timer = setTimeout(() => void this.flushLookup(), 80);
  }

  getCached(lemma: string): LookupResult | undefined {
    return this.lookupCache.get(lemma);
  }

  setCached(lemma: string, info: LookupResult) {
    this.lookupCache.set(lemma, info);
    this.reapplyLemma(lemma);
  }

  private async flushLookup() {
    this.timer = null;
    const surfaces = [...this.pendingSurfaces];
    this.pendingSurfaces.clear();
    if (surfaces.length === 0) return;

    try {
      const res = await sendToBackground<{
        ok: boolean;
        lookup?: Record<string, LookupResult>;
        surfaceMap?: Record<string, string>;
      }>({
        action: "ecLookup",
        value: { surfaces },
      });

      if (!res?.ok || !res.lookup) return;

      for (const [surface, lemma] of Object.entries(res.surfaceMap || {})) {
        this.surfaceToLemma.set(surface, lemma);
      }
      for (const [lemma, info] of Object.entries(res.lookup)) {
        this.lookupCache.set(lemma, info);
      }
      this.reapplyAll();
    } catch {
      // Not logged in / API down — captions still show unpainted.
    }
  }

  private applySpan(span: HTMLElement, info: LookupResult) {
    span.classList.remove(...ALL_HL, "hl-plain");
    span.classList.add("subtitle-word", classFor(info.highlight, this.showAll));
  }

  private reapplyLemma(lemma: string) {
    const info = this.lookupCache.get(lemma);
    if (!info) return;
    document
      .querySelectorAll<HTMLElement>(
        `.${WORD_CLASS}[${LEMMA_ATTR}="${CSS.escape(lemma)}"]`,
      )
      .forEach((span) => this.applySpan(span, info));
  }

  private reapplyAll() {
    document
      .querySelectorAll<HTMLElement>(`.${WORD_CLASS}[${SURFACE_ATTR}]`)
      .forEach((span) => {
        const surface = span.getAttribute(SURFACE_ATTR);
        if (!surface) return;
        const lemma = this.surfaceToLemma.get(surface);
        if (!lemma) return;
        span.setAttribute(LEMMA_ATTR, lemma);
        const info = this.lookupCache.get(lemma);
        if (info) this.applySpan(span, info);
      });
  }
}

export const paintService = new PaintService();
