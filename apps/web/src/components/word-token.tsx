"use client";

import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import type { LookupResult, WordHighlight } from "@/lib/types";
import { cefrLevelColor } from "@/lib/cefr";
import { usePlaybackHold } from "@/components/playback-hold";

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
  /** Enable hover-to-pause + LMB/RMB context menu (subtitle interaction). */
  interactive?: boolean;
};

export function WordToken({
  text,
  lemma,
  info,
  actions,
  interactive = false,
}: Props) {
  const [open, setOpen] = useState(false);
  const [pos, setPos] = useState({ x: 0, y: 0 });
  const menuRef = useRef<HTMLDivElement>(null);
  const hold = usePlaybackHold();
  const holding = useRef(false);
  const highlight = info?.highlight ?? "neutral";
  const cefr = cefrLevelColor(info?.cefr);

  function beginHold() {
    if (!interactive || holding.current) return;
    holding.current = true;
    hold.start();
  }

  function releaseHold() {
    if (!holding.current) return;
    holding.current = false;
    hold.end();
  }

  function openMenu(clientX: number, clientY: number) {
    beginHold();
    setPos({ x: clientX, y: clientY });
    setOpen(true);
  }

  function closeMenu() {
    setOpen(false);
    releaseHold();
  }

  useEffect(() => {
    if (!open) return;
    const onDown = (e: MouseEvent) => {
      if (!menuRef.current?.contains(e.target as Node)) closeMenu();
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") closeMenu();
    };
    // Defer so the opening click does not immediately dismiss the menu.
    const timer = window.setTimeout(() => {
      window.addEventListener("mousedown", onDown);
    }, 0);
    window.addEventListener("keydown", onKey);
    return () => {
      window.clearTimeout(timer);
      window.removeEventListener("mousedown", onDown);
      window.removeEventListener("keydown", onKey);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- closeMenu closes over latest hold depth
  }, [open]);

  useEffect(() => {
    return () => {
      if (holding.current) {
        holding.current = false;
        hold.end();
      }
    };
  }, [hold]);

  return (
    <>
      <button
        type="button"
        className={`subtitle-word inline rounded-sm px-0.5 ${hlClass[highlight]}`}
        title={lemma + (info?.cefr ? ` · ${info.cefr}` : "")}
        onPointerEnter={() => {
          if (interactive) beginHold();
        }}
        onPointerLeave={() => {
          if (interactive && !open) releaseHold();
        }}
        onContextMenu={(e) => {
          if (!interactive) return;
          e.preventDefault();
          e.stopPropagation();
          openMenu(e.clientX, e.clientY);
        }}
        onClick={(e) => {
          if (!interactive) return;
          e.preventDefault();
          e.stopPropagation();
          openMenu(e.clientX, e.clientY);
        }}
      >
        {text}
      </button>
      {open
        ? createPortal(
            <div
              ref={menuRef}
              className="fixed z-[200] min-w-44 overflow-hidden rounded-xl border border-[var(--color-border)] bg-[var(--color-card)] py-1 shadow-lg"
              style={{ left: pos.x, top: pos.y }}
              role="menu"
              onClick={(e) => e.stopPropagation()}
              onContextMenu={(e) => e.preventDefault()}
            >
              <div className="border-b border-[var(--color-border)] px-3 py-1.5 text-xs text-[var(--color-muted-foreground)]">
                <span className="font-medium text-[var(--color-foreground)]">
                  {lemma}
                </span>
                {info?.cefr ? (
                  <span
                    className={`ml-2 rounded px-1.5 py-0.5 ${cefr?.badge || ""}`}
                  >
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
                  closeMenu();
                  actions.onCreateCard();
                }}
              >
                Create Anki card
              </button>
              <button
                type="button"
                className="block w-full px-3 py-2 text-left text-sm hover:bg-[var(--color-muted)]"
                onClick={() => {
                  closeMenu();
                  actions.onMarkKnown();
                }}
              >
                Mark known
              </button>
              <button
                type="button"
                className="block w-full px-3 py-2 text-left text-sm hover:bg-[var(--color-muted)]"
                onClick={() => {
                  closeMenu();
                  actions.onIgnore();
                }}
              >
                Ignore
              </button>
            </div>,
            document.body,
          )
        : null}
    </>
  );
}
