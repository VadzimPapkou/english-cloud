"use client";

import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
  type ReactNode,
} from "react";
import type { WordHighlight } from "@/lib/types";

const STORAGE_KEY = "ec-show-all-highlights";

type HighlightFocusValue = {
  showAllStatuses: boolean;
  setShowAllStatuses: (next: boolean) => void;
  /** Class for a highlight under current focus mode. */
  classFor: (highlight: WordHighlight) => string;
};

const HighlightFocusContext = createContext<HighlightFocusValue | null>(null);

const STRONG: WordHighlight[] = ["unknown", "learning"];

const highlightClass: Record<WordHighlight, string> = {
  "auto-familiar": "hl-auto-familiar",
  learning: "hl-learning",
  known: "hl-known",
  ignored: "hl-ignored",
  unknown: "hl-unknown",
  neutral: "hl-neutral",
};

export function HighlightFocusProvider({ children }: { children: ReactNode }) {
  const [showAllStatuses, setShowAll] = useState(false);

  useEffect(() => {
    try {
      if (localStorage.getItem(STORAGE_KEY) === "1") setShowAll(true);
    } catch {
      /* ignore */
    }
  }, []);

  const setShowAllStatuses = useCallback((next: boolean) => {
    setShowAll(next);
    try {
      localStorage.setItem(STORAGE_KEY, next ? "1" : "0");
    } catch {
      /* ignore */
    }
  }, []);

  const classFor = useCallback(
    (highlight: WordHighlight) => {
      if (showAllStatuses || STRONG.includes(highlight)) {
        return highlightClass[highlight];
      }
      // known / ignored / auto-familiar → near-plain in focus mode
      return "hl-plain";
    },
    [showAllStatuses],
  );

  const value = useMemo(
    () => ({ showAllStatuses, setShowAllStatuses, classFor }),
    [showAllStatuses, setShowAllStatuses, classFor],
  );

  return (
    <HighlightFocusContext.Provider value={value}>
      {children}
    </HighlightFocusContext.Provider>
  );
}

export function useHighlightFocus() {
  const ctx = useContext(HighlightFocusContext);
  if (!ctx) {
    return {
      showAllStatuses: false,
      setShowAllStatuses: () => {},
      classFor: (h: WordHighlight) =>
        STRONG.includes(h) ? highlightClass[h] : "hl-plain",
    };
  }
  return ctx;
}
