import { BusFront, CirclePlus, Construction, Flame, Footprints, Orbit, Tornado, MousePointer2, Pause, Play, RotateCw, Spline, TramFront, Trash2, TriangleAlert, Waypoints } from "lucide-react";
import { CROSSING } from "../app/game";
import { pounds } from "../model/cost";
import { stampLines, STAMPS, type Stamp } from "../model/stamps";
import type { Trouble } from "../sim/mischief";
import { ROAD_TYPES, roadHalfWidth, type RoadTypeId } from "../model/types";
import { RoadIcon } from "./RoadIcon";
import { lineColour, lineName } from "../sim/transit";
import { Choice } from "./bits";
import { useGame, useTicking } from "./useGame";
import type { ReactNode } from "react";

/** A bridge over a road, seen from the side. lucide has nothing close. */
const BridgeIcon = () => (
  <svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden>
    <path d="M2 9h20M5 9v9M19 9v9M5 17c1-7 13-7 14 0" />
  </svg>
);

const CowIcon = () => (
  <svg viewBox="0 0 24 24" width="26" height="26" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
    <path d="M7 8C4 8 3 6 3 5M17 8c3 0 4-2 4-3M7 8c0-2 10-2 10 0v6c0 6-10 6-10 0zM9 10v.5M15 10v.5M9 17h6" />
  </svg>
);

const PIC = { width: 46, height: 34 };

/** A small drawing of a ready-made junction. */
function StampIcon({ s }: { s: Stamp }) {
  const lines = stampLines(s, { x: 0, y: 0 }, 0);
  const size = Math.max(...lines.flatMap((l) => l.pts.flatMap((p) => [Math.abs(p.x) * 0.74, Math.abs(p.y)]))) * 1.02;
  return (
    <svg viewBox={`${-size * 1.35} ${-size} ${size * 2.7} ${size * 2}`} {...PIC} aria-hidden>
      {lines.map((l, i) => (
        <path key={i} d={l.pts.map((p, k) => `${k ? "L" : "M"}${p.x.toFixed(1)} ${p.y.toFixed(1)}`).join("")} fill="none" stroke="#4b4f57" strokeWidth={Math.max(roadHalfWidth(ROAD_TYPES[l.type]) * 2, size / 13)} />
      ))}
      {s.nodes.filter((n) => n.change.control === "roundabout").map((n, i) => (
        <circle key={i} cx={n.p.x} cy={n.p.y} r={n.change.radius} fill="#87aa62" stroke="#4b4f57" strokeWidth={size / 9} />
      ))}
      {s.id === "lights" && ["#ff4438", "#ffb01f", "#2fd16a"].map((c, i) => <circle key={c} cx={0} cy={(i - 1) * 13} r="5.5" fill={c} />)}
    </svg>
  );
}

const ZebraIcon = () => (
  <svg viewBox="-23 -17 46 34" {...PIC} aria-hidden>
    <rect x="-23" y="-9" width="46" height="18" fill="#4b4f57" />
    {[-7, -3.5, 0, 3.5, 7].map((y) => (
      <rect key={y} x="-5" y={y - 1} width="10" height="2" fill="#fff" />
    ))}
  </svg>
);

const TROUBLES: { id: Trouble; name: string; icon: ReactNode; about: string }[] = [
  { id: "cows", name: "Cows", icon: <CowIcon />, about: "Click a road. Everybody waits for them." },
  { id: "ufo", name: "UFO", icon: <Orbit size={26} />, about: "Borrows a car, and puts it back somewhere else." },
  { id: "tornado", name: "Tornado", icon: <Tornado size={26} />, about: "It likes traffic." },
  { id: "meteor", name: "Meteor", icon: <Flame size={26} />, about: "Leaves a hole that takes a while to mend." },
  { id: "rex", name: "Big Dave", icon: <Footprints size={26} />, about: "Mind his feet." },
];

