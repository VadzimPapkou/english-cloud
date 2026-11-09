"use client";

import {
  forwardRef,
  useRef,
  useState,
  type MouseEvent,
  type PointerEvent,
  type ReactNode,
} from "react";
import { useTranslations } from "next-intl";
import {
  ChevronLeftIcon,
  CopyIcon,
  LanguagesIcon,
  PlayIcon,
} from "lucide-react";
import { toast } from "sonner";
import {
  ContextMenu,
  ContextMenuContent,
  ContextMenuGroup,
  ContextMenuItem,
  ContextMenuLabel,
  ContextMenuSeparator,
  ContextMenuTrigger,
} from "@/components/ui/context-menu";
import { useCueTranslations } from "@/hooks/use-cue-translations";
import { cn } from "@/lib/utils";

function pointerAnchor(x: number, y: number) {
  return {
    getBoundingClientRect: () =>
      DOMRect.fromRect({ width: 0, height: 0, x, y }),
  };
}

type MenuView = "menu" | "translate";

type Props = {
  text: string;
  className?: string;
  children: ReactNode;
  onSeek: () => void;
};

export const CueContextMenu = forwardRef<HTMLDivElement, Props>(
  function CueContextMenu({ text, className, children, onSeek }, ref) {
    const t = useTranslations("player");
    const { getTranslation, ensureTranslation } = useCueTranslations();
    const [menuReady, setMenuReady] = useState(false);
    const [open, setOpen] = useState(false);
    const [bootAnchor, setBootAnchor] = useState<ReturnType<
      typeof pointerAnchor
    > | null>(null);

    const [view, setView] = useState<MenuView>("menu");
    const [translation, setTranslation] = useState<string | null>(null);
    const [loading, setLoading] = useState(false);
    const [error, setError] = useState<string | null>(null);
    const translateReq = useRef(0);

    const stopInteractive = (e: MouseEvent | PointerEvent) => {
      e.stopPropagation();
    };

    const copyText = async (value: string, okMessage: string) => {
      try {
        await navigator.clipboard.writeText(value);
        toast.success(okMessage);
      } catch {
        toast.error(t("copyFailed"));
      }
    };

    const openAtPointer = (e: MouseEvent) => {
      // Words use their own menu and stopPropagation — this only fires on the cue chrome.
      e.preventDefault();
      setBootAnchor(pointerAnchor(e.clientX, e.clientY));
      setMenuReady(true);
      setOpen(true);
    };

    const resetTranslate = () => {
      translateReq.current += 1;
      setView("menu");
      setTranslation(null);
      setLoading(false);
      setError(null);
    };

    const openTranslate = () => {
      setView("translate");
      const cached = getTranslation(text);
      if (cached) {
        setTranslation(cached);
        setError(null);
        setLoading(false);
        return;
      }

      setLoading(true);
      setError(null);
      setTranslation(null);
      const reqId = ++translateReq.current;
      void ensureTranslation(text).then((ru) => {
        if (reqId !== translateReq.current) return;
        if (ru) {
          setTranslation(ru);
          setError(null);
        } else {
          setTranslation(null);
          setError(t("translationFailed"));
        }
        setLoading(false);
      });
    };

    return (
      <div
        ref={ref}
        className={className}
        onContextMenu={openAtPointer}
        onDoubleClick={(e) => {
          // React portals bubble through the React tree, not the DOM — a dblclick
          // inside the word menu still reaches this row unless we ignore it here.
          if (
            e.target instanceof Element &&
            e.target.closest(
              ".subtitle-word, [data-slot='context-menu-content']",
            )
          ) {
            return;
          }
          onSeek();
        }}
      >
        {children}
        {menuReady ? (
          <ContextMenu
            open={open}
            onOpenChange={(next) => {
              setOpen(next);
              if (!next) resetTranslate();
            }}
            onOpenChangeComplete={(next) => {
              if (!next) setBootAnchor(null);
            }}
          >
            <ContextMenuTrigger className="hidden" />
            <ContextMenuContent
              className={view === "translate" ? "w-72" : "w-48"}
              anchor={bootAnchor ?? undefined}
              onClick={stopInteractive}
              onDoubleClick={stopInteractive}
              onPointerDown={stopInteractive}
            >
              {view === "translate" ? (
                <ContextMenuGroup>
                  <ContextMenuItem
                    closeOnClick={false}
                    onClick={() => {
                      translateReq.current += 1;
                      setView("menu");
                      setLoading(false);
                    }}
                  >
                    <ChevronLeftIcon />
                    {t("back")}
                  </ContextMenuItem>
                  <ContextMenuSeparator />
                  <ContextMenuLabel>{t("russianTranslation")}</ContextMenuLabel>
                  {loading ? (
                    <div className="px-1.5 py-2 text-xs text-muted-foreground">
                      {t("translating")}
                    </div>
                  ) : null}
                  {error ? (
                    <div className="px-1.5 py-2 text-xs text-destructive">
                      {error}
                    </div>
                  ) : null}
                  {translation ? (
                    <>
                      <div className="max-h-40 overflow-y-auto px-1.5 py-1 text-sm leading-relaxed">
                        {translation}
                      </div>
                      <ContextMenuSeparator />
                      <ContextMenuItem
                        onClick={() =>
                          void copyText(translation, t("copiedTranslation"))
                        }
                      >
                        <CopyIcon />
                        {t("copyTranslation")}
                      </ContextMenuItem>
                    </>
                  ) : null}
                </ContextMenuGroup>
              ) : (
                <ContextMenuGroup>
                  <ContextMenuItem onClick={onSeek}>
                    <PlayIcon />
                    {t("goToCue")}
                  </ContextMenuItem>
                  <ContextMenuItem
                    onClick={() => void copyText(text.trim(), t("copiedCue"))}
                  >
                    <CopyIcon />
                    {t("copy")}
                  </ContextMenuItem>
                  <ContextMenuItem
                    closeOnClick={false}
                    onClick={openTranslate}
                  >
                    <LanguagesIcon />
                    {t("showTranslation")}
                  </ContextMenuItem>
                </ContextMenuGroup>
              )}
            </ContextMenuContent>
          </ContextMenu>
        ) : null}
      </div>
    );
  },
);

export function cueRowClassName(active: boolean) {
  return cn(
    "flex gap-3 rounded-lg px-2.5 py-2 text-[0.95rem] leading-relaxed hover:bg-secondary/80",
    active && "cue-active",
  );
}
