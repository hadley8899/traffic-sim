import { createContext, useContext, useEffect, useState, useSyncExternalStore } from "react";
import type { Game } from "../app/game";

export const GameContext = createContext<Game | null>(null);

/** The game, re-rendering whenever something the player can see changes. */
export function useGame(): Game {
  const game = useContext(GameContext)!;
  useSyncExternalStore(game.subscribe, game.getVersion);
  return game;
}

/** Re-renders a few times a second, for live numbers. */
export function useTicking(every = 400): void {
  const [, set] = useState(0);
  useEffect(() => {
    const id = setInterval(() => set((n) => n + 1), every);
    return () => clearInterval(id);
  }, [every]);
}
