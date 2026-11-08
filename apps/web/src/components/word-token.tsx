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
import { senseDisplay, type SenseLabel } from "@/lib/sense-format";
import { statusBadgeClass, statusDisplayLabel } from "@/lib/word-status";
import { cn } from "@/lib/utils";
import type {
  DictionaryLookup,
  DictionarySense,
  LookupResult,
} from "@/lib/types";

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

type MenuView = "menu" | "lookup";

type DictCacheEntry =
  | { ok: true; data: DictionaryLookup }
  | { ok: false; error: string };

const dictCache = new Map<string, Extract<DictCacheEntry, { ok: true }>>();
const dictInflight = new Map<string, Promise<DictCacheEntry>>();

/** Bump when lookup payload/UI shape changes so in-tab cache does not stick. */
const DICT_CACHE_VERSION = 3;

function dictKey(lemma: string) {
  return `v${DICT_CACHE_VERSION}:${lemma.trim().toLowerCase()}`;
}

function loadFreeDictionary(lemma: string): Promise<DictCacheEntry> {
  const key = dictKey(lemma);
  const hit = dictCache.get(key);
  if (hit) return Promise.resolve(hit);

  const pending = dictInflight.get(key);
  if (pending) return pending;

  const req = fetch("/api/dictionary/lookup", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ lemma }),
    signal: AbortSignal.timeout(20_000),
  })
    .then(async (res) => {
      const data = await res.json();
      if (!data?.ok) {
        return {
          ok: false as const,
          error: String(data?.error || "FreeDictionary lookup failed"),
        };
      }
      const entry = { ok: true as const, data: data as DictionaryLookup };
      dictCache.set(key, entry);
      return entry;
    })
    .catch((e) => ({
      ok: false as const,
      error: e instanceof Error ? e.message : String(e),
    }))
    .finally(() => {
      dictInflight.delete(key);
    });

  dictInflight.set(key, req);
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

function groupSensesByPos(senses: DictionarySense[]) {
  const groups: { pos: string; items: DictionarySense[] }[] = [];
  for (const sense of senses) {
    const pos = posLabel(sense.pos);
    const last = groups[groups.length - 1];
    if (last && last.pos === pos) last.items.push(sense);
    else groups.push({ pos, items: [sense] });
  }
  return groups;
}

/** Cambridge-like guidewords: quiet, one line, scroll without scrollbar. */
function SenseTags({ labels }: { labels: SenseLabel[] }) {
  if (!labels.length) return null;
  return (
    <div
      className={cn(
        "mb-0.5 max-w-full overflow-x-auto whitespace-nowrap",
        "[scrollbar-width:none] [-ms-overflow-style:none] [&::-webkit-scrollbar]:hidden",
      )}
    >
      {labels.map((label, i) => (
        <span key={`${label.kind}-${label.text}`}>
          {i > 0 ? (
            <span className="text-[10px] text-muted-foreground/40"> · </span>
          ) : null}
          <span className="text-[10px] tracking-wide text-muted-foreground/75 lowercase">
            {label.text}
          </span>
        </span>
      ))}
    </div>
  );
}

function DefinitionList({ senses }: { senses: DictionarySense[] }) {
  return (
    <div className="flex flex-col gap-3">
      {groupSensesByPos(senses).map((group, gi) => (
        <section
          key={`${group.pos || "def"}-${gi}`}
          className={cn("min-w-0", gi > 0 && "pt-1")}
        >
          {group.pos ? (
            <div className="mb-1.5 text-[12px] text-muted-foreground italic">
              {group.pos}
            </div>
          ) : null}
          <ol className="m-0 flex list-none flex-col gap-2 p-0">
            {group.items.map((sense, i) => {
              const { labels, text, crossRef } = senseDisplay(sense);
              const depth = Math.min(sense.depth ?? 0, 2);
              const n = i + 1;
              return (
                <li
                  key={`${sense.pos}-${n}-${text.slice(0, 24)}`}
                  className={cn(
                    "min-w-0",
                    depth === 1 && "ml-2",
                    depth >= 2 && "ml-4",
                  )}
                >
                  <SenseTags labels={labels} />
                  <p
                    className={cn(
                      "text-[13px] leading-snug",
                      crossRef
                        ? "text-muted-foreground italic"
                        : "text-foreground",
                    )}
                  >
                    <span className="mr-1.5 font-medium text-muted-foreground tabular-nums">
                      {n}.
                    </span>
                    {text}
                  </p>
                  {sense.examples.length > 0 ? (
                    <ul className="mt-1 list-inside list-disc space-y-0.5 marker:text-muted-foreground/45">
                      {sense.examples.slice(0, 2).map((eg) => (
                        <li
                          key={eg}
                          className="text-[12px] leading-snug text-muted-foreground"
                        >
                          {eg}
                        </li>
                      ))}
                    </ul>
                  ) : null}
                </li>
              );
            })}
          </ol>
        </section>
      ))}
    </div>
  );
}

