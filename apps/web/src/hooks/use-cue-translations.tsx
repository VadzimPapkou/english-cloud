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
import {
  clearCueTranslationCache,
  ensureCueTranslation,
  getCachedCueTranslation,
  prefetchCueTranslations,
} from "@/lib/cue-translation-cache";
import type { VttCue } from "@/lib/vtt";

type CueTranslationsValue = {
  /** RU line for a cue when cached; undefined while loading / missing. */
  getTranslation: (text: string) => string | undefined;
  /** Ensure one line is translated (context menu). */
  ensureTranslation: (text: string) => Promise<string | null>;
  /** Prefetch finished at least once for current cues. */
  ready: boolean;
  /** Overlay dual captions (T). */
  showOverlayRu: boolean;
  toggleOverlayRu: () => void;
  setShowOverlayRu: (v: boolean) => void;
};

const CueTranslationsContext = createContext<CueTranslationsValue | null>(
  null,
);

export function CueTranslationsProvider({
  cues,
  children,
}: {
  cues: VttCue[];
  children: ReactNode;
}) {
  const [version, setVersion] = useState(0);
  const [ready, setReady] = useState(false);
  const [showOverlayRu, setShowOverlayRu] = useState(false);

  useEffect(() => {
    const ac = new AbortController();
    setReady(false);

    if (cues.length === 0) {
      clearCueTranslationCache();
      setVersion((v) => v + 1);
      setReady(true);
      return () => ac.abort();
    }

    const texts = cues.map((c) => c.text);
    void prefetchCueTranslations(texts, ac.signal).then((res) => {
      if (ac.signal.aborted) return;
      setVersion((v) => v + 1);
      setReady(res.ok || getCachedCueTranslation(texts[0] || "") != null);
    });

    return () => ac.abort();
  }, [cues]);

  const getTranslation = useCallback(
    (text: string) => {
      void version;
      return getCachedCueTranslation(text);
    },
    [version],
  );

  const ensureTranslation = useCallback(async (text: string) => {
    const ru = await ensureCueTranslation(text);
    if (ru) setVersion((v) => v + 1);
    return ru;
  }, []);

  const toggleOverlayRu = useCallback(() => {
    setShowOverlayRu((v) => !v);
  }, []);

  const value = useMemo(
    () => ({
      getTranslation,
      ensureTranslation,
      ready,
      showOverlayRu,
      toggleOverlayRu,
      setShowOverlayRu,
    }),
    [
      getTranslation,
      ensureTranslation,
      ready,
      showOverlayRu,
      toggleOverlayRu,
    ],
  );

  return (
    <CueTranslationsContext.Provider value={value}>
      {children}
    </CueTranslationsContext.Provider>
  );
}

export function useCueTranslations(): CueTranslationsValue {
  const ctx = useContext(CueTranslationsContext);
  if (!ctx) {
    return {
      getTranslation: () => undefined,
      ensureTranslation: async () => null,
      ready: false,
      showOverlayRu: false,
      toggleOverlayRu: () => {},
      setShowOverlayRu: () => {},
    };
  }
  return ctx;
}
