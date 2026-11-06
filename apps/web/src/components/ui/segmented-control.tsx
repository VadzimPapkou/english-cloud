"use client";

import type { ButtonHTMLAttributes, ReactNode } from "react";
import { cn } from "@/lib/utils";

type SegmentedControlProps = {
  className?: string;
  children: ReactNode;
  /** Accessible name for the radiogroup / tablist. */
  "aria-label"?: string;
  role?: "radiogroup" | "tablist";
};

/**
 * Compact segment control — shares radius/height with `Input` / default
 * `Button` (`h-8`, `rounded-lg`). Track + items stay in one place so form
 * rows (search + status filter) and header nav stay aligned.
 */
function SegmentedControl({
  className,
  children,
  role = "radiogroup",
  ...props
}: SegmentedControlProps) {
  return (
    <div
      role={role}
      data-slot="segmented-control"
      className={cn(
        "inline-flex h-8 items-center gap-1 rounded-lg bg-secondary p-1",
        className,
      )}
      {...props}
    >
      {children}
    </div>
  );
}

type SegmentedControlItemProps = {
  className?: string;
  children: ReactNode;
  selected?: boolean;
  disabled?: boolean;
  onClick?: () => void;
} & Omit<
  ButtonHTMLAttributes<HTMLButtonElement>,
  "children" | "className" | "disabled" | "onClick"
>;

function SegmentedControlItem({
  className,
  children,
  selected = false,
  disabled,
  onClick,
  type = "button",
  role = "radio",
  ...props
}: SegmentedControlItemProps) {
  return (
    <button
      type={type}
      role={role}
      aria-checked={role === "radio" ? selected : undefined}
      aria-selected={role === "tab" ? selected : undefined}
      disabled={disabled}
      data-slot="segmented-control-item"
      data-selected={selected ? "" : undefined}
      onClick={onClick}
      className={cn(
        "inline-flex h-full min-w-0 flex-1 items-center justify-center rounded-md px-3 text-sm font-medium transition-colors",
        "outline-none focus-visible:ring-3 focus-visible:ring-ring/50",
        "disabled:pointer-events-none disabled:opacity-60",
        selected
          ? "bg-background text-foreground shadow-sm"
          : "text-muted-foreground hover:text-foreground",
        className,
      )}
      {...props}
    >
      {children}
    </button>
  );
}

export { SegmentedControl, SegmentedControlItem };
