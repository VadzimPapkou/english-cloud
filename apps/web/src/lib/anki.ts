import { spawn } from "child_process";
import path from "path";
import { ankiConnectUrl, ankiDeck, projectRoot } from "./env";

export async function invokeAnki<T = unknown>(
  action: string,
  params: Record<string, unknown> = {},
  timeoutMs = 15000,
): Promise<{ ok: true; result: T } | { ok: false; error: string }> {
  const url = ankiConnectUrl();
  try {
    const res = await fetch(url, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ action, version: 6, params }),
      signal: AbortSignal.timeout(timeoutMs),
    });
    const body = (await res.json()) as { result?: T; error?: string | null };
    if (body.error) return { ok: false, error: String(body.error) };
    return { ok: true, result: body.result as T };
  } catch (e) {
    return {
      ok: false,
      error: e instanceof Error ? e.message : String(e),
    };
  }
}

export async function pingAnki() {
  const res = await invokeAnki<number>("version", {}, 3000);
  if (!res.ok) return { ok: false as const, error: res.error };
  return { ok: true as const, version: res.result };
}

export async function syncAnki() {
  return invokeAnki("sync", {}, 180000);
}

function runPython(script: string, args: string[], timeoutMs = 90000) {
  const root = projectRoot();
  const scriptPath = path.join(root, "scripts/anki", script);
  return new Promise<{ ok: boolean; data?: unknown; error?: string; raw: string }>((resolve) => {
    const child = spawn("python3", [scriptPath, ...args], {
      cwd: root,
      env: {
        ...process.env,
        ANKI_CONNECT_URL: ankiConnectUrl(),
        ANKI_DECK: ankiDeck(),
        ...(process.env.GROQ_API_KEY
          ? { GROQ_API_KEY: process.env.GROQ_API_KEY }
          : {}),
        ...(process.env.GROQ_MODEL ? { GROQ_MODEL: process.env.GROQ_MODEL } : {}),
      },
    });
    let stdout = "";
    let stderr = "";
    const timer = setTimeout(() => {
      child.kill("SIGKILL");
      resolve({ ok: false, error: `timeout ${timeoutMs}ms`, raw: stdout + stderr });
    }, timeoutMs);
    child.stdout.on("data", (d) => (stdout += d.toString()));
    child.stderr.on("data", (d) => (stderr += d.toString()));
    child.on("close", (code) => {
      clearTimeout(timer);
      const raw = (stdout || stderr).trim();
      try {
        const data = JSON.parse(stdout.trim());
        if (data?.ok === false) {
          resolve({ ok: false, error: data.error || "script failed", data, raw });
        } else {
          resolve({ ok: code === 0, data, error: code === 0 ? undefined : data?.error || stderr, raw });
        }
      } catch {
        resolve({
          ok: false,
          error: stderr.trim() || raw || `exit ${code}`,
          raw,
        });
      }
    });
  });
}

/** Enrich lemma via Cambridge + Groq; no Anki write (browser AnkiConnect). */
export function createCardPayload(opts: {
  lemma: string;
  context?: string;
  user?: string;
  contextAudioPath?: string;
}) {
  const args = [
    "--lemma",
    opts.lemma,
    "--user",
    opts.user || "admin",
    "--payload-only",
  ];
  if (opts.context) args.push("--context", opts.context);
  if (opts.contextAudioPath) {
    args.push("--context-audio", opts.contextAudioPath);
  }
  // Cambridge fetch + Groq glosses can exceed a minute on cold starts.
  return runPython("create_empty_note.py", args, 120000);
}

/** @deprecated use createCardPayload — kept for local CLI/scripts */
export function createEmptyCard(opts: {
  lemma: string;
  context?: string;
  user?: string;
  contextAudioPath?: string;
}) {
  const args = ["--lemma", opts.lemma, "--user", opts.user || "admin"];
  if (opts.context) args.push("--context", opts.context);
  if (opts.contextAudioPath) {
    args.push("--context-audio", opts.contextAudioPath);
  }
  return runPython("create_empty_note.py", args, 120000);
}

/** Delete vocab note(s) for a lemma. Prefer noteId; fall back to deck+Word search. */
export async function deleteCard(opts: {
  lemma: string;
  noteId?: number | null;
}): Promise<
  | { ok: true; deleted: number[]; noteId: number | null }
  | { ok: false; error: string }
> {
  const lemma = opts.lemma.trim().toLowerCase();
  if (!lemma) return { ok: false, error: "lemma required" };

  const ids = new Set<number>();
  if (opts.noteId != null && Number.isFinite(opts.noteId)) {
    ids.add(Number(opts.noteId));
  }

  const found = await invokeAnki<number[]>("findNotes", {
    query: `deck:"${ankiDeck()}" Word:"${lemma}"`,
  });
  if (!found.ok) return { ok: false, error: found.error };
  for (const id of found.result || []) ids.add(Number(id));

  const notes = [...ids];
  if (notes.length === 0) {
    return { ok: true, deleted: [], noteId: opts.noteId ?? null };
  }

  const del = await invokeAnki("deleteNotes", { notes });
  if (!del.ok) return { ok: false, error: del.error };
  return { ok: true, deleted: notes, noteId: notes[0] ?? null };
}

export function lookupCambridge(lemma: string) {
  return runPython("lookup_cambridge.py", ["--lemma", lemma, "--no-audio"], 60000);
}
