import { CaptionsController } from "./captions.ts";

/** Watch / embed / Shorts / live / clip — frames that can host a player. */
const PLAYER_PATH = /^\/(watch|embed|e|v|shorts|live|clip)(\/|$)/;

const canHostPlayer = (): boolean =>
  window.top === window.self || PLAYER_PATH.test(document.location.pathname);

if (canHostPlayer()) {
  const captions = new CaptionsController();
  captions.start();

  // YouTube SPA navigations rebuild the player without a full document reload.
  document.addEventListener("yt-navigate-finish", () => captions.start());
  window.addEventListener("yt-navigate-finish", () => captions.start());
}
