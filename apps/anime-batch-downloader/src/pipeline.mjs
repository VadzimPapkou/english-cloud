import fs from "fs";
import path from "path";
import { DOWNLOAD_DIR, ensureDirs } from "./config.mjs";
import { resolveAnime } from "./anilist.mjs";
import {
  matchHianime,
  listEpisodes,
  expandEpisodeSpec,
  resolveEpisodeStream,
} from "./lib/hianime.mjs";
import { pickTitle, slugify } from "./lib/titles.mjs";
import { downloadEpisodeFiles } from "./download.mjs";
import {
  uploadFile,
  addSubtitle,
  waitFileReady,
  ensureFolder,
  accountInfo,
} from "./content-st.mjs";
import { loadState, saveState, episodeState } from "./state.mjs";

function streamModes(mode, fallbackMode) {
  const primary = mode === "dub" ? "dub" : "sub";
  const secondary = primary === "dub" ? "sub" : "dub";
  return fallbackMode ? [primary, secondary] : [primary];
}

export async function runPipeline(opts) {
  ensureDirs();
  const {
    anilistId,
    search,
    ep = "all",
    mode = "sub",
    fallbackMode = true,
    skipUpload = false,
    skipDownload = false,
    waitReady = false,
    minScore = 0.72,
  } = opts;

  const audioMode = mode === "dub" ? "dub" : "sub";
  const modes = streamModes(audioMode, fallbackMode);

  const media = await resolveAnime({ anilistId, search, preferSeason: 1 });
  const title = pickTitle(media);
  console.log(
    `\nAniList #${media.id}: ${title} (${media.episodes || "?"} eps, ${media.format}, ${media.status})`,
  );
  console.log(`Audio: ${audioMode}${fallbackMode ? ` (fallback ${modes[1]})` : ""}`);

  const matched = await matchHianime(media, { minScore });
  if (!matched.ok) {
    console.error("MATCH failed:", matched.reason);
    if (matched.candidates?.length) {
      for (const c of matched.candidates) {
        console.error(
          `  cand ${c.score.toFixed(3)} ${c.title} (${c.id}) q="${c.query}"`,
        );
      }
    }
    throw new Error(matched.reason || "hianime match failed");
  }
  console.log(
    `MATCH ${matched.pick.score.toFixed(3)} → ${matched.pick.title} (${matched.pick.id})`,
  );

  const baseDir = path.join(DOWNLOAD_DIR, `${media.id}-${slugify(title)}`);
  const animeDir =
    audioMode === "dub" ? path.join(baseDir, "dub") : baseDir;
  fs.mkdirSync(animeDir, { recursive: true });

  const episodes = await listEpisodes(matched.pick.id);
  const wanted = expandEpisodeSpec(
    ep,
    episodes.map((e) => e.number),
  );
  if (!wanted.length) throw new Error(`No episodes for spec: ${ep}`);
  console.log(`Episodes: ${wanted.join(", ")} (${wanted.length})`);
  console.log(`Dir: ${animeDir}`);

  const folderTitle = audioMode === "dub" ? `${title} (Dub)` : title;
  let fldId = null;
  if (!skipUpload) {
    const info = await accountInfo();
    console.log(
      `content.st: ${info.login} files=${info.files_total} storage=${info.storage_used}`,
    );
    fldId = await ensureFolder(folderTitle);
    console.log(`folder id=${fldId}`);
  }

  const state = loadState(media.id, audioMode);
  state.title = title;
  state.mode = audioMode;
  state.hianimeId = matched.pick.id;
  state.folderId = fldId;
  saveState(state);

  const summary = [];

  for (const epNo of wanted) {
    console.log(`\n--- ep ${epNo} (${audioMode}) ---`);
    const row = episodeState(state, epNo);
    try {
      if (!skipDownload && !row.downloaded) {
        const stream = await resolveEpisodeStream(matched.pick.id, epNo, {
          modes,
        });
        const files = await downloadEpisodeFiles(stream, animeDir);
        row.downloaded = true;
        row.mode = stream.mode;
        row.videoPath = files.videoPath;
        row.subPath = files.subPath;
        row.server = stream.server;
        row.error = null;
        saveState(state);
      } else if (row.downloaded) {
        console.log(`  skip download (cached)`);
      }

      if (!skipUpload && !row.uploaded) {
        if (!row.videoPath || !fs.existsSync(row.videoPath)) {
          throw new Error("video missing; cannot upload");
        }
        const epTitle =
          audioMode === "dub"
            ? `${title} (Dub) - Episode ${epNo}`
            : `${title} - Episode ${epNo}`;
        console.log(`  upload → content.st "${epTitle}"`);
        const up = await uploadFile(row.videoPath, {
          title: epTitle,
          fldId,
        });
        row.file_code = up.file_code;
        row.uploaded = true;
        row.error = null;
        saveState(state);
        console.log(`  file_code=${up.file_code}`);

        if (row.subPath && fs.existsSync(row.subPath) && !row.subtitle_uploaded) {
          const content = fs.readFileSync(row.subPath, "utf8");
          await addSubtitle(up.file_code, {
            content,
            lang: "en",
            label: "English",
            isDefault: true,
          });
          row.subtitle_uploaded = true;
          saveState(state);
          console.log(`  subtitle uploaded`);
        }

        if (waitReady) {
          console.log(`  wait ready…`);
          await waitFileReady(up.file_code);
          row.ready = true;
          saveState(state);
          console.log(`  ready`);
        }
      } else if (row.uploaded) {
        console.log(`  skip upload (file_code=${row.file_code})`);
        if (
          row.file_code &&
          row.subPath &&
          fs.existsSync(row.subPath) &&
          !row.subtitle_uploaded
        ) {
          const content = fs.readFileSync(row.subPath, "utf8");
          await addSubtitle(row.file_code, {
            content,
            lang: "en",
            label: "English",
            isDefault: true,
          });
          row.subtitle_uploaded = true;
          saveState(state);
          console.log(`  subtitle uploaded (retry)`);
        }
      }

      summary.push({
        episode: epNo,
        ok: true,
        mode: row.mode || audioMode,
        file_code: row.file_code,
        subtitle: row.subtitle_uploaded,
      });
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      row.error = msg;
      saveState(state);
      console.error(`  ERROR ep ${epNo}: ${msg}`);
      summary.push({ episode: epNo, ok: false, error: msg });
    }
  }

  const ok = summary.filter((s) => s.ok).length;
  const stateFile =
    audioMode === "dub"
      ? `data/state/${media.id}.dub.json`
      : `data/state/${media.id}.json`;
  console.log(`\nDone: ${ok}/${summary.length} ok`);
  console.log(`State: ${stateFile}`);
  console.log(`Files: ${animeDir}`);
  return { media, matched, summary, animeDir, state };
}
