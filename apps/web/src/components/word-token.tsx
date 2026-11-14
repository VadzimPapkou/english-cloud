"use client";

import {
  memo,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type MouseEvent,
  type PointerEvent,
} from "react";
import { useLocale, useTranslations } from "next-intl";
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
import { Skeleton } from "@/components/ui/skeleton";
import { usePlaybackHold } from "@/components/playback-hold";
import { useHighlightFocus } from "@/components/highlight-focus";
import { normalizeAppLocale, type AppLocale } from "@/i18n/config";
import { cefrLevelColor } from "@/lib/cefr";
import {
  translatePos,
  translateSenseTag,
} from "@/lib/i18n/dictionary-labels";
import { senseDisplay, type SenseLabel } from "@/lib/sense-format";
import { maskWordLetters } from "@/lib/mask-familiar";
import { statusBadgeClass } from "@/lib/word-status";
import { cn } from "@/lib/utils";
import {
  dictionarySourceLabel,
  isDictionarySource,
} from "@/lib/dictionary-source";
import {
  peekDictSource,
  resolveDictSourceClient,
  subscribeDictSource,
} from "@/lib/dict-source-client";
import type {
  DictionaryLookup,
  DictionarySense,
  LookupResult,
} from "@/lib/types";

const LOOKUP_POPUP_WIDTH = "w-[min(30rem,calc(100vw-1.25rem))]";
const LOOKUP_BODY_CLASS =
  "h-[min(22rem,50vh)] overflow-y-auto px-1.5 py-1.5";

export type WordActions = {
  onCreateCard: () => void;
  /** Warm context audio while the menu is open (cue-scoped). */
  onPrefetchClip?: () => void;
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
  /**
   * Overlay hide/listen mode: all words → · (unknown/learning keep status color).
   * Parent clears this while the cue strip is hovered.
   */
  maskFamiliar?: boolean;
  /** Extra classes for dark overlay words. */
  className?: string;
};

type MenuView = "menu" | "lookup";

type DictLookupResult =
  | { ok: true; data: DictionaryLookup }
  | { ok: false; error: string };

async function loadDictionary(lemma: string): Promise<DictLookupResult> {
  try {
    const res = await fetch("/api/dictionary/lookup", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ lemma }),
      signal: AbortSignal.timeout(20_000),
    });
    const data = await res.json();
    if (!data?.ok) {
      return {
        ok: false,
        error: String(data?.error || "Dictionary lookup failed"),
      };
    }
    return { ok: true, data: data as DictionaryLookup };
  } catch (e) {
    return {
      ok: false,
      error: e instanceof Error ? e.message : String(e),
    };
  }
}

/** Virtual anchor for Base UI Positioner — keep non-zero size so floating-ui places reliably. */
function rectAnchor(rect: Pick<DOMRect, "x" | "y" | "width" | "height">) {
  const x = rect.x;
  const y = rect.y;
  const width = Math.max(rect.width, 1);
  const height = Math.max(rect.height, 1);
  return {
    getBoundingClientRect: () => DOMRect.fromRect({ x, y, width, height }),
  };
}

/** Portals to body are hidden while a media-skin (or other) element is fullscreen. */
function portalContainerFor(el: Element | null): HTMLElement | undefined {
  if (typeof document === "undefined") return undefined;
  const fs = document.fullscreenElement;
  if (fs instanceof HTMLElement && el && fs.contains(el)) return fs;
  return undefined;
}

function groupSensesByPos(senses: DictionarySense[], locale: AppLocale) {
  const groups: { pos: string; items: DictionarySense[] }[] = [];
  for (const sense of senses) {
    const pos = translatePos(sense.pos, locale);
    const last = groups[groups.length - 1];
    if (last && last.pos === pos) last.items.push(sense);
    else groups.push({ pos, items: [sense] });
  }
  return groups;
}

/** Cambridge-like guidewords: quiet, one line, scroll without scrollbar. */
function SenseTags({
  labels,
  locale,
}: {
  labels: SenseLabel[];
  locale: AppLocale;
}) {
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
            <span className="text-[11px] text-muted-foreground/40"> · </span>
          ) : null}
          <span className="text-[11px] tracking-wide text-muted-foreground/75 lowercase">
            {translateSenseTag(label.text, locale)}
          </span>
        </span>
      ))}
    </div>
  );
}

