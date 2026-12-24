import { ArrowLeftRight, Building2, CarFront, CircleDot, BusFront, CircleQuestionMark, Construction, Crosshair, Footprints, House, RefreshCw, Shuffle, Trash2, TrafficCone, TriangleAlert, Wrench, X } from "lucide-react";
import type { ReactNode } from "react";
import { nodeOf, roadOf, roadPath } from "../model/edit";
import { lineCost, pounds } from "../model/cost";
import { lineColour, lineName, SEATS } from "../sim/transit";
import { MARKS, ROAD_TYPES, type Mark, type Control, type NodeDoc, type RoadTypeId } from "../model/types";
import type { Track } from "../net/network";
import { Lanes } from "./Lanes";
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

/** What holds a queue up, and what might help. */
function BlamePanel() {
  const game = useGame();
  const { culprit, what, tip, cars } = game.blame!;
  const j = culprit.junction;
  return (
    <section className="card inspector" aria-label="Why is it stuck?">
      <header>
        <h2>Why is it stuck?</h2>
        <button className="icon" aria-label="Close" onClick={() => game.set({ blame: null })}>
          <X size={18} />
        </button>
      </header>
      <div className="body">
        <p className="cause">{what}</p>
        <p>
          <b>Try this:</b> {tip}
        </p>
        <p className="live">
          <b>{cars}</b> {cars === 1 ? "car is" : "cars are"} waiting because of it
        </p>
        {j && !game.trial && (
          <button className="button main" onClick={() => game.choose({ kind: "node", id: j.node.id })}>
            <Wrench size={16} /> Change this junction
          </button>
        )}
      </div>
    </section>
  );
}

export function Inspector() {
  const game = useGame();
  if (game.blame && !game.ride) return <BlamePanel />;
  const { chosen } = game;
  if (!chosen || game.ride || game.trial) return null;
  if (chosen.kind === "car") return <CarPanel />;
  if (chosen.kind === "road") return <RoadPanel key={chosen.id} id={chosen.id} />;
  if (chosen.kind === "line") return <LinePanel key={chosen.id} id={chosen.id} />;
  const j = game.net.junctions.get(chosen.id);
  if (!j) return <RailPanel key={chosen.id} id={chosen.id} />;
  return j.arms.length === 1 ? <GatePanel key={chosen.id} id={chosen.id} /> : <JunctionPanel key={chosen.id} id={chosen.id} />;
}

/** How many trains use a line. Both ends hold the number, and the bigger one counts. */
function TrainSlider({ track }: { track: Track }) {
  const game = useGame();
  const rate = Math.max(...track.ends.map((e) => e.trains ?? 40));
  const set = (v: number) => game.edit((m) => track.ends.forEach((e) => (nodeOf(m, e.id).trains = v)), `trains${track.id}`, false);
  if (game.rules || game.boom) return <p>{rate} trains an hour use this line.</p>;
  return <Slider label="Trains" value={rate} min={0} max={120} step={5} show={rate ? `${rate} an hour` : "None"} onChange={set} />;
}

