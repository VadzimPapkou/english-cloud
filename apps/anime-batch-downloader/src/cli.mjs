#!/usr/bin/env node
/**
 * Anime batch downloader → content.st
 *
 *   node src/cli.mjs --anilist-id 161645 --ep all
 *   node src/cli.mjs --search "The Apothecary Diaries" --ep 1-3
 *   node src/cli.mjs --anilist-id 161645 --ep all --dub --skip-upload
 *   node src/cli.mjs --anilist-id 161645 --ep 1 --skip-upload
 *   node src/cli.mjs --account
 */
import { accountInfo } from "./content-st.mjs";
import { runPipeline } from "./pipeline.mjs";
import { ensureDirs } from "./config.mjs";

function parseArgs(argv) {
  const args = {
    anilistId: null,
    search: null,
    ep: "all",
    mode: "sub",
    fallbackMode: true,
    skipUpload: false,
    skipDownload: false,
    waitReady: false,
    account: false,
    minScore: 0.72,
  };
  const rest = [...argv];
  while (rest.length) {
    const a = rest.shift();
    if (a === "--anilist-id") args.anilistId = Number(rest.shift());
    else if (a === "--search") args.search = rest.shift();
    else if (a === "--ep") args.ep = String(rest.shift());
    else if (a === "--dub") args.mode = "dub";
    else if (a === "--sub") args.mode = "sub";
    else if (a === "--mode") {
      const m = String(rest.shift() || "").toLowerCase();
      if (m !== "sub" && m !== "dub") throw new Error(`--mode must be sub|dub, got: ${m}`);
      args.mode = m;
    } else if (a === "--no-fallback") args.fallbackMode = false;
    else if (a === "--skip-upload") args.skipUpload = true;
    else if (a === "--skip-download") args.skipDownload = true;
    else if (a === "--wait-ready") args.waitReady = true;
    else if (a === "--account") args.account = true;
    else if (a === "--min-score") args.minScore = Number(rest.shift());
    else if (a === "--help" || a === "-h") args.help = true;
    else throw new Error(`Unknown arg: ${a}`);
  }
  return args;
}

function help() {
  console.log(`anime-batch-downloader

  --anilist-id <id>     AniList media id
  --search <title>      resolve via AniList search (prefers S1 finished)
  --ep all|1|1-12       episodes (default all)
  --dub / --sub         prefer English dub or Japanese sub (default sub)
  --mode sub|dub        same as --sub / --dub
  --no-fallback         do not fall back to the other audio mode
  --skip-upload         only download locally
  --skip-download       only upload from cached files
  --wait-ready          poll content.st until each file is ready
  --account             print content.st account info
  --min-score 0.72
`);
}

async function main() {
  const args = parseArgs(process.argv.slice(2));
  if (args.help) {
    help();
    return;
  }
  ensureDirs();

  if (args.account) {
    const info = await accountInfo();
    console.log(JSON.stringify(info, null, 2));
    return;
  }

  if (!args.anilistId && !args.search) {
    help();
    process.exit(1);
  }

  await runPipeline(args);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
