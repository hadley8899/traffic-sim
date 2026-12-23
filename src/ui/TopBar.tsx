import { CircleHelp, FolderOpen, Link2, Maximize, Moon, Redo2, Save, Sun, Thermometer, Undo2 } from "lucide-react";
import { keep, toLink } from "../model/storage";
import { useGame } from "./useGame";

export function TopBar({ onMaps, onHelp }: { onMaps: () => void; onHelp: () => void }) {
  const game = useGame();
  const share = async () => {
    const url = `${location.origin}${location.pathname}#m=${await toLink(game.map)}`;
    try {
      await navigator.clipboard.writeText(url);
      game.say("Link copied. Anyone who opens it gets this map.");
    } catch {
      window.prompt("Copy this link:", url);
    }
  };
  return (
    <header className="top">
      <div className="card sign">
        <label>
          <span className="hidden">Name of this map</span>
          <input type="text" value={game.map.name} maxLength={60} onChange={(e) => game.rename(e.target.value)} size={Math.max(8, Math.min(24, game.map.name.length))} />
        </label>
      </div>
      <div className="card group">
        <button className="icon wide" onClick={onMaps}>
          <FolderOpen size={18} /> Maps
        </button>
        <button className="icon" aria-label="Save" title="Save this map" onClick={() => game.say(keep(game.map) ? `Saved “${game.map.name}”. Find it under Maps.` : "Your browser would not save it. Copy a link instead.")}>
          <Save size={18} />
        </button>
        <button className="icon" aria-label="Copy a link to this map" title="Copy a link to this map" onClick={() => void share()}>
          <Link2 size={18} />
        </button>
      </div>
      <div className="card group">
        <button className="icon" aria-label="Undo" title="Undo (Ctrl+Z)" disabled={!game.canUndo} onClick={() => game.undo()}>
          <Undo2 size={18} />
        </button>
        <button className="icon" aria-label="Redo" title="Redo (Ctrl+Y)" disabled={!game.canRedo} onClick={() => game.redo()}>
          <Redo2 size={18} />
        </button>
      </div>
      <div className="card group">
        <button className="icon" aria-label="Show where traffic is slow" title="Show where traffic is slow (H)" aria-pressed={game.heat} onClick={() => game.set({ heat: !game.heat })}>
          <Thermometer size={18} />
        </button>
        <button className="icon" aria-label="Night" title="Day or night (N)" aria-pressed={game.night} onClick={() => game.set({ night: !game.night })}>
          {game.night ? <Sun size={18} /> : <Moon size={18} />}
        </button>
        <button className="icon" aria-label="Show the whole map" title="Show the whole map (F)" onClick={() => game.fit()}>
          <Maximize size={18} />
        </button>
        <button className="icon" aria-label="Help" title="Help" onClick={onHelp}>
          <CircleHelp size={18} />
        </button>
      </div>
    </header>
  );
}
