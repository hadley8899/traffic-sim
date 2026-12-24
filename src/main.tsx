import { createRoot } from "react-dom/client";
import { App } from "./App";
import { Game } from "./app/game";
import { fromLink } from "./model/storage";
import type { MapDoc } from "./model/types";
import { today } from "./sim/boom";
import "./styles.css";

/** Reads a map from the address, and takes it out again so a refresh does not undo later changes. */
async function fromAddress(): Promise<{ code: boolean; shared: MapDoc | null }> {
  const code = /^#m=(.+)$/.exec(location.hash)?.[1];
  if (!code) return { code: false, shared: null };
  const shared = await fromLink(code);
  history.replaceState(null, "", location.pathname + location.search);
  return { code: true, shared };
}

/** From a friend's result: straight into the town of the day, or back to it if it has been started. */
function daily(game: Game): void {
  history.replaceState(null, "", location.pathname + location.search);
  if (game.savedBoom()?.boom.daily === today()) game.resumeBoom();
  else game.startBoom(true);
}

const BAD = "That link does not hold a map that works.";

async function start(): Promise<void> {
  const { code, shared } = await fromAddress();
  const game = new Game(shared);
  createRoot(document.getElementById("root")!).render(<App game={game} />);
  if (code && !shared) game.say(BAD);
  if (location.hash === "#daily") daily(game);
  // A link pasted into a page that is already open.
  window.addEventListener("hashchange", async () => {
    if (location.hash === "#daily") return daily(game);
    const link = await fromAddress();
    if (link.shared) game.swapFor(link.shared, true);
    else if (link.code) game.say(BAD);
  });
  if (import.meta.env.DEV) Object.assign(window, { game });
}

void start();
