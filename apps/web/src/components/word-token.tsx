"use client";

import {
  memo,
  useEffect,
  useRef,
  useState,
  type MouseEvent,
  type PointerEvent,
} from "react";
import { ChevronLeftIcon, Volume2Icon } from "lucide-react";
import {
  ContextMenu,
  ContextMenuCheckboxItem,
  ContextMenuContent,
  ContextMenuGroup,
  ContextMenuItem,
  ContextMenuLabel,
  ContextMenuSeparator,
  ContextMenuTrigger,
} from "@/components/ui/context-menu";
import { usePlaybackHold } from "@/components/playback-hold";
import { useHighlightFocus } from "@/components/highlight-focus";
import { cefrLevelColor } from "@/lib/cefr";
import { statusBadgeClass, statusDisplayLabel } from "@/lib/word-status";
import { cn } from "@/lib/utils";
import type { CambridgeLookup, LookupResult } from "@/lib/types";

export type WordActions = {
  onCreateCard: () => void;
  onDeleteCard: () => void;
  onIgnore: () => void;
  onMarkLearning: () => void;
  onMarkKnown: () => void;
  onClearStatus: () => void;
};

type Props = {
  text: string;
  lemma: string;
  info?: LookupResult;
  actions: WordActions;
  /** Pause video while hovering / menu open (overlay only). */
  pauseOnHover?: boolean;
  /** Extra classes for dark overlay words. */
  className?: string;
};

type MenuView = "menu" | "cambridge";

type CambridgeCacheEntry =
  | { ok: true; data: CambridgeLookup }
  | { ok: false; error: string };

const cambridgeCache = new Map<
  string,
  Extract<CambridgeCacheEntry, { ok: true }>
>();
const cambridgeInflight = new Map<string, Promise<CambridgeCacheEntry>>();

function cambridgeKey(lemma: string) {
  return lemma.trim().toLowerCase();
}

function loadCambridge(lemma: string): Promise<CambridgeCacheEntry> {
  const key = cambridgeKey(lemma);
  const hit = cambridgeCache.get(key);
  if (hit) return Promise.resolve(hit);

  const pending = cambridgeInflight.get(key);
  if (pending) return pending;

  const req = fetch("/api/cambridge/lookup", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ lemma }),
  })
    .then(async (res) => {
      const data = await res.json();
      if (!data?.ok) {
        return {
          ok: false as const,
          error: String(data?.error || "Cambridge lookup failed"),
        };
      }
      const entry = { ok: true as const, data: data as CambridgeLookup };
      cambridgeCache.set(key, entry);
      return entry;
    })
    .catch((e) => ({
      ok: false as const,
      error: e instanceof Error ? e.message : String(e),
    }))
    .finally(() => {
      cambridgeInflight.delete(key);
    });

  cambridgeInflight.set(key, req);
  return req;
}

function pointerAnchor(x: number, y: number) {
  return {
    getBoundingClientRect: () =>
      DOMRect.fromRect({ width: 0, height: 0, x, y }),
  };
}

/** Portals to body are hidden while a media-skin (or other) element is fullscreen. */
function portalContainerFor(el: Element | null): HTMLElement | undefined {
  if (typeof document === "undefined") return undefined;
  const fs = document.fullscreenElement;
  if (fs instanceof HTMLElement && el && fs.contains(el)) return fs;
  return undefined;
}

function posLabel(pos: string) {
  const aliases: Record<string, string> = {
    v: "verb",
    n: "noun",
    adj: "adjective",
    adv: "adverb",
    prep: "preposition",
    conj: "conjunction",
    pron: "pronoun",
    excl: "exclamation",
    exclam: "exclamation",
  };
  const key = pos.trim().toLowerCase().replace(/\.$/, "");
  if (!key) return "";
  return aliases[key] || key;
}

