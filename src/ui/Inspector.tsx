import { ArrowLeftRight, CircleDot, Construction, Crosshair, RefreshCw, Trash2, TrafficCone, TriangleAlert, X } from "lucide-react";
import type { ReactNode } from "react";
import { nodeOf, roadOf } from "../model/edit";
import { ROAD_TYPES, type Control, type NodeDoc, type RoadTypeId } from "../model/types";
import { useGame, useTicking } from "./useGame";
import { Choice, Slider, Switch } from "./bits";
import { RoadIcon } from "./RoadIcon";

function Panel({ title, children }: { title: string; children: ReactNode }) {
  const game = useGame();
  return (
    <section className="card inspector" aria-label={title}>
      <header>
        <h2>{title}</h2>
        <button className="icon" aria-label="Close" onClick={() => game.choose(null)}>
          <X size={18} />
        </button>
      </header>
      <div className="body">{children}</div>
    </section>
  );
}

export function Inspector() {
  const game = useGame();
  const { chosen } = game;
  if (!chosen) return null;
  if (chosen.kind === "car") return <CarPanel />;
  if (chosen.kind === "road") return <RoadPanel key={chosen.id} id={chosen.id} />;
  const j = game.net.junctions.get(chosen.id);
  if (!j) return null;
  return j.arms.length === 1 ? <GatePanel key={chosen.id} id={chosen.id} /> : <JunctionPanel key={chosen.id} id={chosen.id} />;
}

function JunctionPanel({ id }: { id: number }) {
  const game = useGame();
  useTicking(600);
  const n = nodeOf(game.map, id);
  const j = game.net.junctions.get(id)!;
  const bin = (
    <button className="button danger" onClick={() => game.remove({ kind: "node", id })}>
      <Trash2 size={16} /> Remove {j.arms.length > 2 ? "junction and its roads" : "both roads"}
    </button>
  );
  if (j.arms.length === 2)
    return (
      <Panel title="Join">
        <p>Two roads meet here. Drag it to move them, or draw a third road to it to make a junction.</p>
        {bin}
      </Panel>
    );
  const queue = j.arms.reduce((sum, a) => sum + (a.in?.lanes.reduce((k, l) => k + l.cars.filter((c) => c.v < 1.5 && l.len - c.s < 90).length, 0) ?? 0), 0);
  const control: Control = n.control ?? "priority";
  return (
    <Panel title={`Junction of ${j.arms.length} roads`}>
      <Choice<Control>
        label="How it works"
        value={control}
        options={[
          { id: "priority", name: "Give way", icon: <TriangleAlert size={18} /> },
          { id: "signals", name: "Lights", icon: <LightsIcon /> },
          { id: "roundabout", name: "Roundabout", icon: <CircleDot size={18} /> },
        ]}
        onChange={(v) => game.setNode(id, { control: v }, "control")}
      />
      {control === "priority" && (
        <>
          <p>The bigger, straighter road goes first. The others give way.</p>
          <button className="button" onClick={() => game.setNode(id, { swap: (n.swap ?? 0) + 1 }, "swap")}>
            <RefreshCw size={16} /> Change which road goes first
          </button>
        </>
      )}
      {control === "signals" && (
        <>
          <Slider label="Green light" value={n.green ?? 14} min={5} max={60} show={`${n.green ?? 14}s`} onChange={(v) => game.setNode(id, { green: v }, "green", false)} />
          <Switch label="React to traffic" hint="Skips roads with nobody waiting" on={n.smart ?? true} onChange={(v) => game.setNode(id, { smart: v }, "smart", false)} />
          <Switch label="One road at a time" hint="No waiting to turn right, but more red lights" on={n.solo ?? false} onChange={(v) => game.setNode(id, { solo: v }, "solo")} />
        </>
      )}
      {control === "roundabout" && j.ring && (
        <>
          <Slider label="Size" value={Math.round(j.ring.r * 2)} min={j.ring.lanes > 1 ? 28 : 18} max={120} step={2} show={`${Math.round(j.ring.r * 2)} m across`} onChange={(v) => game.setNode(id, { radius: v / 2 }, "radius")} />
          <p>{j.ring.lanes > 1 ? "Two lanes, because one of its roads has two." : "One lane. Bigger roads get two."}</p>
        </>
      )}
      <p className="live">
        <b>{queue}</b> {queue === 1 ? "car" : "cars"} queuing here now
      </p>
      {bin}
    </Panel>
  );
}

const LightsIcon = () => (
  <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden>
    <rect x="7" y="2" width="10" height="20" rx="3" />
    <circle cx="12" cy="7" r="1.4" />
    <circle cx="12" cy="12" r="1.4" />
    <circle cx="12" cy="17" r="1.4" />
  </svg>
);

