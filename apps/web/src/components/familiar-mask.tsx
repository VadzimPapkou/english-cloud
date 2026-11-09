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

const STORAGE_KEY = "ec-mask-familiar";

type FamiliarMaskValue = {
  /** When true, overlay masks familiar word letters until the cue is hovered. */
  maskFamiliar: boolean;
  setMaskFamiliar: (next: boolean) => void;
  toggleMaskFamiliar: () => void;
};

const FamiliarMaskContext = createContext<FamiliarMaskValue | null>(null);

export function FamiliarMaskProvider({ children }: { children: ReactNode }) {
  const [maskFamiliar, setMask] = useState(false);

  useEffect(() => {
    try {
      if (localStorage.getItem(STORAGE_KEY) === "1") setMask(true);
    } catch {
      /* ignore */
    }
  }, []);

  const setMaskFamiliar = useCallback((next: boolean) => {
    setMask(next);
    try {
      localStorage.setItem(STORAGE_KEY, next ? "1" : "0");
    } catch {
      /* ignore */
    }
  }, []);

  const toggleMaskFamiliar = useCallback(() => {
    setMask((prev) => {
      const next = !prev;
      try {
        localStorage.setItem(STORAGE_KEY, next ? "1" : "0");
      } catch {
        /* ignore */
      }
      return next;
    });
  }, []);

  const value = useMemo(
    () => ({ maskFamiliar, setMaskFamiliar, toggleMaskFamiliar }),
    [maskFamiliar, setMaskFamiliar, toggleMaskFamiliar],
  );

  return (
    <FamiliarMaskContext.Provider value={value}>
      {children}
    </FamiliarMaskContext.Provider>
  );
}

export function useFamiliarMask() {
  const ctx = useContext(FamiliarMaskContext);
  if (!ctx) {
    return {
      maskFamiliar: false,
      setMaskFamiliar: () => {},
      toggleMaskFamiliar: () => {},
    };
  }
  return ctx;
}