function FreeDictionaryPanel({
  lemma,
  entry,
  loading,
  error,
  onBack,
}: {
  lemma: string;
  entry: DictionaryLookup | null;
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

  const hasAudio = Boolean(entry?.audio_us_base64 || entry?.audio_us_url);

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
          · FreeDictionary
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
            {hasAudio ? (
              <button
                type="button"
                className={cn(
                  "inline-flex size-6 shrink-0 items-center justify-center rounded-md",
                  "text-foreground outline-hidden hover:bg-accent",
                )}
                aria-label="Play pronunciation"
                onClick={(e) => {
                  e.preventDefault();
                  e.stopPropagation();
                  playUs();
                }}
              >
                <Volume2Icon className="size-3.5" />
              </button>
            ) : null}
          </div>

          <ContextMenuSeparator />

          <div className="max-h-[min(22rem,50vh)] overflow-y-auto px-1.5 py-1.5">
            <DefinitionList senses={entry.senses} />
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
  const [dictEntry, setDictEntry] = useState<DictionaryLookup | null>(null);
  const [dictLoading, setDictLoading] = useState(false);
  const [dictError, setDictError] = useState<string | null>(null);
  const dictReq = useRef(0);

  const tokenClass = cn(
    "subtitle-word inline cursor-pointer rounded-[3px] px-[1px]",
    classFor(highlight),
    open && "is-menu-open",
    className,
  );

  const applyDictEntry = (entry: DictCacheEntry) => {
    if (entry.ok) {
      setDictEntry(entry.data);
      setDictError(null);
      setDictLoading(false);
      return;
    }
    setDictEntry(null);
    setDictError(entry.error);
    setDictLoading(false);
  };

  const ensureLookup = () => {
    const key = dictKey(lemma);
    const hit = dictCache.get(key);
    if (hit) {
      applyDictEntry(hit);
      return;
    }

    setDictLoading(true);
    setDictError(null);
    if (!dictInflight.has(key)) {
      dictReq.current += 1;
    }
    const reqId = dictReq.current;
    void loadFreeDictionary(lemma).then((entry) => {
      if (reqId !== dictReq.current) return;
      applyDictEntry(entry);
    });
  };

  const resetLookup = () => {
    dictReq.current += 1;
    setView("menu");
    setDictEntry(null);
    setDictLoading(false);
    setDictError(null);
  };

  useEffect(() => {
    return () => {
      if (holding.current) {
        holding.current = false;
        hold.end();
      }
    };
  }, [hold]);

  const openLookup = () => {
    setView("lookup");
    ensureLookup();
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
          resetLookup();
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
        className={view === "lookup" ? "w-[22rem]" : "w-56"}
        anchor={bootAnchor ?? undefined}
        container={portalContainer}
        onClick={stopRowClick}
        onPointerDown={stopRowClick}
      >
        {view === "lookup" ? (
          <FreeDictionaryPanel
            lemma={lemma}
            entry={dictEntry}
            loading={dictLoading}
            error={dictError}
            onBack={() => {
              dictReq.current += 1;
              setView("menu");
              setDictLoading(false);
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
              <ContextMenuLabel>Lookup</ContextMenuLabel>
              <ContextMenuItem closeOnClick={false} onClick={openLookup}>
                FreeDictionary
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
