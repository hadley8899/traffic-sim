/**
 * Buses and trams. The player draws a line from one road end to another, with stops on the way. Anybody whose trip
 * starts and ends near its stops may take it instead of a car, so one bus can stand in for dozens of cars. In return
 * it stops in the road, and whoever is behind has to wait.
 */
import { dist, type Pt } from "../model/geometry";
import type { LineDoc, LineKind } from "../model/types";
import type { Link, Network, Seg } from "../net/network";
import type { GateState, Simulation } from "./simulation";
import type { Vehicle } from "./vehicle";

/** How far people walk to a stop, metres. */
export const WALK = 220;
export const SEATS: Record<LineKind, number> = { bus: 60, tram: 140 };
/** Most vehicles out at once on one line. */
const FLEET = 10;
/** Seconds before somebody gives up on the bus and drives. */
const FED_UP = 240;

interface Rider {
  /** The stop they get off at, and the road end they are going to. */
  off: number;
  to: number;
  from: number;
  since: number;
}

/** A stop as seen from one direction: which road of the way it is on, and how far along, 0 to 1. */
interface Call {
  at: number;
  f: number;
  stop: number;
}

export interface Way {
  path: Link[];
  calls: Call[];
}

export interface Stop extends Pt {
  /** Road ends within walking distance. */
  serves: Set<number>;
  /** People waiting, by direction. */
  waiting: [Rider[], Rider[]];
}

export interface Line {
  doc: LineDoc;
  stops: Stop[];
  /** There and back. Null if there is no way through, for example down a one-way street. */
  ways: [Way | null, Way | null];
  /** What to draw: the whole way, piece by piece. */
  trace: { pts: Pt[]; bridge: boolean }[];
  due: [number, number];
  /** People it has carried. */
  carried: number;
  /** Why it is not running, or nothing. */
  problem: string;
}

/** One vehicle's journey along a line. */
export interface Run {
  line: Line;
  back: boolean;
  way: Way;
  /** The road it is on, and the next stop, as places in `way`. */
  at: number;
  call: number;
  /** Doors open until this time. */
  until: number;
  aboard: Rider[];
}

const LETTERS = "ABCDEFGHJKLMNPQRSTUVWXYZ";
export const lineName = (l: LineDoc, all: LineDoc[]): string => l.name || `${l.kind === "tram" ? "Tram" : "Bus"} ${l.kind === "tram" ? LETTERS[all.filter((o) => o.kind === "tram").indexOf(l) % LETTERS.length] : all.filter((o) => o.kind === "bus").indexOf(l) + 1}`;
const COLOURS = ["#d8322a", "#1f6fc4", "#8a3fb0", "#d97800", "#00805a", "#c2327e", "#5a6b00", "#0089a8"];
export const lineColour = (l: LineDoc, all: LineDoc[]): string => COLOURS[Math.max(0, all.indexOf(l)) % COLOURS.length];

/** Roads a stop can stand on, with how far along it is. */
function sides(net: Network, p: Pt): { link: Link; f: number }[] {
  const near = net.roads
    .filter((r) => r.type.mph < 50 && !r.road.bridge && !r.road.closed)
    .map((r) => ({ r, d: r.full.nearest(p).d }))
    .filter((o) => o.d < 25)
    .sort((a, b) => a.d - b.d)[0];
  if (!near) return [];
  return net.links.filter((l) => l.road === near.r.road && l.len > 34).map((link) => {
    const s = link.lanes[0].path.nearest(p).s;
    // Clear of the junctions at each end, with room behind for a whole tram.
    return { link, f: Math.min(Math.max(s, Math.min(20, link.len * 0.55)), Math.max(link.len - 18, link.len * 0.55)) / link.len };
  });
}

