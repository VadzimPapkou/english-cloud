import { paintService } from "./paint.ts";
import { WORD_CLASS } from "./types.ts";
import { bindWordClicks } from "./wordPanel.ts";

const CAPTION_CONTAINER = "ytp-caption-window-container";
const CAPTION_WINDOW = "caption-window";
const CAPTION_SEGMENT = "ytp-caption-segment";
const NO_VISIBLE_TEXT = "data-ec-empty";

type CaptionWord = { text: string; separator: string };

function splitIntoWords(text: string): CaptionWord[] {
  const chunks = text.trim() ? text.trim().split(/\s+/) : [];
  return chunks.map((chunk) => ({ text: chunk, separator: " " }));
}

function renderWord(word: CaptionWord): string {
  return word.text + word.separator;
}

function buildWordSpans(words: CaptionWord[]): DocumentFragment {
  const fragment = document.createDocumentFragment();
  for (const word of words) {
    const span = document.createElement("span");
    span.className = WORD_CLASS;
    span.textContent = renderWord(word);
    fragment.appendChild(span);
  }
  return fragment;
}

/**
 * Split YouTube caption lines into clickable word spans and paint them.
 * Incremental rebuild keeps selection/anchors stable on auto-generated captions
 * that re-render as the line grows.
 */
export class CaptionsController {
  private readonly parsedSegments = new WeakMap<HTMLElement, CaptionWord[]>();
  private observer: MutationObserver | null = null;
  private root: Element | null = null;
  private retryTimer: ReturnType<typeof setTimeout> | null = null;

  start() {
    this.attachWhenReady();
  }

  stop() {
    this.observer?.disconnect();
    this.observer = null;
    this.root = null;
    if (this.retryTimer) clearTimeout(this.retryTimer);
  }

  private attachWhenReady() {
    if (this.retryTimer) {
      clearTimeout(this.retryTimer);
      this.retryTimer = null;
    }
    const root = document.querySelector(`.${CAPTION_CONTAINER}`);
    if (!root) {
      this.observer?.disconnect();
      this.observer = null;
      this.root = null;
      this.retryTimer = setTimeout(() => this.attachWhenReady(), 500);
      return;
    }
    if (this.root === root && this.observer) return;

    this.observer?.disconnect();
    this.root = root;
    this.observer = new MutationObserver((mutations) => {
      this.onMutations(mutations);
    });
    this.observer.observe(root, {
      childList: true,
      subtree: true,
      characterData: true,
    });
    this.scanAll();
  }

  private onMutations(mutations: MutationRecord[]) {
    const removedLines: HTMLElement[] = [];
    for (const m of mutations) {
      m.removedNodes.forEach((node) => {
        if (!(node instanceof HTMLElement)) return;
        if (node.classList.contains(CAPTION_SEGMENT)) {
          removedLines.push(node);
        } else {
          node
            .querySelectorAll<HTMLElement>(`.${CAPTION_SEGMENT}`)
            .forEach((el) => removedLines.push(el));
        }
      });
    }

    let touched = false;
    const seen = new Set<HTMLElement>();
    for (const m of mutations) {
      const targets: HTMLElement[] = [];
      if (m.target instanceof HTMLElement) targets.push(m.target);
      m.addedNodes.forEach((node) => {
        if (node instanceof HTMLElement) targets.push(node);
      });
      for (const target of targets) {
        const segments = target.classList?.contains(CAPTION_SEGMENT)
          ? [target]
          : [...target.querySelectorAll<HTMLElement>(`.${CAPTION_SEGMENT}`)];
        for (const segment of segments) {
          if (seen.has(segment)) continue;
          seen.add(segment);
          if (this.splitCaptionIntoSpans(segment, removedLines)) touched = true;
        }
      }
    }

    this.updateEmptyWindows();
    if (touched || seen.size > 0) {
      paintService.schedulePaint(this.root || document);
      bindWordClicks(this.root || document);
    }
  }

  private scanAll() {
    const root = this.root || document;
    root
      .querySelectorAll<HTMLElement>(`.${CAPTION_SEGMENT}`)
      .forEach((segment) => this.splitCaptionIntoSpans(segment));
    this.updateEmptyWindows();
    paintService.schedulePaint(root);
    bindWordClicks(root);
  }

