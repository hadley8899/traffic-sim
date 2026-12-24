import { RotateCcw } from "lucide-react";
import { useEffect } from "react";
import { wrap } from "../model/geometry";
import { nodeOf } from "../model/edit";
import type { Junction } from "../net/network";
import { useGame } from "./useGame";

const COMPASS = ["East", "South east", "South", "South west", "West", "North west", "North", "North east"];
const facing = (angle: number) => COMPASS[((Math.round((angle * 4) / Math.PI) % 8) + 8) % 8];

/** Which way each lane may go. */
export function Lanes({ j }: { j: Junction }) {
  const game = useGame();
  const n = nodeOf(game.map, j.node.id);
  const ways = j.arms.filter((a) => a.in);
  const arm = ways.find((a) => a.road.id === game.arm);
  useEffect(() => () => void (game.arm = null), [game]);
  if (!ways.length) return null;
  const pick = (id: number | null) => game.set({ arm: id });
  const set = n.lanes && Object.keys(n.lanes).length > 0;
  return (
    <details className="lanes" onToggle={(e) => pick(e.currentTarget.open ? ways[0].road.id : null)}>
      <summary>Lane arrows{set && <small> (set by you)</small>}</summary>
      <p>Traffic coming from the:</p>
      <div className="from" role="group" aria-label="Road">
        {ways.map((a) => (
          <button key={a.road.id} aria-pressed={a === arm} onClick={() => pick(a.road.id)}>
            {facing(a.angle)}
          </button>
        ))}
      </div>
      {arm && <Arrows key={arm.road.id} j={j} from={arm.road.id} />}
      {set && (
        <button className="button" onClick={() => game.setNode(n.id, { lanes: undefined }, "")}>
          <RotateCcw size={16} /> Back to automatic
        </button>
      )}
    </details>
  );
}

function Arrows({ j, from }: { j: Junction; from: number }) {
  const game = useGame();
  const arm = j.arms.find((a) => a.road.id === from)!;
  const n = nodeOf(game.map, j.node.id);
  const heading = arm.angle + Math.PI;
  // Exits from left to right, as the driver sees them.
  const exits = j.arms.filter((a) => a.out && a !== arm).map((a) => ({ id: a.road.id, turn: wrap(a.angle - heading), name: facing(a.angle) })).sort((a, b) => a.turn - b.turn);
  const lanes = arm.in!.lanes.map((l) => [...new Set(l.outs.map((o) => o.to!.link!.road.id))]);
  const missing = exits.filter((e) => !lanes.some((l) => l.includes(e.id)));
  const toggle = (lane: number, exit: number) => {
    const now = lanes.map((l) => [...l]);
    if (now[lane].includes(exit)) {
      if (now[lane].length === 1) return game.say("Every lane has to go somewhere.");
      now[lane] = now[lane].filter((e) => e !== exit);
    } else now[lane].push(exit);
    game.setNode(n.id, { lanes: { ...n.lanes, [from]: now } }, "");
  };
  return (
    <>
      <div className="arrows">
        {lanes.map((l, i) => (
          <div key={i} role="group" aria-label={lanes.length > 1 ? `Lane ${i + 1} from the left` : "The only lane"}>
            {exits.map((e) => (
              <button key={e.id} aria-pressed={l.includes(e.id)} aria-label={`To the ${e.name}`} title={`To the ${e.name}`} onClick={() => toggle(i, e.id)}>
                <svg viewBox="-12 -12 24 24" width="24" height="24" fill="none" stroke="currentColor" strokeWidth="2.6" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
                  <path d="M0 10V2" />
                  <g transform={`translate(0 2) rotate(${(e.turn * 180) / Math.PI})`}>
                    <path d="M0 0V-10M-4 -6.5 0 -10.5 4 -6.5" />
                  </g>
                </svg>
              </button>
            ))}
          </div>
        ))}
      </div>
      <p>{missing.length ? `No turning to the ${missing.map((e) => e.name.toLowerCase()).join(" or the ")}. Traffic finds another way.` : "Lanes are shown left to right. Take a direction off every lane to ban that turn."}</p>
    </>
  );
}
