import { createRoot } from "react-dom/client";
import { App } from "./App";
import { Game } from "./app/game";
import { fromLink } from "./model/storage";
import "./styles.css";

async function start(): Promise<void> {
  const code = /^#m=(.+)$/.exec(location.hash)?.[1];
  const shared = code ? await fromLink(code) : null;
  // Take the map out of the address, so a refresh does not undo later changes.
  if (code) history.replaceState(null, "", location.pathname + location.search);
  const game = new Game(shared);
  createRoot(document.getElementById("root")!).render(<App game={game} />);
  if (code && !shared) game.say("That link does not hold a map that works.");
  if (import.meta.env.DEV) Object.assign(window, { game });
}

void start();
