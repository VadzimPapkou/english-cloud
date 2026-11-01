"use client";

import { useEffect, useRef, useState } from "react";
import type { LookupResult, WordHighlight } from "@/lib/types";
import { cefrLevelColor } from "@/lib/cefr";

export type WordActions = {
  onCreateCard: () => void;
  onIgnore: () => void;
  onMarkKnown: () => void;
};

const hlClass: Record<WordHighlight, string> = {
  "auto-familiar": "hl-auto-familiar",
  learning: "hl-learning",
  known: "hl-known",
  ignored: "hl-ignored",
  unknown: "hl-unknown",
  neutral: "hl-neutral",
};

type Props = {
  text: string;
  lemma: string;
  info?: LookupResult;
  actions: WordActions;
};

export function WordToken({ text, lemma, info, actions }: Props) {
  const [open, setOpen] = useState(false);
  const [pos, setPos] = useState({ x: 0, y: 0 });
  const menuRef = useRef<HTMLDivElement>(null);
  const highlight = info?.highlight ?? "neutral";
  const cefr = cefrLevelColor(info?.cefr);

  useEffect(() => {
    if (!open) return;
    const onDown = (e: MouseEvent) => {
      if (!menuRef.current?.contains(e.target as Node)) setOpen(false);
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") setOpen(false);
    };
    window.addEventListener("mousedown", onDown);
    window.addEventListener("keydown", onKey);
    return () => {
      window.removeEventListener("mousedown", onDown);
      window.removeEventListener("keydown", onKey);
    };
  }, [open]);

  return (
    <>
      <button
        type="button"
        className={`inline rounded-sm px-0.5 ${hlClass[highlight]}`}
        title={lemma + (info?.cefr ? ` · ${info.cefr}` : "")}
        onContextMenu={(e) => {
          e.preventDefault();
          setPos({ x: e.clientX, y: e.clientY });
          setOpen(true);
        }}
        onClick={(e) => {
          // long-press alternative on mobile: tap opens menu
          if (window.matchMedia("(pointer: coarse)").matches) {
            e.preventDefault();
            const rect = (e.target as HTMLElement).getBoundingClientRect();
            setPos({ x: rect.left, y: rect.bottom + 4 });
            setOpen(true);
          }
        }}
      >
        {text}
      </button>
      {open ? (
        <div
          ref={menuRef}
          className="fixed z-50 min-w-44 overflow-hidden rounded-xl border border-[var(--color-border)] bg-[var(--color-card)] py-1 shadow-lg"
          style={{ left: pos.x, top: pos.y }}
          role="menu"
        >
          <div className="border-b border-[var(--color-border)] px-3 py-1.5 text-xs text-[var(--color-muted-foreground)]">
            <span className="font-medium text-[var(--color-foreground)]">
              {lemma}
            </span>
            {info?.cefr ? (
              <span className={`ml-2 rounded px-1.5 py-0.5 ${cefr?.badge || ""}`}>
                {info.cefr}
              </span>
            ) : null}
            {info?.status ? (
              <span className="ml-2">{info.status}</span>
            ) : null}
          </div>
          <button
            type="button"
            className="block w-full px-3 py-2 text-left text-sm hover:bg-[var(--color-muted)]"
            onClick={() => {
              setOpen(false);
              actions.onCreateCard();
            }}
          >
            Create Anki card
          </button>
          <button
            type="button"
            className="block w-full px-3 py-2 text-left text-sm hover:bg-[var(--color-muted)]"
            onClick={() => {
              setOpen(false);
              actions.onMarkKnown();
            }}
          >
            Mark known
          </button>
          <button
            type="button"
            className="block w-full px-3 py-2 text-left text-sm hover:bg-[var(--color-muted)]"
            onClick={() => {
              setOpen(false);
              actions.onIgnore();
            }}
          >
            Ignore
          </button>
        </div>
      ) : null}
    </>
  );
}