/** Quickest way from a road to any of some others, on empty roads. Includes both, and is never just the first. */
function search(from: Link, to: Set<Link>): Link[] | null {
  const time = new Map<Link, number>([[from, 0]]);
  const back = new Map<Link, Link>();
  const open = new Set([from]);
  const done = new Set<Link>();
  while (open.size) {
    let here!: Link;
    let least = Infinity;
    for (const l of open) if (time.get(l)! < least) [here, least] = [l, time.get(l)!];
    open.delete(here);
    if (to.has(here) && here !== from) {
      const path = [here];
      for (let l = back.get(here); l; l = l === from ? undefined : back.get(l)) path.unshift(l);
      return path;
    }
    done.add(here);
    for (const { link, cost } of here.next) {
      if (done.has(link) || link.road.closed || link === from) continue;
      const t = least + cost + link.len / link.speed;
      if (t >= (time.get(link) ?? Infinity)) continue;
      time.set(link, t);
      back.set(link, here);
      open.add(link);
    }
  }
  return null;
}

/** The way from a road, past some stops, to a road end. `s` is how far along the first road it already is, 0 to 1. */
function plan(net: Network, from: Link, stops: { p: Pt; stop: number }[], end: Link, s = 0): Way | null {
  const path = [from];
  const calls: Call[] = [];
  let f0 = s;
  for (const { p, stop } of stops) {
    const here = path[path.length - 1];
    const spots = sides(net, p);
    // Already on the right road, and not past it.
    const now = spots.find((o) => o.link === here && o.f > f0 + 0.01);
    if (now) {
      calls.push({ at: path.length - 1, f: now.f, stop });
      f0 = now.f;
      continue;
    }
    const way = search(here, new Set(spots.map((o) => o.link)));
    // A stop on the wrong side of a one-way street is left out in this direction.
    if (!way) continue;
    path.push(...way.slice(1));
    const { f } = spots.find((o) => o.link === path[path.length - 1])!;
    calls.push({ at: path.length - 1, f, stop });
    f0 = f;
  }
  const last = path[path.length - 1];
  if (last !== end) {
    const way = search(last, new Set([end]));
    if (!way) return null;
    path.push(...way.slice(1));
  }
  return { path, calls };
}

/** Every bit of lane a way goes over, for drawing. */
function drawn(way: Way): { pts: Pt[]; bridge: boolean }[] {
  const out: { pts: Pt[]; bridge: boolean }[] = [];
  way.path.forEach((link, i) => {
    const next = way.path[i + 1];
    const lane = (next && link.lanes.find((l) => l.outs.some((o) => o.reach.has(next)))) ?? link.lanes[0];
    out.push({ pts: lane.path.pts, bridge: lane.bridge });
    let seg: Seg | undefined = next && lane.outs.find((o) => o.reach.has(next));
    for (let k = 0; seg && k < 16; k++) {
      if (seg.kind !== "lane") out.push({ pts: seg.path.pts, bridge: seg.bridge });
      const on: Seg | null | undefined = seg.kind === "turn" ? seg.to : (seg.outs.find((o) => o.to!.link === next) ?? seg.outs.find((o) => o.to!.kind === "ring"));
      if (!on || on.kind === "lane") break;
      seg = on;
    }
  });
  return out;
}

export class Transit {
  lines: Line[] = [];
  /** Everybody the lines have ever carried, taken away or not. */
  total = 0;
  /** Trams on the road, so that lights know to look out for them. */
  trams = 0;
  /** Lines that take somebody from one road end to another. */
  private pairs = new Map<string, { line: Line; on: number; off: number; back: boolean; walk: boolean }[]>();
  private net!: Network;

