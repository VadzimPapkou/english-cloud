import { spawn } from "child_process";
import fs from "fs";
import path from "path";
import { AGENT } from "./config.mjs";
import { episodePad } from "./lib/subs.mjs";

function runYtDlp({ url, referer, outPath }) {
  const args = [
    "--no-part",
    "--retries",
    "5",
    "--fragment-retries",
    "5",
    "--concurrent-fragments",
    "4",
    "-o",
    outPath,
    "--add-header",
    `Referer: ${referer}`,
    "--add-header",
    `User-Agent: ${AGENT}`,
    url,
  ];
  return new Promise((resolve) => {
    const child = spawn("yt-dlp", args, { stdio: ["ignore", "pipe", "pipe"] });
    let stderr = "";
    child.stderr.on("data", (d) => {
      stderr += d.toString();
      process.stderr.write(d);
    });
    child.stdout.on("data", (d) => process.stdout.write(d));
    child.on("close", (code) => resolve({ code: code ?? 1, stderr }));
  });
}

/**
 * Download resolved stream + write softsub VTT next to it.
 * Returns { videoPath, subPath|null }.
 */
export async function downloadEpisodeFiles(resolved, animeDir) {
  fs.mkdirSync(animeDir, { recursive: true });
  const pad = episodePad(resolved.episode);
  const videoPath = path.join(animeDir, `ep${pad}.mp4`);
  const subPath = path.join(animeDir, `ep${pad}.en.vtt`);

  if (!fs.existsSync(videoPath) || fs.statSync(videoPath).size < 1_000_000) {
    const tmpOut = path.join(animeDir, `ep${pad}.%(ext)s`);
    // clean prior incomplete
    for (const f of fs.readdirSync(animeDir)) {
      if (f.startsWith(`ep${pad}.`) && !f.endsWith(".en.vtt")) {
        try {
          fs.unlinkSync(path.join(animeDir, f));
        } catch {
          /* ignore */
        }
      }
    }
    console.log(`  yt-dlp → ${videoPath} via ${resolved.server} (${resolved.host})`);
    const dl = await runYtDlp({
      url: resolved.url,
      referer: resolved.referer,
      outPath: tmpOut,
    });
    if (dl.code !== 0 || !fs.existsSync(videoPath)) {
      // maybe different ext
      const found = fs
        .readdirSync(animeDir)
        .find((f) => f.startsWith(`ep${pad}.`) && /\.(mp4|mkv|webm|ts)$/i.test(f));
      if (!found) {
        throw new Error(`yt-dlp failed for ep ${resolved.episode} (code ${dl.code})`);
      }
      if (found !== `ep${pad}.mp4`) {
        fs.renameSync(path.join(animeDir, found), videoPath);
      }
    }
  } else {
    console.log(`  video cached ${videoPath}`);
  }

  let writtenSub = null;
  if (resolved.subtitle?.content) {
    fs.writeFileSync(subPath, resolved.subtitle.content, "utf8");
    writtenSub = subPath;
    console.log(`  sub → ${subPath} (${resolved.subtitle.source || "stream"})`);
  } else if (fs.existsSync(subPath)) {
    writtenSub = subPath;
    console.log(`  sub cached ${subPath}`);
  } else {
    console.log(`  warn: no English softsub for ep ${resolved.episode}`);
  }

  return { videoPath, subPath: writtenSub };
}
