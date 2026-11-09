"use client";

import {
  forwardRef,
  useState,
  type MouseEvent,
  type PointerEvent,
  type ReactNode,
} from "react";
import { useTranslations } from "next-intl";
import { CopyIcon, PlayIcon } from "lucide-react";
import { toast } from "sonner";
import {
  ContextMenu,
  ContextMenuContent,
  ContextMenuGroup,
  ContextMenuItem,
  ContextMenuTrigger,
} from "@/components/ui/context-menu";
import { cn } from "@/lib/utils";

function pointerAnchor(x: number, y: number) {
  return {
    getBoundingClientRect: () =>
      DOMRect.fromRect({ width: 0, height: 0, x, y }),
  };
}

type Props = {
  text: string;
  className?: string;
  children: ReactNode;
  onSeek: () => void;
};

export const CueContextMenu = forwardRef<HTMLDivElement, Props>(
  function CueContextMenu({ text, className, children, onSeek }, ref) {
    const t = useTranslations("player");
    const [menuReady, setMenuReady] = useState(false);
    const [open, setOpen] = useState(false);
    const [bootAnchor, setBootAnchor] = useState<ReturnType<
      typeof pointerAnchor
    > | null>(null);

    const stopInteractive = (e: MouseEvent | PointerEvent) => {
      e.stopPropagation();
    };

    const copyText = async (value: string) => {
      try {
        await navigator.clipboard.writeText(value);
        toast.success(t("copiedCue"));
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
            onOpenChange={setOpen}
            onOpenChangeComplete={(next) => {
              if (!next) setBootAnchor(null);
            }}
          >
            <ContextMenuTrigger className="hidden" />
            <ContextMenuContent
              className="w-48"
              anchor={bootAnchor ?? undefined}
              onClick={stopInteractive}
              onDoubleClick={stopInteractive}
              onPointerDown={stopInteractive}
            >
              <ContextMenuGroup>
                <ContextMenuItem onClick={onSeek}>
                  <PlayIcon />
                  {t("goToCue")}
                </ContextMenuItem>
                <ContextMenuItem
                  onClick={() => void copyText(text.trim())}
                >
                  <CopyIcon />
                  {t("copy")}
                </ContextMenuItem>
              </ContextMenuGroup>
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