function CambridgePanel({
  lemma,
  entry,
  loading,
  error,
  onBack,
}: {
  lemma: string;
  entry: CambridgeLookup | null;
  loading: boolean;
  error: string | null;
  onBack: () => void;
}) {
  const [showRu, setShowRu] = useState(false);
  const audioRef = useRef<HTMLAudioElement | null>(null);

  useEffect(() => {
    setShowRu(false);
  }, [entry?.lemma]);

  useEffect(() => {
    return () => {
      audioRef.current?.pause();
      audioRef.current = null;
    };
  }, []);

  const playUs = () => {
    if (!entry?.audio_us_base64 && !entry?.audio_us_url) return;
    audioRef.current?.pause();
    const src = entry.audio_us_base64
      ? `data:audio/mpeg;base64,${entry.audio_us_base64}`
      : entry.audio_us_url;
    const audio = new Audio(src);
    audioRef.current = audio;
    void audio.play().catch(() => {});
  };

  return (
    <ContextMenuGroup>
      <ContextMenuItem closeOnClick={false} onClick={onBack}>
        <ChevronLeftIcon />
        Back
      </ContextMenuItem>
      <ContextMenuSeparator />
      <ContextMenuLabel className="font-mono text-[10px] tracking-wide uppercase">
        {entry?.lemma || lemma}
        <span className="ml-1.5 text-muted-foreground normal-case tracking-normal">
          · Cambridge
        </span>
      </ContextMenuLabel>

      {loading ? (
        <div className="px-1.5 py-2 text-xs text-muted-foreground">
          Looking up…
        </div>
      ) : null}

      {error ? (
        <div className="px-1.5 py-2 text-xs text-destructive">{error}</div>
      ) : null}

      {entry ? (
        <>
          <div className="flex items-center gap-1.5 px-1.5 py-1">
            <span className="min-w-0 flex-1 truncate font-mono text-sm text-muted-foreground">
              {entry.phonetic_us || "—"}
            </span>
            <button
              type="button"
              className={cn(
                "inline-flex size-6 shrink-0 items-center justify-center rounded-md",
                "text-foreground outline-hidden hover:bg-accent",
                "disabled:pointer-events-none disabled:opacity-40",
              )}
              disabled={!entry.audio_us_base64 && !entry.audio_us_url}
              aria-label="Play US pronunciation"
              onClick={(e) => {
                e.preventDefault();
                e.stopPropagation();
                playUs();
              }}
            >
              <Volume2Icon className="size-3.5" />
            </button>
          </div>

          <ContextMenuSeparator />

          <div className="max-h-48 overflow-y-auto px-1.5 py-1">
            <div className="flex flex-col gap-2">
              {entry.senses.map((sense, i) => {
                const pos = posLabel(sense.pos);
                const prevPos =
                  i > 0 ? posLabel(entry.senses[i - 1]!.pos) : null;
                const showPos = pos && pos !== prevPos;
                return (
                  <div
                    key={`${sense.pos}-${i}`}
                    className="text-sm leading-snug"
                  >
                    {showPos ? (
                      <div className="mb-0.5 text-[10px] font-medium tracking-wide text-muted-foreground uppercase">
                        {pos}
                      </div>
                    ) : null}
                    <div>{sense.definition}</div>
                  </div>
                );
              })}
            </div>
          </div>

          {entry.translations_ru.length > 0 ? (
            <>
              <ContextMenuSeparator />
              {showRu ? (
                <div className="flex flex-col gap-0.5 px-1.5 py-1 text-sm leading-snug">
                  {entry.translations_ru.map((t) => (
                    <div key={t}>{t}</div>
                  ))}
                </div>
              ) : (
                <ContextMenuItem
                  closeOnClick={false}
                  onClick={() => setShowRu(true)}
                >
                  Show Russian translation
                </ContextMenuItem>
              )}
            </>
          ) : null}
        </>
      ) : null}
    </ContextMenuGroup>
  );
}

