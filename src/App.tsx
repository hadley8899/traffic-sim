import { useEffect, useRef, useState } from "react";
import { Game } from "./app/game";
import { listen } from "./app/input";
import { BoomOver, PerkChoice } from "./ui/BoomTown";
import { Verdict } from "./ui/Challenges";
import { Help, Maps, Result } from "./ui/Dialogs";
import { Drive, RideOver, TaxiOver } from "./ui/Drive";
import { Inspector } from "./ui/Inspector";
import { Play } from "./ui/Play";
import { Stats } from "./ui/Stats";
import { Toolbar } from "./ui/Toolbar";
import { TopBar } from "./ui/TopBar";
import { GameContext, useGame } from "./ui/useGame";

export function App({ game }: { game: Game }) {
  return (
    <GameContext.Provider value={game}>
      <Table />
    </GameContext.Provider>
  );
}

const SEEN = "traffic.seen";

function Table() {
  const game = useGame();
  const canvas = useRef<HTMLCanvasElement>(null);
  const [open, setOpen] = useState<"maps" | "help" | "play" | null>(null);
  const [tip, setTip] = useState(() => {
    try {
      return !localStorage.getItem(SEEN);
    } catch {
      return true;
    }
  });
  useEffect(() => {
    const stopDrawing = game.attach(canvas.current!);
    const stopListening = listen(canvas.current!, game);
    return () => {
      stopListening();
      stopDrawing();
    };
  }, [game]);
  const seen = () => {
    setTip(false);
    try {
      localStorage.setItem(SEEN, "1");
    } catch {
      // Private browsing: it will just show again.
    }
  };
  const empty = game.map.roads.length === 0;
  return (
    <main className={game.dark > 0.5 ? "play night" : "play"}>
      <canvas ref={canvas} aria-label="The map. Use the toolbar to draw roads." />
      {!game.ride && <TopBar onMaps={() => setOpen("maps")} onPlay={() => setOpen("play")} onHelp={() => setOpen("help")} />}
      <Drive />
      <Stats />
      <Inspector />
      {empty && !game.start && !game.boom && (
        <div className="empty">
          <h1>An empty field</h1>
          <p>Click to start your first road, then click where it should end.</p>
        </div>
      )}
      {tip && !empty && !game.chosen && !game.blame && !game.rules && !game.boom && !game.ride && game.tool === "select" && (
        <div className="card tip">
          <p>
            <b>These roads are yours.</b> Click a junction to change it, choose Road to draw somewhere new, or press Play for Boom Town, a taxi to drive and more.
          </p>
          <div>
            <button className="button main" onClick={seen}>
              Got it
            </button>
            <button className="button" onClick={() => { seen(); setOpen("play"); }}>
              Play
            </button>
          </div>
        </div>
      )}
      <Toolbar />
      <div className="toast" role="status" data-on={!!(game.message || game.unsaved)}>
        {game.message || (game.unsaved ? "Your browser is not saving this map. Copy a link to keep it." : "")}
      </div>
      {open === "maps" && <Maps onClose={() => setOpen(null)} />}
      {open === "help" && <Help onClose={() => setOpen(null)} />}
      {open === "play" && <Play onClose={() => setOpen(null)} />}
      <Result />
      <Verdict onList={() => setOpen("play")} />
      <RideOver />
      <TaxiOver />
      <PerkChoice />
      <BoomOver />
    </main>
  );
}
