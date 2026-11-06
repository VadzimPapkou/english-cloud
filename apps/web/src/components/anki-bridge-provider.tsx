"use client";

import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from "react";
import { toast } from "sonner";
import { pingAnkiConnect } from "@/lib/anki/connect";
import {
  countQueuedCards,
  listQueuedCards,
  type QueuedAnkiCard,
} from "@/lib/anki/queue-db";
import { flushAnkiQueue } from "@/lib/anki/push";

const PING_MS = 15_000;

type AnkiBridgeState = {
  online: boolean | null;
  version: number | null;
  error: string | null;
  queueCount: number;
  queue: QueuedAnkiCard[];
  flushing: boolean;
  refreshQueue: () => Promise<void>;
  ping: () => Promise<boolean>;
  flush: () => Promise<void>;
};

const AnkiBridgeContext = createContext<AnkiBridgeState | null>(null);

async function linkNoteIds(noteIds: Record<string, number>) {
  for (const [lemma, noteId] of Object.entries(noteIds)) {
    try {
      await fetch("/api/words/status", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          lemma,
          status: "learning",
          anki_note_id: noteId,
        }),
      });
    } catch {
      /* ignore — card is already in Anki */
    }
  }
}

export function AnkiBridgeProvider({ children }: { children: ReactNode }) {
  const [online, setOnline] = useState<boolean | null>(null);
  const [version, setVersion] = useState<number | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [queueCount, setQueueCount] = useState(0);
  const [queue, setQueue] = useState<QueuedAnkiCard[]>([]);
  const [flushing, setFlushing] = useState(false);
  const flushingRef = useRef(false);

  const refreshQueue = useCallback(async () => {
    try {
      const [items, count] = await Promise.all([
        listQueuedCards(),
        countQueuedCards(),
      ]);
      setQueue(items);
      setQueueCount(count);
    } catch {
      /* IndexedDB unavailable (private mode etc.) */
    }
  }, []);

  const flush = useCallback(async () => {
    if (flushingRef.current) return;
    flushingRef.current = true;
    setFlushing(true);
    try {
      const result = await flushAnkiQueue();
      if (result.flushed > 0) {
        await linkNoteIds(result.noteIds);
        toast.success(
          result.flushed === 1
            ? "Synced 1 queued card to Anki"
            : `Synced ${result.flushed} queued cards to Anki`,
        );
      }
      if (result.errors.length > 0 && result.flushed === 0) {
        toast.error(result.errors[0] || "flush failed");
      }
      await refreshQueue();
    } finally {
      flushingRef.current = false;
      setFlushing(false);
    }
  }, [refreshQueue]);

  const ping = useCallback(async () => {
    const res = await pingAnkiConnect();
    setOnline(res.ok);
    setVersion(res.ok ? res.version : null);
    setError(res.ok ? null : res.error);
    if (res.ok) {
      const count = await countQueuedCards().catch(() => 0);
      if (count > 0) await flush();
    }
    await refreshQueue();
    return res.ok;
  }, [flush, refreshQueue]);

  useEffect(() => {
    void refreshQueue();
    void ping();
    const id = window.setInterval(() => {
      if (document.visibilityState === "hidden") return;
      void ping();
    }, PING_MS);
    const onVis = () => {
      if (document.visibilityState === "visible") void ping();
    };
    document.addEventListener("visibilitychange", onVis);
    return () => {
      window.clearInterval(id);
      document.removeEventListener("visibilitychange", onVis);
    };
  }, [ping, refreshQueue]);

  const value = useMemo(
    () => ({
      online,
      version,
      error,
      queueCount,
      queue,
      flushing,
      refreshQueue,
      ping,
      flush,
    }),
    [
      online,
      version,
      error,
      queueCount,
      queue,
      flushing,
      refreshQueue,
      ping,
      flush,
    ],
  );

  return (
    <AnkiBridgeContext.Provider value={value}>
      {children}
    </AnkiBridgeContext.Provider>
  );
}

export function useAnkiBridge() {
  const ctx = useContext(AnkiBridgeContext);
  if (!ctx) {
    throw new Error("useAnkiBridge must be used within AnkiBridgeProvider");
  }
  return ctx;
}

/** Safe for pages that may render outside the provider (shouldn't). */
export function useAnkiBridgeOptional() {
  return useContext(AnkiBridgeContext);
}
