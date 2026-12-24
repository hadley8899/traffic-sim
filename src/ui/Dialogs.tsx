import { Shuffle, Trash2, X } from "lucide-react";
import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { curvePts } from "../model/geometry";
import { PRESETS, surprise } from "../model/presets";
import { forget, listSaves } from "../model/storage";
import { ROAD_TYPES, roadHalfWidth, type MapDoc } from "../model/types";
import { useGame } from "./useGame";

/** `must` leaves out the ways to close it, for a choice that has to be made. */
export function Dialog({ title, onClose, must = false, children }: { title: string; onClose: () => void; must?: boolean; children: ReactNode }) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const d = ref.current!;
    d.showModal();
    return () => d.close();
  }, []);
  return (
    <dialog ref={ref} aria-label={title} onCancel={(e) => { e.preventDefault(); onClose(); }} onClick={(e) => e.target === ref.current && onClose()}>
      <div className="sheet">
        <header>
          <h2>{title}</h2>
          {!must && (
            <button className="icon" aria-label="Close" onClick={onClose}>
              <X size={20} />
            </button>
          )}
        </header>
        {children}
      </div>
    </dialog>
  );
}

/** A small drawing of a map. */
export function Thumb({ map }: { map: MapDoc }) {
  const roads = useMemo(() => {
    const at = new Map(map.nodes.map((n) => [n.id, n]));
    return map.roads.map((r) => ({ r, d: curvePts(at.get(r.a)!, at.get(r.b)!, r.c).map((p, i) => `${i ? "L" : "M"}${p.x.toFixed(0)} ${p.y.toFixed(0)}`).join("") }));
  }, [map]);
  const xs = map.nodes.map((n) => n.x);
  const ys = map.nodes.map((n) => n.y);
  const box = map.nodes.length ? [Math.min(...xs) - 30, Math.min(...ys) - 30, Math.max(...xs) - Math.min(...xs) + 60, Math.max(...ys) - Math.min(...ys) + 60] : [0, 0, 100, 60];
  return (
    <svg viewBox={box.join(" ")} aria-hidden>
      {map.rivers?.map((r, i) => (
        <path key={`w${i}`} d={r.pts.map((p, k) => `${k ? "L" : "M"}${p.x} ${p.y}`).join("")} fill="none" stroke="#5a9bbb" strokeWidth={r.width} strokeLinejoin="round" />
      ))}
      {[...roads].sort((p, q) => Number(!!p.r.bridge) - Number(!!q.r.bridge)).map(({ r, d }) => (
        <path key={r.id} d={d} fill="none" stroke={r.type === "rail" ? "#8a7660" : "#3f444c"} strokeDasharray={r.type === "rail" ? "9 5" : undefined} strokeWidth={roadHalfWidth(ROAD_TYPES[r.type]) * 2.4} strokeLinecap={r.type === "rail" ? "butt" : "round"} />
      ))}
      {map.nodes.filter((n) => n.control === "roundabout").map((n) => (
        <circle key={n.id} cx={n.x} cy={n.y} r={(n.radius ?? 16) + 2} fill="#7fa35c" stroke="#3f444c" strokeWidth="13" />
      ))}
    </svg>
  );
}

export function Maps({ onClose }: { onClose: () => void }) {
  const game = useGame();
  const [saves, setSaves] = useState(listSaves);
  const [sure, setSure] = useState<string | null>(null);
  const presets = useMemo(() => PRESETS.map((p) => ({ ...p, map: p.make() })), []);
  const open = (m: MapDoc) => {
    game.swapFor(structuredClone(m));
    onClose();
  };
  return (
    <Dialog title="Maps" onClose={onClose}>
      {saves.length > 0 && (
        <>
          <h3>Your maps</h3>
          <ul className="maps">
            {saves.map((m) => (
              <li key={m.name}>
                <button onClick={() => open(m)}>
                  <Thumb map={m} />
                  <b>{m.name}</b>
                </button>
                <button
                  className={sure === m.name ? "bin sure" : "bin"}
                  aria-label={`Delete ${m.name}`}
                  onClick={() => {
                    if (sure !== m.name) return setSure(m.name);
                    forget(m.name);
                    setSaves(listSaves());
                  }}
                >
                  <Trash2 size={15} /> {sure === m.name && "Delete for good?"}
                </button>
              </li>
            ))}
          </ul>
        </>
      )}
      <h3>Start from</h3>
      <p>If you have changed the map you have now, it is kept under Your maps.</p>
      <button className="button" onClick={() => open(surprise((Math.random() * 1e9) | 0))}>
        <Shuffle size={16} /> Surprise me with a new town
      </button>
      <ul className="maps">
        {presets.map((p) => (
          <li key={p.id}>
            <button onClick={() => open(p.map)}>
              <Thumb map={p.map} />
              <b>{p.name}</b>
              <span>{p.about}</span>
            </button>
          </li>
        ))}
      </ul>
    </Dialog>
  );
}

