import { spawn } from "child_process";
import path from "path";
import { ankiConnectUrl, ankiScriptsDir, projectRoot } from "@/lib/env";

export type ScriptResult<T = unknown> = {
  ok: boolean;
  data?: T;
  error?: string;
  raw: string;
  ankiUnavailable?: boolean;
};

export function isAnkiUnavailableError(
  message: string | undefined | null,
): boolean {
  if (!message) return false;
  const m = message.toLowerCase();
  return (
    m.includes("ankiconnect unreachable") ||
    m.includes("ankiconnect timed out") ||
    m.includes("connection refused") ||
    m.includes("econnrefused") ||
    m.includes("fetch failed")
  );
}

export async function pingAnki(timeoutMs = 2000): Promise<{
  ok: boolean;
  version?: number;
  error?: string;
}> {
  const connectUrl = ankiConnectUrl();
  try {
    const res = await fetch(connectUrl, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ action: "version", version: 6 }),
      signal: AbortSignal.timeout(timeoutMs),
    });
    const body = (await res.json()) as {
      result?: number;
      error?: string | null;
    };
    if (body.error) return { ok: false, error: String(body.error) };
    return { ok: true, version: Number(body.result) };
  } catch (e) {
    const msg = e instanceof Error ? e.message : String(e);
    return {
      ok: false,
      error: `AnkiConnect unreachable at ${connectUrl}. (${msg})`,
    };
  }
}

export async function invokeAnki<T = unknown>(
  action: string,
  params: Record<string, unknown> = {},
  timeoutMs = 30000,
): Promise<{ ok: true; result: T } | { ok: false; error: string }> {
  const connectUrl = ankiConnectUrl();
  try {
    const res = await fetch(connectUrl, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ action, version: 6, params }),
      signal: AbortSignal.timeout(timeoutMs),
    });
    const body = (await res.json()) as { result?: T; error?: string | null };
    if (body.error) return { ok: false, error: String(body.error) };
    return { ok: true, result: body.result as T };
  } catch (e) {
    const msg = e instanceof Error ? e.message : String(e);
    return {
      ok: false,
      error: `AnkiConnect unreachable at ${connectUrl}. (${msg})`,
    };
  }
}

function runPython(
  script: string,
  args: string[],
  timeoutMs = 30000,
  envOverrides?: Record<string, string>,
): Promise<ScriptResult> {
  const scriptPath = path.join(ankiScriptsDir(), script);
  const root = projectRoot();
  return new Promise((resolve) => {
    const child = spawn("python3", [scriptPath, ...args], {
      cwd: root,
      env: {
        ...process.env,
        ANKI_CONNECT_URL: ankiConnectUrl(),
        DATABASE_URL: process.env.DATABASE_URL || "",
        ...envOverrides,
      },
    });
    let stdout = "";
    let stderr = "";
    const timer = setTimeout(() => {
      child.kill("SIGKILL");
      resolve({
        ok: false,
        error: `Script timed out after ${timeoutMs}ms`,
        raw: stdout + stderr,
      });
    }, timeoutMs);

    child.stdout.on("data", (d) => {
      stdout += d.toString();
    });
    child.stderr.on("data", (d) => {
      stderr += d.toString();
    });
    child.on("close", (code) => {
      clearTimeout(timer);
      const raw = (stdout || stderr).trim();
      try {
        const data = JSON.parse(stdout.trim());
        if (data && data.ok === false) {
          const error = data.error || "script failed";
          resolve({
            ok: false,
            error,
            data,
            raw,
            ankiUnavailable: isAnkiUnavailableError(error),
          });
        } else {
          const error =
            code === 0 ? undefined : data?.error || stderr || undefined;
          resolve({
            ok: code === 0,
            data,
            error,
            raw,
            ankiUnavailable: isAnkiUnavailableError(error),
          });
        }
      } catch {
        const error =
          stderr.trim() || raw || `Script exited with code ${code}`;
        resolve({
          ok: false,
          error,
          raw,
          ankiUnavailable: isAnkiUnavailableError(error),
        });
      }
    });
  });
}

export function createEmptyCard(opts: {
  lemma: string;
  context?: string;
  contextAudioPath?: string;
  user?: string;
  deck?: string;
}) {
  const args = ["--lemma", opts.lemma, "--user", opts.user || "admin"];
  if (opts.context) args.push("--context", opts.context);
  if (opts.contextAudioPath) {
    args.push("--context-audio", opts.contextAudioPath);
  }
  const env = opts.deck ? { ANKI_DECK: opts.deck } : undefined;
  return runPython("create_empty_note.py", args, 90000, env);
}

export function lookupCambridge(opts: {
  lemma: string;
  includeAudio?: boolean;
}): Promise<ScriptResult> {
  const args = ["--lemma", opts.lemma];
  if (opts.includeAudio === false) args.push("--no-audio");
  return runPython("lookup_cambridge.py", args, 60000);
}
