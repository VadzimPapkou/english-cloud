"use client";

import {
  createContext,
  useCallback,
  useContext,
  useMemo,
  useRef,
  type ReactNode,
} from "react";
import { usePlayer } from "@videojs/react/video";

type PlaybackHoldApi = {
  /** Pause while inspecting a word; nested holds are counted. */
  start: () => void;
  /** Release one hold; resumes only when depth returns to 0 and we paused playback. */
  end: () => void;
};

const PlaybackHoldContext = createContext<PlaybackHoldApi | null>(null);

function PlaybackHoldBridge({ children }: { children: ReactNode }) {
  const store = usePlayer();
  const paused = usePlayer((s) => Boolean(s.paused));
  const depth = useRef(0);
  const shouldResume = useRef(false);
  const pausedRef = useRef(paused);
  pausedRef.current = paused;

  const start = useCallback(() => {
    depth.current += 1;
    if (depth.current === 1) {
      shouldResume.current = !pausedRef.current;
      if (!pausedRef.current) store.pause();
    }
  }, [store]);

  const end = useCallback(() => {
    if (depth.current === 0) return;
    depth.current -= 1;
    if (depth.current === 0 && shouldResume.current) {
      shouldResume.current = false;
      void store.play();
    }
  }, [store]);

  const api = useMemo(() => ({ start, end }), [start, end]);

  return (
    <PlaybackHoldContext.Provider value={api}>
      {children}
    </PlaybackHoldContext.Provider>
  );
}

export function PlaybackHoldProvider({ children }: { children: ReactNode }) {
  return <PlaybackHoldBridge>{children}</PlaybackHoldBridge>;
}

export function usePlaybackHold(): PlaybackHoldApi {
  const ctx = useContext(PlaybackHoldContext);
  if (!ctx) {
    return {
      start: () => {},
      end: () => {},
    };
  }
  return ctx;
}