export function Help({ onClose }: { onClose: () => void }) {
  return (
    <Dialog title="How to play" onClose={onClose}>
      <ol className="how">
        <li>
          <b>Draw roads.</b> Choose Road, then click where it starts and where it ends. Cross another road and you get a junction.
        </li>
        <li>
          <b>Traffic comes from every loose end.</b> Click a road sign to say how many cars come in and where they go.
        </li>
        <li>
          <b>Fix the jams.</b> Click a junction to try lights, a roundabout or giving way. Click any road to change it.
        </li>
        <li>
          <b>Run buses and trams.</b> Choose Lines, click a road end, then some streets for stops, then another road end. People near the stops take it instead of driving.
        </li>
        <li>
          <b>Ask why.</b> Click a car that is standing still, then Why is it stuck? The cone at the top finds the worst jam on the map.
        </li>
        <li>
          <b>See how good it is.</b> The rush hour test turns the traffic up until your roads cannot cope.
        </li>
        <li>
          <b>Then press Play.</b> Boom Town keeps growing until your roads give in, the taxi puts you against the clock, and challenges give you a problem and a budget.
        </li>
      </ol>
      <p>Drag an empty spot to move around, and scroll or pinch to zoom. Click any car to see where it is going. To move a junction, click it, then drag it.</p>
      <h3>More to try</h3>
      <ul className="how">
        <li>
          <b>Drive.</b> Click a car and choose Drive it. Up goes, down brakes, left and right change lane and signal for the next turn. Watch the lights: twelve points and you lose your licence.
        </li>
        <li>
          <b>Cause chaos.</b> Choose Chaos and click the map to send in cows, a UFO, a tornado, a meteor or something bigger. Any car that gets carried off is put back.
        </li>
        <li>
          <b>Ready made.</b> Choose Add to drop in a whole motorway junction, a magic roundabout or a pedestrian crossing.
        </li>
        <li>
          <b>Railways.</b> Draw one over a road for a level crossing, or put either on a bridge.
        </li>
        <li>
          <b>Lane arrows.</b> Click a junction to choose where each lane may go, or to ban a turn.
        </li>
        <li>
          <b>Weather and time.</b> The sun button brings rain, snow, night and real rush hours. For a road end, choose Homes or Work to set who travels when.
        </li>
      </ul>
      <h3>Keys</h3>
      <dl className="keys">
        {[
          ["V", "Select"], ["R", "Draw roads"], ["B", "Bulldoze"], ["A", "Add something ready made"], ["[ and ]", "Turn it"], ["X", "Chaos"], ["C", "Curved road"], ["G", "Bridge"], ["Space or P", "Pause"], ["1, 2, 3", "Speed"],
          ["H", "Show slow traffic"], ["J", "Find the worst jam"], ["L", "Draw a bus or tram line"], ["N", "Night"], ["F", "Whole map"], ["Ctrl+Z", "Undo"], ["Delete", "Remove what is chosen"], ["Esc", "Stop or deselect"],
        ].map(([k, what]) => (
          <div key={k}>
            <dt>
              <kbd>{k}</kbd>
            </dt>
            <dd>{what}</dd>
          </div>
        ))}
      </dl>
      <p className="made">
        <a href="https://rh-development.co.uk" target="_blank" rel="noopener">
          Made by RH Development
        </a>
      </p>
    </Dialog>
  );
}

export function Result() {
  const game = useGame();
  const r = game.result;
  if (!r) return null;
  const close = () => game.set({ result: null });
  return (
    <Dialog title={r.record ? "New best!" : "Your roads gave in"} onClose={close}>
      <div className="result">
        <b>{r.perMinute}</b>
        <span>trips a minute at their busiest</span>
      </div>
      <p>
        They coped until traffic reached {Math.round(r.level * 100)}% of normal.{" "}
        {r.record ? "Change something and see if you can beat it." : "Find the worst queue, fix it and try again."}
      </p>
      <button className="button main" onClick={close}>
        Back to the map
      </button>
    </Dialog>
  );
}