function RailPanel({ id }: { id: number }) {
  const game = useGame();
  const n = game.map.nodes.find((o) => o.id === id);
  if (!n) return null;
  const track = game.net.tracks.find((t) => t.path.nearest(n).d < 1);
  return (
    <Panel title="Railway">
      {track ? <TrainSlider track={track} /> : <p>Trains need a line that runs from one end to another.</p>}
      <button className="button danger" onClick={() => game.remove({ kind: "node", id })}>
        <Trash2 size={16} /> Remove this track
      </button>
    </Panel>
  );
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
  if (j.rail) {
    const track = game.net.tracks.find((t) => t.crossings.some((x) => x.junction === j));
    return (
      <Panel title="Level crossing">
        <p>{j.shut ? "Shut: a train is coming." : "Open."} To be rid of it, draw a bridge along the top of the road or the railway.</p>
        {track && <TrainSlider track={track} />}
      </Panel>
    );
  }
  if (j.walk) {
    const waiting = j.walk.people.filter((p) => !p.go).length;
    return (
      <Panel title="Pedestrian crossing">
        <p>Traffic stops when people have been waiting for a while.</p>
        <p className="live">
          <b>{waiting}</b> waiting to cross
        </p>
        <button className="button danger" onClick={() => game.setNode(id, { crossing: undefined }, "")}>
          <Trash2 size={16} /> Remove the crossing
        </button>
      </Panel>
    );
  }
  if (j.arms.length === 2)
    return (
      <Panel title="Join">
        <p>Two roads meet here. Drag it to move them, or draw a third road to it to make a junction.</p>
        {j.arms.every((a) => a.type.mph < 50 && !a.road.bridge) && (
          <button className="button" onClick={() => game.setNode(id, { crossing: true }, "")}>
            <Footprints size={16} /> Make it a pedestrian crossing
          </button>
        )}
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
      {control !== "roundabout" && <Lanes j={j} />}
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
  if (game.rules || game.boom)
    return (
      <Panel title={game.gateName(id)}>
        <p>{gate.enter && rate ? `${rate} cars a minute come in here.` : gate.exit && (n.pull ?? 1) > 0 ? "Traffic leaves here." : "Nobody uses this road end. Join it to something."}</p>
        {state.queue > 0 && (
          <p className="live">
            <b>{state.queue}</b> waiting to get in
          </p>
        )}
        {!(game.rules?.owns(id) ?? game.boom?.places.some((p) => p.id === id)) && (
          <button className="button danger" onClick={() => game.remove({ kind: "node", id })}>
            <Trash2 size={16} /> Remove this road
          </button>
        )}
      </Panel>
    );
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
      <Choice<"mixed" | "homes" | "work">
        label="Who is here"
        value={n.place ?? "mixed"}
        options={[
          { id: "mixed", name: "Mixed", icon: <Shuffle size={18} /> },
          { id: "homes", name: "Homes", icon: <House size={18} /> },
          { id: "work", name: "Work", icon: <Building2 size={18} /> },
        ]}
        onChange={(v) => set({ place: v === "mixed" ? undefined : v }, "place")}
      />
      <label className="field">
        What stands here
        <select value={n.mark ?? ""} onChange={(e) => game.setNode(id, { mark: (e.target.value || undefined) as Mark | undefined }, "mark")}>
          <option value="">Nothing</option>
          {MARKS.map((m) => (
            <option key={m} value={m}>
              {m[0].toUpperCase() + m.slice(1)}
            </option>
          ))}
        </select>
      </label>
      {n.place && <p>{n.place === "homes" ? "People leave in the morning and come back in the evening." : "People arrive in the morning and leave in the evening."}{!game.days && " Choose Real days under the sun button to see it."}</p>}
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
  if (r.type === "rail") {
    const path = roadPath(game.map, r);
    const mid = path.at(path.length / 2);
    const track = game.net.tracks.find((t) => t.path.nearest(mid).d < 1);
    return (
      <Panel title="Railway">
        {track ? <TrainSlider track={track} /> : <p>Trains need a line that runs from one end to another.</p>}
        <Switch label="Bridge" hint="Goes over roads, so nobody has to wait" on={!!r.bridge} onChange={(v) => game.setRoad(id, { bridge: v })} />
        <button className="button danger" onClick={() => game.remove({ kind: "road", id })}>
          <Trash2 size={16} /> Remove this track
        </button>
      </Panel>
    );
  }
  const limit = r.mph ?? type.mph;
  const path = roadPath(game.map, r);
  const middle = path.at(path.length / 2);
  const links = game.net.links.filter((l) => l.road.id === id);
  const flow = links.length ? Math.round((links.reduce((s, l) => s + l.flow, 0) / links.length) * 100) : 100;
  const cars = links.reduce((s, l) => s + l.lanes.reduce((k, lane) => k + lane.cars.length, 0), 0);
  const stuck = links.flatMap((l) => l.lanes.flatMap((lane) => lane.cars)).filter((c) => c.v < 1.5);
  return (
    <Panel title={type.name}>
      <p>{type.about}.</p>
      <div className="swap-types" role="group" aria-label="Change the kind of road">
        {(Object.keys(ROAD_TYPES) as RoadTypeId[]).filter((t) => t !== "rail").map((t) => (
          <button key={t} aria-pressed={t === r.type} aria-label={ROAD_TYPES[t].name} title={ROAD_TYPES[t].name} onClick={() => game.setRoad(id, { type: t, mph: undefined })}>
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
      {!game.rules && !game.boom && (
        <>
          <Switch label="Closed" hint="Traffic finds another way" on={!!r.closed} onChange={(v) => game.setRoad(id, { closed: v })} />
          <Slider label="Speed limit" value={limit} min={10} max={80} step={10} show={`${limit} mph`} onChange={(v) => game.edit(() => (r.mph = v === type.mph ? undefined : v), `mph${id}`)} />
        </>
      )}
      {type.mph < 50 && !r.bridge && path.length > 50 && (
        <button className="button" onClick={() => game.addCrossing(middle)}>
          <Footprints size={16} /> Add a pedestrian crossing
        </button>
      )}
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
      {stuck.length > 1 && (
        <button className="button main" onClick={() => game.askWhy(stuck[stuck.length - 1].id)}>
          <CircleQuestionMark size={16} /> Why is it stuck?
        </button>
      )}
      <button className="button danger" onClick={() => game.remove({ kind: "road", id })}>
        <Trash2 size={16} /> Bulldoze
      </button>
    </Panel>
  );
}

function LinePanel({ id }: { id: number }) {
  const game = useGame();
  useTicking(500);
  const all = game.map.lines ?? [];
  const doc = all.find((l) => l.id === id);
  const line = game.lineOf(id);
  if (!doc || !line) return null;
  const out = game.sim.cars.filter((c) => c.run?.line === line);
  const aboard = out.reduce((n, c) => n + c.run!.aboard.length, 0);
  const waiting = line.stops.reduce((n, s) => n + s.waiting[0].length + s.waiting[1].length, 0);
  const what = doc.kind === "tram" ? "tram" : "bus";
  const { name: _, ...unnamed } = doc;
  const plain = lineName(unnamed, all.map((l) => (l === doc ? unnamed : l)));
  const oneWay = !line.problem && line.ways.some((w) => !w);
  return (
    <Panel title={lineName(doc, all)}>
      <p className="line-ends">
        <i style={{ background: lineColour(doc, all) }} />
        {game.gateName(doc.stops[0].at!)} to {game.gateName(doc.stops[doc.stops.length - 1].at!)}
      </p>
      {line.problem ? (
        <p className="warn">
          <TriangleAlert size={16} /> {line.problem}
        </p>
      ) : (
        <dl className="facts">
          <dt>Trips so far</dt>
          <dd>{line.carried}</dd>
          <dt>On board</dt>
          <dd>
            {aboard} of {out.length * SEATS[doc.kind]}
          </dd>
          <dt>Waiting</dt>
          <dd>{waiting}</dd>
        </dl>
      )}
      {oneWay && <p>It only runs one way, because a one-way street is in the way back.</p>}
      <Slider label={`A ${what} every`} value={doc.every} min={20} max={180} step={10} show={`${doc.every} seconds`} onChange={(every) => game.setLine(id, { every }, "every")} />
      {game.boom && <p>Worth {pounds(Math.round(lineCost(doc) * game.boom.prices.line))}. More often costs more.</p>}
      <label className="field">
        Name
        <input type="text" value={doc.name ?? ""} maxLength={30} placeholder={plain} onChange={(e) => game.setLine(id, { name: e.target.value }, "line name")} />
      </label>
      <button className="button danger" onClick={() => game.remove({ kind: "line", id })}>
        <Trash2 size={16} /> Remove this line
      </button>
    </Panel>
  );
}

const KINDS = { car: "Car", van: "Van", bus: "Bus", lorry: "Lorry", ambulance: "Ambulance", taxi: "Taxi", tram: "Tram" };

function CarPanel() {
  const game = useGame();
  useTicking(200);
  const c = game.car;
  if (!c) return null;
  const now = game.sim.time;
  const broken = c.broken > now;
  const doing = broken
    ? "Broken down"
    : c.run?.until
      ? "At a stop"
    : c.v < 1
      ? c.why === "light"
        ? "Waiting at the lights"
        : c.why === "gap"
          ? "Waiting for a gap"
          : c.why === "full"
            ? "No room past the junction"
            : c.why === "train"
              ? "Waiting for a train"
              : c.why === "people"
                ? "Letting people cross"
                : c.aside > now
                  ? "Pulling over for an ambulance"
                  : "In a queue"
      : c.wants
        ? "Changing lanes"
        : "Driving";
  const took = Math.round(now - c.born);
  return (
    <Panel title={KINDS[c.spec.kind]}>
      <dl className="facts">
        {c.run && (
          <>
            <dt>On board</dt>
            <dd>{c.run.aboard.length}</dd>
          </>
        )}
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
      {c.run && (
        <button className="button" onClick={() => game.choose({ kind: "line", id: c.run!.line.doc.id })}>
          <BusFront size={16} /> See the whole line
        </button>
      )}
      {c.v < 1.5 && (
        <button className="button main" onClick={() => game.askWhy(c.id)}>
          <CircleQuestionMark size={16} /> Why is it stuck?
        </button>
      )}
      <button className="button" aria-pressed={game.follow} onClick={() => { if (!game.follow) game.cam.zoom = Math.max(game.cam.zoom, 4); game.set({ follow: !game.follow }); }}>
        <Crosshair size={16} /> {game.follow ? "Stop following" : "Follow it"}
      </button>
      {c.spec.kind !== "ambulance" && c.spec.kind !== "tram" && (
        <button className="button main" onClick={() => game.drive(c)}>
          <CarFront size={16} /> Drive it
        </button>
      )}
      <button className="button" onClick={() => { c.broken = broken ? 0 : now + 90; game.changed(); }}>
        {broken ? <Construction size={16} /> : <TrafficCone size={16} />} {broken ? "Get it going again" : "Make it break down"}
      </button>
    </Panel>
  );
}