  /** Works the lines out again on a changed map, keeping whoever was waiting. */
  setNetwork(net: Network): void {
    this.net = net;
    const docs = net.doc.lines ?? [];
    this.pairs.clear();
    if (!docs.length && !this.lines.length) return;
    const old = new Map(this.lines.map((l) => [l.doc.id, l]));
    const nodes = new Map(net.doc.nodes.map((n) => [n.id, n]));
    this.lines = docs.map((doc, k) => {
      const was = old.get(doc.id);
      const stops = doc.stops.map((s, i): Stop => {
        const at = (s.at !== undefined && nodes.get(s.at)) || s;
        const serves = new Set(net.gates.filter((g) => g.node.id === s.at || dist(g.node, at) < WALK).map((g) => g.node.id));
        const kept = was?.stops.length === doc.stops.length ? was.stops[i].waiting : null;
        return { x: at.x, y: at.y, serves, waiting: kept ?? [[], []] };
      });
      const line: Line = { doc, stops, ways: [null, null], trace: [], due: was?.due ?? [2 + k * 3, 2 + k * 3 + doc.every / 2], carried: was?.carried ?? 0, problem: "" };
      const ends = [doc.stops[0], doc.stops[doc.stops.length - 1]].map((s) => net.gates.find((g) => g.node.id === s.at));
      const [a, b] = ends;
      if (!a || !b || a === b) {
        line.problem = "Both ends have to be road ends. Draw this line again.";
        return line;
      }
      const middle = stops.map((p, stop) => ({ p, stop })).slice(1, -1);
      const go = (from: typeof a, to: typeof a, list: typeof middle) => (from.enter && to.exit && !from.enter.road.closed && !to.exit.road.closed ? plan(net, from.enter, list, to.exit) : null);
      line.ways = [go(a, b, middle), go(b, a, [...middle].reverse())];
      if (!line.ways[0] && !line.ways[1]) line.problem = "There is no way through from one end to the other.";
      line.trace = line.ways.flatMap((w) => (w ? drawn(w) : []));
      return line;
    });
    for (const line of this.lines) this.pair(line);
  }

  private pair(line: Line): void {
    for (const back of [false, true]) {
      const way = line.ways[back ? 1 : 0];
      if (!way) continue;
      const end = line.stops.length - 1;
      const order = back ? [end, ...way.calls.map((c) => c.stop), 0] : [0, ...way.calls.map((c) => c.stop), end];
      const seen = new Set<string>();
      order.forEach((on, i) => {
        for (const off of order.slice(i + 1)) {
          for (const from of line.stops[on].serves) for (const to of line.stops[off].serves) {
            const key = `${from}>${to}`;
            if (from === to || seen.has(key)) continue;
            seen.add(key);
            const walk = line.doc.stops[on].at !== from || line.doc.stops[off].at !== to;
            this.pairs.set(key, [...(this.pairs.get(key) ?? []), { line, on, off, back, walk }]);
          }
        }
      });
    }
  }

  /** Is there a line from one road end to another? */
  joins(from: number, to: number): boolean {
    return this.pairs.has(`${from}>${to}`);
  }

  /** Someone sets off. Returns true if they take the bus. */
  takes(g: GateState, dest: number | null, random: () => number, time: number): boolean {
    const from = g.gate.node.id;
    const options = dest === null ? undefined : this.pairs.get(`${from}>${dest}`);
    if (!options) return false;
    const o = options[Math.floor(random() * options.length)];
    const queue = o.line.stops[o.on].waiting[o.back ? 1 : 0];
    const { kind, every } = o.line.doc;
    // More people wait for something frequent, and nobody joins a queue that will not fit.
    const like = (queue.length >= SEATS[kind] * 0.8 ? 0 : 0.85 - every / 420) + (kind === "tram" ? 0.1 : 0) - (o.walk ? 0.12 : 0);
    if (queue.length >= SEATS[kind] * 0.8 || random() > like) return false;
    queue.push({ off: o.off, to: dest!, from, since: time });
    return true;
  }

