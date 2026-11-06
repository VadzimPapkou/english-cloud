"use client";

import type { ReactNode } from "react";
import { AnkiBridgeProvider } from "@/components/anki-bridge-provider";

export function AnkiBridgeShell({ children }: { children: ReactNode }) {
  return <AnkiBridgeProvider>{children}</AnkiBridgeProvider>;
}