export function Toolbar() {
  const game = useGame();
  useTicking(game.boom ? 400 : 60000);
  const { tool, speed, paused } = game;
  if (game.ride || game.trial) return null;
  const left = game.boom ? Math.floor(game.boom.money) : game.rules ? game.rules.challenge.money - game.rules.cost(game.map) : 0;
  const purse = (game.rules || game.boom) && <b className={left < 0 ? "purse over" : "purse"}>{left < 0 ? `${pounds(-left)} over` : `${pounds(left)} left`}</b>;
  return (
    <div className="dock">
      {tool === "stamp" && (
        <div className="card roads" role="group" aria-label="Ready-made junctions">
          <div className="road-types">
            {STAMPS.map((s) => (
              <button key={s.id} aria-pressed={game.stamp === s.id} onClick={() => game.set({ stamp: s.id })} title={s.about}>
                <StampIcon s={s} />
                {s.name}
              </button>
            ))}
            <button aria-pressed={game.stamp === CROSSING} onClick={() => game.set({ stamp: CROSSING })} title="People cross here, and traffic stops for them">
              <ZebraIcon />
              Pedestrian crossing
            </button>
          </div>
          <div className="road-options">
            {game.stamp !== CROSSING && (
              <button onClick={() => game.turnStamp()} title="Turn it ([ and ])">
                <RotateCw size={18} /> Turn
              </button>
            )}
            {purse}
            <p>{game.stamp === CROSSING ? "Click a street or an avenue." : "Click where it goes. It joins roads it touches."}</p>
          </div>
        </div>
      )}
      {tool === "line" && (
        <div className="card roads lines" role="group" aria-label="Bus and tram lines">
          <div className="road-options">
            <Choice label="New line" value={game.lineKind} onChange={(lineKind) => game.set({ lineKind })} options={[{ id: "bus", name: "Bus", icon: <BusFront size={17} /> }, { id: "tram", name: "Tram", icon: <TramFront size={17} /> }]} />
            {purse}
            <p>
              {game.stops.length
                ? "Click streets to add stops, then a road end to finish. Esc to stop."
                : game.lineKind === "bus"
                  ? "Click a road end to start a line. People near its stops leave the car at home."
                  : "Click a road end to start a line. Trams cost more, carry more, and lights turn green for them."}
            </p>
          </div>
          {!!game.map.lines?.length && (
            <div className="line-list">
              {game.map.lines.map((l, _, all) => (
                <button key={l.id} aria-pressed={game.chosen?.kind === "line" && game.chosen.id === l.id} onClick={() => game.choose({ kind: "line", id: l.id })}>
                  <i style={{ background: lineColour(l, all) }} /> {lineName(l, all)}
                  {game.lineOf(l.id)?.problem && <TriangleAlert size={15} aria-label="Not running" />}
                </button>
              ))}
            </div>
          )}
        </div>
      )}
      {tool === "chaos" && (
        <div className="card roads chaos" role="group" aria-label="Trouble to cause">
          <div className="road-types">
            {TROUBLES.map((t) => (
              <button key={t.id} aria-pressed={game.trouble === t.id} onClick={() => game.set({ trouble: t.id })}>
                {t.icon}
                {t.name}
              </button>
            ))}
          </div>
          <div className="road-options">
            <p>{TROUBLES.find((t) => t.id === game.trouble)!.about}</p>
          </div>
        </div>
      )}
      {tool === "road" && (
        <div className="card roads" role="group" aria-label="Kind of road">
          <div className="road-types">
            {(Object.keys(ROAD_TYPES) as RoadTypeId[]).filter((id) => id !== "rail" || !game.boom).map((id) => (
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
            {purse}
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
          <button className="tool" aria-pressed={tool === "stamp"} onClick={() => game.setTool("stamp")} title="Ready-made junctions and crossings (A)">
            <CirclePlus size={20} /> Add
          </button>
          {!game.rules && (
            <button className="tool" aria-pressed={tool === "line"} onClick={() => game.setTool("line")} title="Bus and tram lines (L)">
              <BusFront size={20} /> Lines
            </button>
          )}
          <button className="tool danger" aria-pressed={tool === "bulldoze"} onClick={() => game.setTool("bulldoze")} title="Bulldoze (B)">
            {tool === "bulldoze" ? <Construction size={20} /> : <Trash2 size={20} />} Bulldoze
          </button>
          {!game.rules && !game.boom && (
            <button className="tool" aria-pressed={tool === "chaos"} onClick={() => game.setTool(tool === "chaos" ? "select" : "chaos")} title="Cause some trouble (X)">
              <Tornado size={20} /> Chaos
            </button>
          )}
        </div>
        <i className="rule" />
        <div role="group" aria-label="Speed" className="speeds">
          <button className="tool" aria-pressed={paused} onClick={() => game.set({ paused: !paused })} title="Pause (P)">
            {paused ? <Play size={20} /> : <Pause size={20} />} {paused ? "Play" : "Pause"}
          </button>
          {/* On a phone there is only room for one button, which steps through them. */}
          <button className="speed cycle" aria-label={`Speed: ${speed} times. Change it`} onClick={() => game.set({ speed: speed === 4 ? 1 : speed * 2, paused: false })}>
            {speed}×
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