function GatePanel({ id }: { id: number }) {
  const game = useGame();
  useTicking(600);
  const n = nodeOf(game.map, id);
  const state = game.sim.gates.find((g) => g.gate.node.id === id);
  if (!state) return null;
  const { gate } = state;
  const set = (change: Partial<NodeDoc>, key: string) => game.setNode(id, change, key, false);
  const others = game.sim.gates.filter((g) => g.gate.node.id !== id && g.gate.exit);
  const rate = n.inflow ?? gate.type.inflow;
  const total = others.reduce((sum, g) => sum + (n.to?.[g.gate.node.id] ?? 0), 0);
  return (
    <Panel title={gate.enter ? "Traffic comes in here" : "Traffic leaves here"}>
      <label className="field">
        Name
        <input type="text" value={n.name ?? ""} placeholder={game.gateName(id)} maxLength={40} onChange={(e) => set({ name: e.target.value }, "name")} />
      </label>
      {state.cutOff && <p className="warn">Cars cannot get anywhere from here. Join it up to another road end.</p>}
      {gate.enter && <Slider label="Cars coming in" value={rate} min={0} max={80} show={`${rate} a minute`} onChange={(v) => set({ inflow: v }, "inflow")} />}
      {gate.exit && <Slider label="How popular it is" value={n.pull ?? 1} min={0} max={5} step={0.25} show={popularity(n.pull ?? 1)} onChange={(v) => set({ pull: v }, "pull")} />}
      {gate.enter && others.length > 1 && (
        <>
          <Switch
            label="Choose where they go"
            hint={n.to ? undefined : "Otherwise busy, popular places get more"}
            on={!!n.to}
            onChange={(on) => set({ to: on ? Object.fromEntries(others.map((g) => [g.gate.node.id, 5])) : undefined }, "to")}
          />
          {n.to &&
            others.map((g) => {
              const share = n.to![g.gate.node.id] ?? 0;
              return (
                <Slider key={g.gate.node.id} label={game.gateName(g.gate.node.id)} value={share} min={0} max={10} show={total ? `${Math.round((share / total) * 100)}%` : "0%"} onChange={(v) => set({ to: { ...n.to, [g.gate.node.id]: v } }, `to${g.gate.node.id}`)} />
              );
            })}
        </>
      )}
      {state.queue > 0 && (
        <p className="live">
          <b>{state.queue}</b> waiting to get in
        </p>
      )}
      <button className="button danger" onClick={() => game.remove({ kind: "node", id })}>
        <Trash2 size={16} /> Remove this road
      </button>
    </Panel>
  );
}

const popularity = (v: number) => (v === 0 ? "Nobody goes" : v < 0.8 ? "Quiet" : v < 1.5 ? "Normal" : v < 3 ? "Popular" : "Very popular");

function RoadPanel({ id }: { id: number }) {
  const game = useGame();
  useTicking(600);
  const r = roadOf(game.map, id);
  if (!r) return null;
  const type = ROAD_TYPES[r.type];
  const links = game.net.links.filter((l) => l.road.id === id);
  const flow = links.length ? Math.round((links.reduce((s, l) => s + l.flow, 0) / links.length) * 100) : 100;
  const cars = links.reduce((s, l) => s + l.lanes.reduce((k, lane) => k + lane.cars.length, 0), 0);
  return (
    <Panel title={type.name}>
      <p>{type.about}.</p>
      <div className="swap-types" role="group" aria-label="Change the kind of road">
        {(Object.keys(ROAD_TYPES) as RoadTypeId[]).map((t) => (
          <button key={t} aria-pressed={t === r.type} aria-label={ROAD_TYPES[t].name} title={ROAD_TYPES[t].name} onClick={() => game.setRoad(id, { type: t })}>
            <RoadIcon type={t} />
          </button>
        ))}
      </div>
      {!type.back && (
        <button className="button" onClick={() => game.flip(id)}>
          <ArrowLeftRight size={16} /> Turn it round
        </button>
      )}
      <Switch label="Bridge" hint="Crosses other roads without joining them" on={!!r.bridge} onChange={(v) => game.setRoad(id, { bridge: v })} />
      <Switch label="Closed" hint="Traffic finds another way" on={!!r.closed} onChange={(v) => game.setRoad(id, { closed: v })} />
      {r.c ? (
        <button className="button" onClick={() => game.setRoad(id, { c: null })}>
          Straighten
        </button>
      ) : (
        <p>Drag the yellow dot to bend it.</p>
      )}
      <p className="live">
        <b>{cars}</b> {cars === 1 ? "car" : "cars"}, flowing at <b>{flow}%</b>
      </p>
      <button className="button danger" onClick={() => game.remove({ kind: "road", id })}>
        <Trash2 size={16} /> Bulldoze
      </button>
    </Panel>
  );
}

const KINDS = { car: "Car", van: "Van", bus: "Bus", lorry: "Lorry" };

function CarPanel() {
  const game = useGame();
  useTicking(200);
  const c = game.car;
  if (!c) return null;
  const now = game.sim.time;
  const broken = c.broken > now;
  const doing = broken
    ? "Broken down"
    : c.v < 1
      ? c.why === "light"
        ? "Waiting at the lights"
        : c.why === "gap"
          ? "Waiting for a gap"
          : c.why === "full"
            ? "No room past the junction"
            : "In a queue"
      : c.wants
        ? "Changing lanes"
        : "Driving";
  const took = Math.round(now - c.born);
  return (
    <Panel title={KINDS[c.spec.kind]}>
      <dl className="facts">
        <dt>From</dt>
        <dd>{game.gateName(c.origin)}</dd>
        <dt>To</dt>
        <dd>{game.gateName(c.dest)}</dd>
        <dt>Speed</dt>
        <dd>{Math.round(c.v / 0.44704)} mph</dd>
        <dt>On the road for</dt>
        <dd>{took < 60 ? `${took}s` : `${Math.floor(took / 60)}m ${took % 60}s`}</dd>
        <dt>Now</dt>
        <dd>{doing}</dd>
      </dl>
      <button className="button" aria-pressed={game.follow} onClick={() => { if (!game.follow) game.cam.zoom = Math.max(game.cam.zoom, 4); game.set({ follow: !game.follow }); }}>
        <Crosshair size={16} /> {game.follow ? "Stop following" : "Follow it"}
      </button>
      <button className="button" onClick={() => { c.broken = broken ? 0 : now + 90; game.changed(); }}>
        {broken ? <Construction size={16} /> : <TrafficCone size={16} />} {broken ? "Get it going again" : "Make it break down"}
      </button>
    </Panel>
  );
}