  step(sim: Simulation, dt: number): void {
    if (!this.lines.length) return;
    for (const line of this.lines) {
      const out = sim.cars.reduce((n, c) => n + (c.run?.line === line ? 1 : 0), 0);
      for (const back of [false, true]) {
        const k = back ? 1 : 0;
        const way = line.ways[k];
        if (!way || (line.due[k] -= dt) > 0) continue;
        const run: Run = { line, back, way, at: 0, call: 0, until: 0, aboard: [] };
        const first = back ? line.stops.length - 1 : 0;
        if (out < FLEET && sim.sendRun(run, line.doc.stops[first].at!, line.doc.stops[line.stops.length - 1 - first].at!)) {
          this.board(run, first, sim.time);
          line.due[k] = line.doc.every;
        } else line.due[k] = 2;
      }
      for (const s of line.stops) for (const list of s.waiting) {
        // Fed up: they drive after all.
        while (list.length && (sim.time - list[0].since > FED_UP || line.problem)) {
          const { from, to } = list.shift()!;
          const g = sim.gates.find((o) => o.gate.node.id === from);
          if (!g || g.queue >= 200) continue;
          g.queue++;
          g.going.push(to);
        }
      }
    }
    this.trams = 0;
    for (const c of sim.cars) {
      const { run } = c;
      if (!run) continue;
      if (c.spec.kind === "tram") this.trams++;
      const call = run.way.calls[run.call];
      if (!call) continue;
      if (run.until) {
        if (sim.time < run.until) continue;
        run.until = 0;
        run.call++;
        continue;
      }
      if (run.at > call.at) run.call++;
      else if (run.at === call.at && c.seg.link === run.way.path[call.at]) {
        const gap = call.f * c.seg.len - c.s;
        if (gap < -4) run.call++;
        else if (gap < 3 && c.v < 0.4) {
          const moved = this.alight(run, call.stop, sim) + this.board(run, call.stop, sim.time);
          run.until = sim.time + Math.min(14, 3.5 + moved * 0.25);
        }
      }
    }
  }

  private board(run: Run, stop: number, time: number): number {
    const list = run.line.stops[stop].waiting[run.back ? 1 : 0];
    const on = list.splice(0, SEATS[run.line.doc.kind] - run.aboard.length);
    for (const r of on) r.since = time;
    run.aboard.push(...on);
    return on.length;
  }

  private alight(run: Run, stop: number, sim: Simulation): number {
    const off = run.aboard.filter((r) => r.off === stop);
    run.aboard = run.aboard.filter((r) => r.off !== stop);
    run.line.carried += off.length;
    this.total += off.length;
    for (const r of off) sim.arrive(r.to);
    return off.length;
  }

  /** The end of the line: everybody off. */
  finish(run: Run, sim: Simulation): void {
    run.line.carried += run.aboard.length;
    this.total += run.aboard.length;
    for (const r of run.aboard) sim.arrive(r.to);
    run.aboard = [];
  }

  /** How far to the next stop from the front of a vehicle, if it is on this road or the next. */
  gapTo(c: Vehicle): number | null {
    const run = c.run!;
    const call = run.way.calls[run.call];
    if (!call) return null;
    const link = run.way.path[call.at];
    if (c.seg.link === link && run.at === call.at) return call.f * c.seg.len - c.s;
    let d = c.seg.len - c.s;
    for (const seg of c.plan) {
      if (seg.link === link) return d + call.f * seg.len;
      d += seg.len;
    }
    return null;
  }

  /** Finds the way again from another road, after a change to the map or a missed turning. Returns false if there is none. */
  again(c: Vehicle, from: Link): boolean {
    const run = c.run!;
    const line = this.lines.find((l) => l.doc.id === run.line.doc.id && l.doc.stops.length === run.line.doc.stops.length);
    const end = line && this.net.gates.find((g) => g.node.id === line.doc.stops[run.back ? 0 : line.doc.stops.length - 1].at);
    const left = run.way.calls.slice(run.call + (run.until ? 1 : 0)).map((k) => k.stop);
    const way = line && end?.exit ? plan(this.net, from, left.map((stop) => ({ p: line.stops[stop], stop })), end.exit, c.seg.link === from ? c.s / c.seg.len : 0) : null;
    if (!line || !way) {
      c.run = null;
      return false;
    }
    Object.assign(run, { line, way, at: 0, call: 0, until: 0 });
    return true;
  }

  /** Everybody goes home, for a fresh start. */
  clear(): void {
    for (const [k, l] of this.lines.entries()) {
      l.carried = 0;
      l.due = [2 + k * 3, 2 + k * 3 + l.doc.every / 2];
      for (const s of l.stops) s.waiting = [[], []];
    }
    this.trams = 0;
    this.total = 0;
  }
}

/** Would a line through these stops work? Returns what is wrong, or nothing. */
export function checkLine(net: Network, stops: LineDoc["stops"]): string {
  const t = new Transit();
  t.setNetwork({ ...net, doc: { ...net.doc, lines: [{ id: -1, kind: "bus", every: 60, stops }] } });
  return t.lines[0].problem;
}
