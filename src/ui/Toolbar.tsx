import { Construction, MousePointer2, Pause, Play, Spline, Trash2, Waypoints } from "lucide-react";
import { ROAD_TYPES, type RoadTypeId } from "../model/types";
import { RoadIcon } from "./RoadIcon";
import { useGame } from "./useGame";

/** A bridge over a road, seen from the side. lucide has nothing close. */
const BridgeIcon = () => (
  <svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden>
    <path d="M2 9h20M5 9v9M19 9v9M5 17c1-7 13-7 14 0" />
  </svg>
);

export function Toolbar() {
  const game = useGame();
  const { tool, speed, paused } = game;
  return (
    <div className="dock">
      {tool === "road" && (
        <div className="card roads" role="group" aria-label="Kind of road">
          <div className="road-types">
            {(Object.keys(ROAD_TYPES) as RoadTypeId[]).map((id) => (
              <button key={id} aria-pressed={game.roadType === id} onClick={() => game.set({ roadType: id })} title={ROAD_TYPES[id].about}>
                <RoadIcon type={id} />
                {ROAD_TYPES[id].name}
              </button>
            ))}
          </div>
          <div className="road-options">
            <button aria-pressed={game.curved} onClick={() => { game.bend = null; game.set({ curved: !game.curved }); }} title="Curved road (C)">
              <Spline size={18} /> Curved
            </button>
            <button aria-pressed={game.bridge} onClick={() => game.set({ bridge: !game.bridge })} title="Bridge: crosses other roads without joining them (G)">
              <BridgeIcon /> Bridge
            </button>
            <p>
              {!game.start
                ? "Click where the road starts."
                : game.curved && !game.bend
                  ? "Click where it should bend towards."
                  : "Click where it ends. Esc to stop."}
            </p>
          </div>
        </div>
      )}
      <div className="card tools">
        <div role="group" aria-label="Tools">
          <button className="tool" aria-pressed={tool === "select"} onClick={() => game.setTool("select")} title="Select and move (V)">
            <MousePointer2 size={20} /> Select
          </button>
          <button className="tool" aria-pressed={tool === "road"} onClick={() => game.setTool("road")} title="Draw roads (R)">
            <Waypoints size={20} /> Road
          </button>
          <button className="tool danger" aria-pressed={tool === "bulldoze"} onClick={() => game.setTool("bulldoze")} title="Bulldoze (B)">
            {tool === "bulldoze" ? <Construction size={20} /> : <Trash2 size={20} />} Bulldoze
          </button>
        </div>
        <i className="rule" />
        <div role="group" aria-label="Speed" className="speeds">
          <button className="tool" aria-pressed={paused} onClick={() => game.set({ paused: !paused })} title="Pause (P)">
            {paused ? <Play size={20} /> : <Pause size={20} />} {paused ? "Play" : "Pause"}
          </button>
          {[1, 2, 4].map((n) => (
            <button key={n} className="speed" aria-pressed={!paused && speed === n} aria-label={`${n} times speed`} onClick={() => game.set({ speed: n, paused: false })}>
              {n}×
            </button>
          ))}
        </div>
      </div>
    </div>
  );
}