function WordTokenInner({
  text,
  lemma,
  info,
  actions,
  pauseOnHover = false,
  className,
}: Props) {
  const { classFor } = useHighlightFocus();
  const highlight = info?.highlight ?? "neutral";
  const statusLabel = statusDisplayLabel(info?.status);

  const hold = usePlaybackHold();
  const holding = useRef(false);
  const [portalContainer, setPortalContainer] = useState<
    HTMLElement | undefined
  >(undefined);

  function beginHold() {
    if (!pauseOnHover || holding.current) return;
    holding.current = true;
    hold.start();
  }

  function releaseHold() {
    if (!holding.current) return;
    holding.current = false;
    hold.end();
  }

  // Defer Base UI ContextMenu until first open so long cue lists
  // don't mount thousands of MenuRoot instances up front.
  const [menuReady, setMenuReady] = useState(false);
  const [open, setOpen] = useState(false);
  const [bootAnchor, setBootAnchor] = useState<ReturnType<
    typeof pointerAnchor
  > | null>(null);

  const [view, setView] = useState<MenuView>("menu");
  const [cambridge, setCambridge] = useState<CambridgeLookup | null>(null);
  const [cambridgeLoading, setCambridgeLoading] = useState(false);
  const [cambridgeError, setCambridgeError] = useState<string | null>(null);
  const cambridgeReq = useRef(0);

  const tokenClass = cn(
    "subtitle-word inline cursor-pointer rounded-[3px] px-[1px]",
    classFor(highlight),
    open && "is-menu-open",
    className,
  );

  const applyCambridgeEntry = (entry: CambridgeCacheEntry) => {
    if (entry.ok) {
      setCambridge(entry.data);
      setCambridgeError(null);
      setCambridgeLoading(false);
      return;
    }
    setCambridge(null);
    setCambridgeError(entry.error);
    setCambridgeLoading(false);
  };

  const ensureCambridge = () => {
    const key = cambridgeKey(lemma);
    const hit = cambridgeCache.get(key);
    if (hit) {
      applyCambridgeEntry(hit);
      return;
    }

    setCambridgeLoading(true);
    setCambridgeError(null);
    if (!cambridgeInflight.has(key)) {
      cambridgeReq.current += 1;
    }
    const reqId = cambridgeReq.current;
    void loadCambridge(lemma).then((entry) => {
      if (reqId !== cambridgeReq.current) return;
      applyCambridgeEntry(entry);
    });
  };

  const resetCambridge = () => {
    cambridgeReq.current += 1;
    setView("menu");
    setCambridge(null);
    setCambridgeLoading(false);
    setCambridgeError(null);
  };

  useEffect(() => {
    if (!open) return;
    ensureCambridge();
    // eslint-disable-next-line react-hooks/exhaustive-deps -- only when menu opens / lemma changes
  }, [open, lemma]);

  useEffect(() => {
    return () => {
      if (holding.current) {
        holding.current = false;
        hold.end();
      }
    };
  }, [hold]);

  const openCambridge = () => {
    setView("cambridge");
    ensureCambridge();
  };

  const stopRowClick = (e: MouseEvent | PointerEvent) => {
    e.stopPropagation();
  };

  const openAtPointer = (e: MouseEvent) => {
    e.preventDefault();
    e.stopPropagation();
    // Second click of a double-click: close word menu, cue row seeks.
    if (e.detail > 1) {
      setOpen(false);
      releaseHold();
      return;
    }
    setPortalContainer(portalContainerFor(e.currentTarget as HTMLElement));
    setBootAnchor(pointerAnchor(e.clientX, e.clientY));
    setMenuReady(true);
    setOpen(true);
    beginHold();
  };

  // videojs tap gestures ignore [data-interactive] targets
  const interactiveProps = {
    "data-interactive": "" as const,
  };

  if (!menuReady) {
    return (
      <span
        className={tokenClass}
        {...interactiveProps}
        onClick={openAtPointer}
        onPointerDown={stopRowClick}
        onPointerUp={stopRowClick}
        onPointerEnter={() => beginHold()}
        onPointerLeave={() => {
          if (!open) releaseHold();
        }}
        onContextMenu={openAtPointer}
      >
        {text}
      </span>
    );
  }

  return (
    <ContextMenu
      open={open}
      onOpenChange={(next) => {
        setOpen(next);
        if (next) beginHold();
        else {
          releaseHold();
          resetCambridge();
        }
      }}
      onOpenChangeComplete={(next) => {
        if (!next) setBootAnchor(null);
      }}
    >
      <ContextMenuTrigger
        render={<span />}
        className={tokenClass}
        {...interactiveProps}
        onClick={openAtPointer}
        onPointerDown={stopRowClick}
        onPointerUp={stopRowClick}
        onContextMenu={openAtPointer}
        onPointerEnter={() => beginHold()}
        onPointerLeave={() => {
          if (!open) releaseHold();
        }}
      >
        {text}
      </ContextMenuTrigger>
      <ContextMenuContent
        className={view === "cambridge" ? "w-72" : "w-56"}
        anchor={bootAnchor ?? undefined}
        container={portalContainer}
        onClick={stopRowClick}
        onPointerDown={stopRowClick}
      >
        {view === "cambridge" ? (
          <CambridgePanel
            lemma={lemma}
            entry={cambridge}
            loading={cambridgeLoading}
            error={cambridgeError}
            onBack={() => {
              cambridgeReq.current += 1;
              setView("menu");
              setCambridgeLoading(false);
            }}
          />
        ) : (
          <>
            <div className="flex flex-wrap items-center gap-1.5 px-1.5 py-1.5">
              <span className="font-mono text-sm font-semibold tracking-tight text-foreground">
                {lemma}
              </span>
              {info?.cefr ? (
                <span
                  className={
                    cefrLevelColor(info.cefr)?.badge ??
                    "cefr-badge bg-stone-100 text-stone-600"
                  }
                >
                  {info.cefr}
                </span>
              ) : null}
              {statusLabel ? (
                <span className={cn(statusBadgeClass(info?.status), "w-fit")}>
                  {statusLabel}
                </span>
              ) : null}
            </div>

            <ContextMenuSeparator />

            <ContextMenuGroup>
              <ContextMenuLabel>Anki</ContextMenuLabel>
              {info?.anki_note_id ? (
                <ContextMenuItem
                  variant="destructive"
                  onClick={actions.onDeleteCard}
                >
                  Delete card
                </ContextMenuItem>
              ) : (
                <ContextMenuItem onClick={actions.onCreateCard}>
                  Create card
                </ContextMenuItem>
              )}
            </ContextMenuGroup>

            <ContextMenuSeparator />

            <ContextMenuGroup>
              <ContextMenuLabel>Dictionary</ContextMenuLabel>
              <ContextMenuItem closeOnClick={false} onClick={openCambridge}>
                Cambridge
              </ContextMenuItem>
            </ContextMenuGroup>

            <ContextMenuSeparator />

            <ContextMenuGroup>
              <ContextMenuLabel>Status</ContextMenuLabel>
              <ContextMenuCheckboxItem
                closeOnClick
                checked={info?.status === "learning"}
                onCheckedChange={(checked) => {
                  if (checked) actions.onMarkLearning();
                  else actions.onClearStatus();
                }}
              >
                Learning
              </ContextMenuCheckboxItem>
              <ContextMenuCheckboxItem
                closeOnClick
                checked={info?.status === "known"}
                onCheckedChange={(checked) => {
                  if (checked) actions.onMarkKnown();
                  else actions.onClearStatus();
                }}
              >
                Known
              </ContextMenuCheckboxItem>
              <ContextMenuCheckboxItem
                closeOnClick
                checked={info?.status === "ignored"}
                onCheckedChange={(checked) => {
                  if (checked) actions.onIgnore();
                  else actions.onClearStatus();
                }}
              >
                Ignored
              </ContextMenuCheckboxItem>
            </ContextMenuGroup>
          </>
        )}
      </ContextMenuContent>
    </ContextMenu>
  );
}

export const WordToken = memo(WordTokenInner);