  private updateEmptyWindows() {
    const root = this.root || document;
    root.querySelectorAll<HTMLElement>(`.${CAPTION_WINDOW}`).forEach((win) => {
      const hasText = Boolean(win.textContent?.trim());
      if (hasText) win.removeAttribute(NO_VISIBLE_TEXT);
      else win.setAttribute(NO_VISIBLE_TEXT, "");
    });
  }

  private splitCaptionIntoSpans(
    captionSegment: HTMLElement,
    removedLines: HTMLElement[] = [],
  ): boolean {
    const text = captionSegment.textContent?.trim() ?? "";
    const words = splitIntoWords(text);
    const ownWords = this.getParsedWords(captionSegment);

    if (ownWords && this.isSameWords(ownWords, words)) return false;

    const parsedWords =
      ownWords ?? this.takeOverRemovedLine(captionSegment, removedLines, words);
    const keptCount = parsedWords ? this.countKeptWords(parsedWords, words) : 0;

    if (keptCount > 0) {
      this.removeNonWordNodes(captionSegment);
      captionSegment
        .querySelectorAll(`.${WORD_CLASS}`)
        .forEach((wordNode, index) => {
          if (index >= keptCount) wordNode.remove();
        });
      this.renderKeptWords(captionSegment, words.slice(0, keptCount));
      captionSegment.appendChild(buildWordSpans(words.slice(keptCount)));
      this.parsedSegments.set(captionSegment, words);
      return true;
    }

    captionSegment.textContent = "";
    captionSegment.appendChild(buildWordSpans(words));
    this.parsedSegments.set(captionSegment, words);
    return true;
  }

  private getParsedWords(captionSegment: HTMLElement): CaptionWord[] | null {
    const parsedWords = this.parsedSegments.get(captionSegment);
    if (!parsedWords) return null;

    const wordNodes = captionSegment.querySelectorAll(`.${WORD_CLASS}`);
    if (wordNodes.length !== parsedWords.length) return null;

    const intact = parsedWords.every(
      (word, index) =>
        wordNodes[index]?.textContent?.trim() === renderWord(word).trim(),
    );
    return intact ? parsedWords : null;
  }

  private takeOverRemovedLine(
    captionSegment: HTMLElement,
    removedLines: HTMLElement[],
    words: CaptionWord[],
  ): CaptionWord[] | null {
    let takenLine: HTMLElement | null = null;
    let takenWords: CaptionWord[] = [];
    let takenCount = 0;

    for (const removedLine of removedLines) {
      const parsed = this.parsedSegments.get(removedLine);
      if (!parsed) continue;
      const count = this.countKeptWords(parsed, words);
      if (count <= takenCount) continue;
      takenCount = count;
      takenLine = removedLine;
      takenWords = parsed;
    }

    if (!takenLine || takenCount === 0) return null;

    const spans = takenLine.querySelectorAll(`.${WORD_CLASS}`);
    spans.forEach((span) => captionSegment.appendChild(span));
    this.parsedSegments.delete(takenLine);
    return takenWords;
  }

  private countKeptWords(prev: CaptionWord[], next: CaptionWord[]): number {
    let i = 0;
    while (
      i < prev.length &&
      i < next.length &&
      prev[i]!.text === next[i]!.text
    ) {
      i += 1;
    }
    return i;
  }

  private isSameWords(a: CaptionWord[], b: CaptionWord[]): boolean {
    if (a.length !== b.length) return false;
    return a.every(
      (word, i) =>
        word.text === b[i]!.text && word.separator === b[i]!.separator,
    );
  }

  private removeNonWordNodes(captionSegment: HTMLElement) {
    [...captionSegment.childNodes].forEach((node) => {
      if (
        !(node instanceof HTMLElement) ||
        !node.classList.contains(WORD_CLASS)
      ) {
        node.remove();
      }
    });
  }

  private renderKeptWords(captionSegment: HTMLElement, words: CaptionWord[]) {
    const spans = captionSegment.querySelectorAll<HTMLElement>(
      `.${WORD_CLASS}`,
    );
    words.forEach((word, index) => {
      const span = spans[index];
      if (!span) return;
      const rendered = renderWord(word);
      if (span.textContent !== rendered) span.textContent = rendered;
    });
  }
}
