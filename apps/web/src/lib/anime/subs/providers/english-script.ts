import fs from "fs";
import path from "path";
import { spawn } from "child_process";
import { englishRepoRoot } from "@/lib/default-media";
import type { DubSubsProvider } from "@/lib/anime/subs/types";
import { assertDialogueVtt, episodePad } from "@/lib/anime/subs/util";

function runPythonDownload(input: {
  query: string;
  season: number;
  episode: number;
  outDir: string;
}): Promise<string> {
  const root = englishRepoRoot();
  const script = path.join(root, "scripts/subtitles/download.py");
  if (!fs.existsSync(script)) {
    return Promise.reject(
      new Error("english repo subtitle download.py missing"),
    );
  }
  fs.mkdirSync(input.outDir, { recursive: true });
  return new Promise((resolve, reject) => {
    const child = spawn(
      "python3",
      [
        script,
        "--query",
        input.query,
        "--season",
        String(input.season),
        "--episodes",
        String(input.episode),
        "--lang",
        "en",
        "--out",
        input.outDir,
        "--prefer",
        "opensubtitles",
      ],
      {
        cwd: root,
        env: { ...process.env },
        stdio: ["ignore", "pipe", "pipe"],
      },
    );
    let stdout = "";
    let stderr = "";
    const timer = setTimeout(() => {
      child.kill("SIGTERM");
      reject(new Error("english download.py timed out"));
    }, 120_000);
    child.stdout.on("data", (d) => {
      stdout += String(d);
    });
    child.stderr.on("data", (d) => {
      stderr += String(d);
    });
    child.on("error", (err) => {
      clearTimeout(timer);
      reject(err);
    });
    child.on("close", (code) => {
      clearTimeout(timer);
      const dest = path.join(
        input.outDir,
        `S${episodePad(input.season)}E${episodePad(input.episode)}.en.vtt`,
      );
      if (code === 0 && fs.existsSync(dest) && fs.statSync(dest).size > 200) {
        resolve(dest);
        return;
      }
      reject(
        new Error(
          `english download.py failed (exit ${code}):\n${(stderr || stdout).slice(-1500)}`,
        ),
      );
    });
  });
}

export const englishScriptProvider: DubSubsProvider = {
  id: "english-script",
  isAvailable: () => {
    try {
      const script = path.join(
        englishRepoRoot(),
        "scripts/subtitles/download.py",
      );
      return fs.existsSync(script);
    } catch {
      return false;
    }
  },
  async fetch(input) {
    const outDir = path.join(
      englishRepoRoot(),
      "tmp",
      "english-cloud-subs",
      input.query.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "") ||
        "show",
    );
    const dest = await runPythonDownload({
      query: input.query,
      season: input.season,
      episode: input.episode,
      outDir,
    });
    const content = assertDialogueVtt(fs.readFileSync(dest, "utf8"), dest);
    return {
      label: "English (dub)",
      lang: "en",
      content,
      providerId: "english-script",
      providerRef: dest,
    };
  },
};
