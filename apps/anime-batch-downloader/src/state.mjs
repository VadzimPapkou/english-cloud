import fs from "fs";
import path from "path";
import { STATE_DIR } from "./config.mjs";

export function statePath(anilistId, mode = "sub") {
  const suffix = mode === "dub" ? ".dub" : "";
  return path.join(STATE_DIR, `${anilistId}${suffix}.json`);
}

export function loadState(anilistId, mode = "sub") {
  const p = statePath(anilistId, mode);
  if (!fs.existsSync(p)) {
    return {
      anilistId: Number(anilistId),
      mode,
      updatedAt: null,
      episodes: {},
    };
  }
  const state = JSON.parse(fs.readFileSync(p, "utf8"));
  state.mode = mode;
  return state;
}

export function saveState(state) {
  fs.mkdirSync(STATE_DIR, { recursive: true });
  state.updatedAt = new Date().toISOString();
  const mode = state.mode || "sub";
  fs.writeFileSync(statePath(state.anilistId, mode), JSON.stringify(state, null, 2));
}

export function episodeState(state, ep) {
  const key = String(ep);
  if (!state.episodes[key]) {
    state.episodes[key] = {
      downloaded: false,
      uploaded: false,
      file_code: null,
      subtitle_uploaded: false,
      videoPath: null,
      subPath: null,
      error: null,
    };
  }
  return state.episodes[key];
}