/** Vertical stem under the gloss, branching into each example. */
function SenseExamples({ examples }: { examples: string[] }) {
  const items = examples.slice(0, 2);
  if (!items.length) return null;
  return (
    <ul className="relative mt-1 ml-[0.55rem] list-none p-0">
      {items.map((eg, i) => {
        const last = i === items.length - 1;
        return (
          <li key={eg} className="relative py-[3px] pl-3.5">
            {/* stem: full height, clipped on the last item at the branch */}
            <span
              aria-hidden
              className={cn(
                "absolute top-0 left-0 w-px bg-foreground/25",
                last ? "h-[0.78em]" : "bottom-0",
              )}
            />
            <span
              aria-hidden
              className="absolute top-[0.78em] left-0 h-px w-3 bg-foreground/25"
            />
            <p className="text-[13.5px] leading-snug text-muted-foreground">
              {eg}
            </p>
          </li>
        );
      })}
    </ul>
  );
}

function DefinitionList({
  senses,
  locale,
}: {
  senses: DictionarySense[];
  locale: AppLocale;
}) {
  return (
    <div className="flex flex-col gap-3.5">
      {groupSensesByPos(senses, locale).map((group, gi) => (
        <section
          key={`${group.pos || "def"}-${gi}`}
          className={cn("min-w-0", gi > 0 && "pt-1")}
        >
          {group.pos ? (
            <div className="mb-1.5 text-[13px] font-semibold text-muted-foreground">
              {group.pos}
            </div>
          ) : null}
          <ol className="m-0 flex list-none flex-col gap-2.5 p-0">
            {group.items.map((sense, i) => {
              const { labels, text, crossRef } = senseDisplay(sense);
              const n = i + 1;
              return (
                <li
                  key={`${sense.pos}-${n}-${text.slice(0, 24)}`}
                  className="min-w-0"
                >
                  <SenseTags labels={labels} locale={locale} />
                  <p
                    className={cn(
                      "text-[14.5px] leading-snug",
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
                  <SenseExamples examples={sense.examples} />
                </li>
              );
            })}
          </ol>
        </section>
      ))}
    </div>
  );
}

function LookupSkeleton() {
  return (
    <>
      <div className="flex items-center gap-1.5 px-1.5 py-1">
        <Skeleton className="h-4 w-24" />
        <Skeleton className="ml-auto size-6 shrink-0 rounded-md" />
      </div>
      <ContextMenuSeparator />
      <div className={LOOKUP_BODY_CLASS}>
        <div className="flex flex-col gap-4">
          <div className="space-y-2">
            <Skeleton className="h-3.5 w-16" />
            <Skeleton className="h-4 w-[92%]" />
            <div className="ml-1 space-y-2 border-l border-border/50 pl-3.5">
              <Skeleton className="h-3.5 w-[88%]" />
              <Skeleton className="h-3.5 w-[72%]" />
            </div>
            <Skeleton className="mt-1 h-4 w-[85%]" />
            <div className="ml-1 space-y-2 border-l border-border/50 pl-3.5">
              <Skeleton className="h-3.5 w-[80%]" />
            </div>
          </div>
          <div className="space-y-2">
            <Skeleton className="h-3.5 w-14" />
            <Skeleton className="h-4 w-[78%]" />
            <Skeleton className="h-4 w-[90%]" />
          </div>
        </div>
      </div>
    </>
  );
}

function DictionaryPanel({
  lemma,
  entry,
  loading,
  error,
  hasCard,
  onCreateCard,
  onDeleteCard,
  onBack,
}: {
  lemma: string;
  entry: DictionaryLookup | null;
  loading: boolean;
  error: string | null;
  hasCard: boolean;
  onCreateCard: () => void;
  onDeleteCard: () => void;
  onBack: () => void;
}) {
  const t = useTranslations("wordMenu");
  const locale = normalizeAppLocale(useLocale());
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
  const sourceLabel = dictionarySourceLabel(
    isDictionarySource(entry?.source) ? entry.source : peekDictSource(),
  );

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

  const errorText =
    error === "Dictionary lookup failed" ||
    error === "FreeDictionary lookup failed"
      ? t("lookupFailed")
      : error;

  return (
    <ContextMenuGroup>
      <ContextMenuItem closeOnClick={false} onClick={onBack}>
        <ChevronLeftIcon />
        {t("back")}
      </ContextMenuItem>
      <ContextMenuSeparator />
      <div className="flex items-center gap-2 px-1.5 py-1">
        <div className="min-w-0 flex-1 font-mono text-[11px] tracking-wide uppercase text-foreground">
          {entry?.lemma || lemma}
          <span className="ml-1.5 text-muted-foreground normal-case tracking-normal">
            · {sourceLabel}
          </span>
        </div>
        <button
          type="button"
          className={cn(
            "shrink-0 rounded-md px-1.5 py-0.5 text-[11px] font-medium outline-hidden",
            hasCard
              ? "text-destructive hover:bg-destructive/10"
              : "text-foreground hover:bg-accent",
          )}
          onClick={(e) => {
            e.preventDefault();
            e.stopPropagation();
            if (hasCard) onDeleteCard();
            else onCreateCard();
          }}
        >
          {hasCard ? t("deleteCard") : t("createCard")}
        </button>
      </div>

      {loading && !entry ? <LookupSkeleton /> : null}

      {errorText && !loading ? (
        <div className="px-1.5 py-2 text-sm text-destructive">{errorText}</div>
      ) : null}

      {entry && !loading ? (
        <>
          <div className="flex items-center gap-1.5 px-1.5 py-1">
            <span className="min-w-0 flex-1 truncate font-mono text-[15px] text-muted-foreground">
              {entry.phonetic_us || "—"}
            </span>
            {hasAudio ? (
              <button
                type="button"
                className={cn(
                  "inline-flex size-7 shrink-0 items-center justify-center rounded-md",
                  "text-foreground outline-hidden hover:bg-accent",
                )}
                aria-label={t("playPronunciation")}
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

          <div className={LOOKUP_BODY_CLASS}>
            <DefinitionList senses={entry.senses} locale={locale} />
          </div>

          {entry.translations_ru.length > 0 ? (
            <>
              <ContextMenuSeparator />
              {showRu ? (
                <div className="px-1.5 py-1 text-[15px] leading-snug">
                  {entry.translations_ru.join(", ")}
                </div>
              ) : (
                <ContextMenuItem
                  closeOnClick={false}
                  onClick={() => setShowRu(true)}
                >
                  {t("showRussian")}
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
  maskFamiliar = false,
  className,
}: Props) {
  const t = useTranslations("wordMenu");
  const tStatus = useTranslations("status");
  const { classFor } = useHighlightFocus();
  const highlight = info?.highlight ?? "neutral";
  const statusLabel =
    info?.status === "learning"
      ? tStatus("learning")
      : info?.status === "known"
        ? tStatus("known")
        : info?.status === "ignored"
          ? tStatus("ignored")
          : null;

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
  /** Open only after ContextMenu has mounted — first-paint open uses (0,0) anchor. */
  const pendingOpenRef = useRef(false);

  // Only mask once lookup is known — missing info would otherwise hide
  // every word as plain dots until /api/words/lookup returns.
  const masking = maskFamiliar && !open && !!info;
  const [bootAnchor, setBootAnchor] = useState<ReturnType<
    typeof rectAnchor
  > | null>(null);

  const [view, setView] = useState<MenuView>("menu");
  const [dictEntry, setDictEntry] = useState<DictionaryLookup | null>(null);
  const [dictLoading, setDictLoading] = useState(false);
  const [dictError, setDictError] = useState<string | null>(null);
  const [menuDictSource, setMenuDictSource] = useState(peekDictSource);
  const dictReq = useRef(0);

  useEffect(() => subscribeDictSource(setMenuDictSource), []);

  const tokenClass = cn(
    "subtitle-word relative inline cursor-pointer rounded-[3px] px-[1px]",
    classFor(highlight),
    masking && "is-masked",
    open && "is-menu-open",
    className,
  );

  /** Invisible real word keeps width stable; dots are clipped to that box. */
  const tokenLabel = masking ? (
    <>
      <span className="invisible" aria-hidden="true">
        {text}
      </span>
      <span
        className="absolute inset-x-0 top-0 overflow-hidden whitespace-nowrap"
        aria-hidden="true"
      >
        {maskWordLetters(text)}
      </span>
    </>
  ) : (
    text
  );

  const applyDictEntry = (entry: DictLookupResult) => {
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
    setDictLoading(true);
    setDictError(null);
    dictReq.current += 1;
    const reqId = dictReq.current;
    void loadDictionary(lemma).then((entry) => {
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

  const prefetchClip = () => {
    // Only when Create card is available — delete path needs no audio.
    if (info?.anki_note_id) return;
    actions.onPrefetchClip?.();
  };

  const openAtPointer = (e: MouseEvent) => {
    e.preventDefault();
    e.stopPropagation();
    // Ignore the second click of a double-click — keep the menu open and
    // never let the cue row / overlay seek underneath.
    if (e.detail > 1) return;
    const el = e.currentTarget as HTMLElement;
    setPortalContainer(portalContainerFor(el));
    // Anchor to the word box (not cursor) so the popup sits next to the token.
    setBootAnchor(rectAnchor(el.getBoundingClientRect()));
    if (!menuReady) {
      pendingOpenRef.current = true;
      setMenuReady(true);
    } else {
      setOpen(true);
    }
    beginHold();
    prefetchClip();
    void resolveDictSourceClient().then(setMenuDictSource);
  };

  useLayoutEffect(() => {
    if (!menuReady || !pendingOpenRef.current) return;
    pendingOpenRef.current = false;
    setOpen(true);
  }, [menuReady]);

  // videojs tap gestures ignore [data-interactive] targets
  const interactiveProps = {
    "data-interactive": "" as const,
  };

  if (!menuReady) {
    return (
      <span
        className={tokenClass}
        aria-label={masking ? text : undefined}
        {...interactiveProps}
        onClick={openAtPointer}
        onDoubleClick={stopRowClick}
        onPointerDown={stopRowClick}
        onPointerUp={stopRowClick}
        onPointerEnter={() => beginHold()}
        onPointerLeave={() => {
          if (!open) releaseHold();
        }}
        onContextMenu={openAtPointer}
      >
        {tokenLabel}
      </span>
    );
  }

  return (
    <ContextMenu
      open={open}
      onOpenChange={(next) => {
        setOpen(next);
        if (next) {
          beginHold();
          prefetchClip();
        } else {
          releaseHold();
        }
      }}
      onOpenChangeComplete={(next) => {
        if (!next) {
          // Keep lookup content during close animation — resetting view
          // here would flash the parent menu as the popup fades out.
          setBootAnchor(null);
          resetLookup();
        }
      }}
    >
      <ContextMenuTrigger
        render={<span />}
        className={tokenClass}
        aria-label={masking ? text : undefined}
        {...interactiveProps}
        onClick={openAtPointer}
        onDoubleClick={stopRowClick}
        onPointerDown={stopRowClick}
        onPointerUp={stopRowClick}
        onContextMenu={openAtPointer}
        onPointerEnter={() => beginHold()}
        onPointerLeave={() => {
          if (!open) releaseHold();
        }}
      >
        {tokenLabel}
      </ContextMenuTrigger>
      <ContextMenuContent
        // Remount on view change so lookup opens at full width with the
        // same enter animation as the parent menu, instead of morphing.
        key={view}
        className={view === "lookup" ? LOOKUP_POPUP_WIDTH : "w-56"}
        side="bottom"
        align="start"
        sideOffset={6}
        alignOffset={0}
        anchor={bootAnchor ?? undefined}
        container={portalContainer}
        onClick={stopRowClick}
        onDoubleClick={stopRowClick}
        onPointerDown={stopRowClick}
      >
        {view === "lookup" ? (
          <DictionaryPanel
            lemma={lemma}
            entry={dictEntry}
            loading={dictLoading}
            error={dictError}
            hasCard={Boolean(info?.anki_note_id)}
            onCreateCard={actions.onCreateCard}
            onDeleteCard={actions.onDeleteCard}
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
              <ContextMenuLabel>{t("anki")}</ContextMenuLabel>
              {info?.anki_note_id ? (
                <ContextMenuItem
                  variant="destructive"
                  onClick={actions.onDeleteCard}
                >
                  {t("deleteCard")}
                </ContextMenuItem>
              ) : (
                <ContextMenuItem onClick={actions.onCreateCard}>
                  {t("createCard")}
                </ContextMenuItem>
              )}
            </ContextMenuGroup>

            <ContextMenuSeparator />

            <ContextMenuGroup>
              <ContextMenuLabel>{t("lookup")}</ContextMenuLabel>
              <ContextMenuItem closeOnClick={false} onClick={openLookup}>
                {dictionarySourceLabel(menuDictSource)}
              </ContextMenuItem>
            </ContextMenuGroup>

            <ContextMenuSeparator />

            <ContextMenuGroup>
              <ContextMenuLabel>{t("status")}</ContextMenuLabel>
              <ContextMenuCheckboxItem
                closeOnClick
                checked={info?.status === "learning"}
                onCheckedChange={(checked) => {
                  if (checked) actions.onMarkLearning();
                  else actions.onClearStatus();
                }}
              >
                {tStatus("learning")}
              </ContextMenuCheckboxItem>
              <ContextMenuCheckboxItem
                closeOnClick
                checked={info?.status === "known"}
                onCheckedChange={(checked) => {
                  if (checked) actions.onMarkKnown();
                  else actions.onClearStatus();
                }}
              >
                {tStatus("known")}
              </ContextMenuCheckboxItem>
              <ContextMenuCheckboxItem
                closeOnClick
                checked={info?.status === "ignored"}
                onCheckedChange={(checked) => {
                  if (checked) actions.onIgnore();
                  else actions.onClearStatus();
                }}
              >
                {tStatus("ignored")}
              </ContextMenuCheckboxItem>
            </ContextMenuGroup>
          </>
        )}
      </ContextMenuContent>
    </ContextMenu>
  );
}

export const WordToken = memo(WordTokenInner);
