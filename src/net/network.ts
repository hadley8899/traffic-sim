/**
 * Turns the map into lanes that cars can drive on.
 *
 * - A `Link` is one direction of a road. It has one `lane` segment per lane.
 * - A `turn` segment crosses a junction. If it crosses another turn, a car must claim it first.
 * - A roundabout is a circle of `ring` segments, with turns on, off and past each arm.
 *
 * Traffic drives on the left. Lane 0 is always the left-hand lane.
 */
import type { Vehicle } from "../sim/vehicle";
import { arcPts, clamp, curvePts, dist, offsetPts, Path, rayMeet, toLeft, turnPts, wrap, type Pose, type Pt } from "../model/geometry";
import { LANE, MPH, ROAD_TYPES, roadHalfWidth, type Control, type MapDoc, type NodeDoc, type RoadDoc, type RoadType } from "../model/types";

export interface Conflict {
  other: Seg;
  /** Where the two overlap, along this turn and along the other. */
  a0: number;
  a1: number;
  b0: number;
  b1: number;
  /** Both end in the same lane, so one can follow the other in. */
  merge: boolean;
}

export interface Seg {
  id: number;
  key: string;
  kind: "lane" | "turn" | "ring";
  path: Path;
  len: number;
  /** Fastest comfortable speed, m/s. */
  vmax: number;
  link: Link | null;
  lane: number;
  outs: Seg[];
  /** Turns: the roads this can lead to. */
  reach: Set<Link>;
  junction: Junction | null;
  from: Seg | null;
  to: Seg | null;
  conflicts: Conflict[];
  /** Other turns from the same lane, and how far along they part company. */
  beside: { other: Seg; until: number }[];
  /** Higher goes first. */
  prio: number;
  /** Which arm of the junction it starts from, for lights. */
  arm: number;
  /** Radians: negative is a left turn. */
  bend: number;
  bridge: boolean;
  /** Cars on it, front first. */
  cars: Vehicle[];
  /** Cars whose front has moved on but whose back is still here, and how far along it is. */
  tails: { car: Vehicle; at: number }[];
  /** Cars that have claimed this turn or are still clearing it. */
  holders: Vehicle[];
}

export interface Link {
  idx: number;
  road: RoadDoc;
  type: RoadType;
  dir: 0 | 1;
  from: number;
  to: number;
  lanes: Seg[];
  len: number;
  speed: number;
  /** Where cars can go next, and the extra time it costs. */
  next: { link: Link; cost: number }[];
  /** How freely traffic is moving, 0 to 1, smoothed. */
  flow: number;
  /** Starts at the edge of the map. */
  entry: boolean;
  /** Short, with a junction at both ends. */
  inner: boolean;
}

export interface Arm {
  road: RoadDoc;
  type: RoadType;
  /** True if the road starts at this junction. */
  start: boolean;
  /** Direction away from the junction. */
  angle: number;
  half: number;
  /** A slip road running alongside its neighbour. */
  peel: boolean;
  trim: number;
  in: Link | null;
  out: Link | null;
  major: boolean;
  /** Where the road meets the junction, facing in. */
  mouth: Pose;
}

export interface Junction {
  node: NodeDoc;
  arms: Arm[];
  control: Control | "none";
  turns: Seg[];
  /** Tarmac outline. */
  outline: { p: Pt; c: Pt | null }[];
  ring: { r: number; inner: number; outer: number; lanes: number } | null;
  signal: Signal | null;
  bridge: boolean;
  /** A railway runs across it. */
  rail: boolean;
  walk: Walk | null;
  /** Nobody may set off across: a train is due, or people are walking. */
  shut: boolean;
}

/** A pedestrian crossing. */
export interface Walk {
  stage: "open" | "stopping" | "walking";
  timer: number;
  due: number;
  /** Metres from kerb to kerb. */
  width: number;
  people: { p: number; way: 1 | -1; off: number; tone: number; go: boolean }[];
}

/** A run of railway that trains go along from end to end. */
export interface Track {
  id: number;
  path: Path;
  ends: [NodeDoc, NodeDoc];
  crossings: { s: number; junction: Junction }[];
  /** Parts on a bridge. */
  high: [number, number][];
}

export interface Signal {
  phases: number[][];
  phase: number;
  stage: "green" | "amber" | "red";
  timer: number;
  idle: number;
}

export interface Gate {
  node: NodeDoc;
  /** The road in and the road out. One-way roads have only one of these. */
  enter: Link | null;
  exit: Link | null;
  type: RoadType;
}

export interface RoadShape {
  road: RoadDoc;
  type: RoadType;
  /** The centre line between the two junctions. */
  centre: Pt[];
  full: Path;
  half: number;
  /** Lengths cut off for the junction at each end. */
  t0: number;
  t1: number;
}

export interface Network {
  links: Link[];
  segs: Seg[];
  byKey: Map<string, Seg>;
  junctions: Map<number, Junction>;
  gates: Gate[];
  roads: RoadShape[];
  rails: RoadShape[];
  tracks: Track[];
  doc: MapDoc;
}

/** Grip on bends, m/s². */
const CORNER = 2.6;
/** Cars this close to each other's line are in each other's way. */
const TOUCH = 2.5;

export const cornerSpeed = (radius: number): number => Math.max(3.5, Math.sqrt(CORNER * radius));

export function buildNetwork(map: MapDoc): Network {
  const net: Network = { links: [], segs: [], byKey: new Map(), junctions: new Map(), gates: [], roads: [], rails: [], tracks: [], doc: map };
  const nodes = new Map(map.nodes.map((n) => [n.id, n]));
  const shapes = new Map<number, RoadShape>();
  for (const road of map.roads) {
    const type = ROAD_TYPES[road.type];
    const full = new Path(curvePts(nodes.get(road.a)!, nodes.get(road.b)!, road.c));
    const shape: RoadShape = { road, type, centre: [], full, half: roadHalfWidth(type), t0: 0, t1: 0 };
    if (road.type !== "rail") shapes.set(road.id, shape);
    else net.rails.push({ ...shape, centre: full.pts });
  }

  // Slip roads peel off the outside edge of a fast road, not its centre.
  const peeled = peelSlips(map, shapes);

  // 1. Work out how far back each road stops from its junctions.
  for (const node of map.nodes) {
    const arms: Arm[] = [];
    for (const s of shapes.values()) {
      for (const start of [true, false]) {
        if ((start ? s.road.a : s.road.b) !== node.id) continue;
        const near = peeled.has(`${s.road.id}:${start}`) ? s.full.at(start ? Math.min(40, s.full.length / 2) : Math.max(s.full.length - 40, s.full.length / 2)) : s.full.at(start ? Math.min(6, s.full.length / 2) : Math.max(s.full.length - 6, s.full.length / 2));
        arms.push({ road: s.road, type: s.type, start, angle: Math.atan2(near.y - node.y, near.x - node.x), half: s.half, peel: peeled.has(`${s.road.id}:${start}`), trim: 0, in: null, out: null, major: true, mouth: { x: 0, y: 0, h: 0 } });
      }
    }
    if (!arms.length) continue;
    arms.sort((p, q) => p.angle - q.angle);
    const control = arms.length < 3 ? "none" : (node.control ?? "priority");
    const j: Junction = { node, arms, control, turns: [], outline: [], ring: null, signal: null, bridge: arms.every((a) => a.road.bridge), rail: arms.length > 1 && net.rails.some((r) => r.road.a === node.id || r.road.b === node.id), walk: null, shut: false };
    net.junctions.set(node.id, j);
    if (control === "roundabout") {
      const lanes = arms.some((a) => a.type.fwd > 1) ? 2 : 1;
      const r = clamp(node.radius ?? (lanes > 1 ? 22 : 14), lanes > 1 ? 14 : 9, 60);
      j.ring = { r, lanes, outer: r + LANE / 2 + 0.8, inner: r - (lanes - 0.5) * LANE - 0.8 };
      for (const a of arms) a.trim = j.ring.outer + 7;
    } else if (arms.length > 1) {
      setTrims(arms);
      if (j.rail) for (const a of arms) a.trim = Math.max(a.trim, 7);
      // Trains and people cannot both decide when a road is shut, and the train wins.
      if (arms.length === 2 && node.crossing && !j.rail) {
        for (const a of arms) a.trim = Math.max(a.trim, 3.6);
        j.walk = { stage: "open", timer: 8, due: 1, width: Math.max(...arms.map((a) => a.half)) * 2 + 2, people: [] };
      }
    }
    for (const a of arms) {
      const s = shapes.get(a.road.id)!;
      if (a.start) s.t0 = a.trim;
      else s.t1 = a.trim;
    }
  }

  // 2. Lay the lanes between junctions.
  const add = (seg: Partial<Seg> & Pick<Seg, "key" | "kind" | "path">): Seg => {
    const full: Seg = {
      id: net.segs.length, len: seg.path.length, vmax: 14, link: null, lane: 0, outs: [], reach: new Set(), junction: null,
      from: null, to: null, conflicts: [], beside: [], prio: 3, arm: -1, bend: 0, bridge: false, cars: [], tails: [], holders: [], ...seg,
    };
    net.segs.push(full);
    net.byKey.set(full.key, full);
    return full;
  };
  for (const s of shapes.values()) {
    const room = s.full.length - 3;
    if (s.t0 + s.t1 > room) {
      const k = Math.max(0, room) / (s.t0 + s.t1);
      s.t0 *= k;
      s.t1 *= k;
    }
    s.centre = s.full.slice(s.t0, s.full.length - s.t1);
    net.roads.push(s);
    for (const dir of [0, 1] as const) {
      const n = dir ? s.type.back : s.type.fwd;
      if (!n) continue;
      const speed = (s.road.mph ?? s.type.mph) * MPH;
      const link: Link = {
        idx: net.links.length, road: s.road, type: s.type, dir, from: dir ? s.road.b : s.road.a, to: dir ? s.road.a : s.road.b,
        lanes: [], len: 0, speed, next: [], flow: 1, entry: false, inner: false,
      };
      const line = dir ? [...s.centre].reverse() : s.centre;
      for (let i = 0; i < n; i++) {
        const off = s.type.back ? s.type.median / 2 + (n - i - 0.5) * LANE : ((n - 1) / 2 - i) * LANE;
        const path = new Path(offsetPts(line, off));
        link.lanes.push(add({ key: `r${s.road.id}:${dir}:${i}`, kind: "lane", path, link, lane: i, bridge: !!s.road.bridge, vmax: Math.min(speed, cornerSpeed(path.minRadius())) }));
      }
      link.len = link.lanes[0].len;
      net.links.push(link);
    }
  }
  for (const j of net.junctions.values()) {
    for (const a of j.arms) {
      const s = shapes.get(a.road.id)!;
      a.trim = a.start ? s.t0 : s.t1;
      const at = s.full.at(a.start ? s.t0 : s.full.length - s.t1);
      a.mouth = { x: at.x, y: at.y, h: a.start ? wrap(at.h + Math.PI) : at.h };
      if (j.arms.length > 1) a.angle = Math.atan2(at.y - j.node.y, at.x - j.node.x);
      for (const l of net.links) {
        if (l.road !== a.road) continue;
        if ((l.dir === 0) === a.start) a.out = l;
        else a.in = l;
      }
    }
  }

  for (const l of net.links) {
    const size = (id: number) => net.junctions.get(id)?.arms.length ?? 0;
    l.entry = size(l.from) === 1;
    l.inner = size(l.from) > 2 && size(l.to) > 2 && l.len < 160;
  }

  // 3. Join the lanes up at each junction.
  for (const j of net.junctions.values()) {
    if (j.arms.length === 1) {
      const a = j.arms[0];
      net.gates.push({ node: j.node, enter: a.out, exit: a.in, type: a.type });
      continue;
    }
    setPriority(j);
    if (j.ring) buildRoundabout(j, add);
    else {
      buildTurns(j, add);
      j.outline = outlineOf(j);
    }
    findConflicts(j);
    if (j.control === "signals") j.signal = makeSignal(j);
    for (const a of j.arms) {
      if (!a.in) continue;
      const seen = new Map<Link, number>();
      for (const lane of a.in.lanes) for (const t of lane.outs) for (const l of t.reach) seen.set(l, l.road === a.road ? 12 : 1.5 + Math.abs(t.bend) * 1.5);
      for (const [link, cost] of seen) if (!link.road.closed) a.in.next.push({ link, cost });
    }
  }
  for (const r of net.rails) {
    // A bridge comes down to the ground before it reaches a level crossing.
    const low = (id: number) => (r.road.bridge && net.junctions.get(id)?.rail ? Math.min(RAMP, r.full.length * 0.3) : 0);
    r.t0 = low(r.road.a);
    r.t1 = low(r.road.b);
    r.centre = [];
    for (let s = r.t0; s < r.full.length - r.t1; s += 4) r.centre.push(r.full.at(s));
    r.centre.push(r.full.at(r.full.length - r.t1));
  }
  net.tracks = layTracks(net, nodes);
  return net;
}

/** Metres of railway on the ground between a level crossing and a bridge. */
const RAMP = 22;

/** Joins pieces of railway into runs, going as straight as possible where lines meet. */
function layTracks(net: Network, nodes: Map<number, NodeDoc>): Track[] {
  const left = new Set(net.rails);
  const at = (id: number) => [...left].filter((r) => r.road.a === id || r.road.b === id);
  const count = new Map<number, number>();
  for (const r of net.rails) for (const id of [r.road.a, r.road.b]) count.set(id, (count.get(id) ?? 0) + 1);
  const starts = [...count].sort((p, q) => p[1] - q[1] || p[0] - q[0]).map(([id]) => id);
  const tracks: Track[] = [];
  for (const start of starts) {
    for (const first of at(start)) {
      if (!left.has(first)) continue;
      const pts: Pt[] = [];
      const passed: { id: number; i: number }[] = [];
      const high: [number, number][] = [];
      let here = start;
      let next: RoadShape | undefined = first;
      while (next) {
        left.delete(next);
        const line: Pt[] = next.road.a === here ? next.full.pts : [...next.full.pts].reverse();
        const from = pts.length ? new Path(pts).length : 0;
        passed.push({ id: here, i: pts.length ? pts.length - 1 : 0 });
        pts.push(...(pts.length ? line.slice(1) : line));
        if (next.road.bridge) {
          const [t0, t1] = next.road.a === here ? [next.t0, next.t1] : [next.t1, next.t0];
          high.push([from + t0, from + next.full.length - t1]);
        }
        here = next.road.a === here ? next.road.b : next.road.a;
        const p = pts[pts.length - 2];
        const q = pts[pts.length - 1];
        const h = Math.atan2(q.y - p.y, q.x - p.x);
        let best = 0.7;
        next = undefined;
        for (const r of at(here)) {
          const o = r.full.at(r.road.a === here ? 1 : r.full.length - 1);
          const turn = Math.abs(wrap(Math.atan2(o.y - q.y, o.x - q.x) - h));
          if (turn < best) {
            best = turn;
            next = r;
          }
        }
      }
      passed.push({ id: here, i: pts.length - 1 });
      const path = new Path(pts);
      if (path.length < 60) continue;
      const crossings = passed.flatMap(({ id, i }) => {
        const junction = net.junctions.get(id);
        return junction?.rail ? [{ s: path.cum[i], junction }] : [];
      });
      tracks.push({ id: first.road.id, path, ends: [nodes.get(start)!, nodes.get(here)!], crossings, high });
    }
  }
  return tracks;
}

/** Moves the end of each slip road out to the edge of the fast road it joins at a shallow angle. */
function peelSlips(map: MapDoc, shapes: Map<number, RoadShape>): Set<string> {
  const peeled = new Set<string>();
  const moved = new Map<number, { a?: Pose; b?: Pose }>();
  for (const node of map.nodes) {
    const ends = [...shapes.values()].flatMap((s) =>
      [true, false].filter((start) => (start ? s.road.a : s.road.b) === node.id).map((start) => {
        const p = s.full.at(start ? Math.min(30, s.full.length / 2) : Math.max(s.full.length - 30, s.full.length / 2));
        return { s, start, angle: Math.atan2(p.y - node.y, p.x - node.x) };
      }),
    );
    if (ends.length < 3 || (node.control ?? "priority") !== "priority") continue;
    for (const e of ends) {
      if (e.s.type.back || e.s.type.fwd > 2) continue;
      const wide = ends
        .filter((o) => o.s !== e.s && o.s.type.mph >= 50 && o.s.half > e.s.half + 1.5)
        .map((o) => ({ o, gap: wrap(e.angle - o.angle) }))
        .filter((o) => Math.abs(o.gap) < 0.75)
        .sort((x, y) => Math.abs(x.gap) - Math.abs(y.gap))[0];
      if (!wide) continue;
      const out = -Math.sign(wide.gap || 1) * (wide.o.s.half + e.s.half - 0.9);
      const p = { ...toLeft(node, wide.o.angle, out), h: wide.o.angle };
      const m = moved.get(e.s.road.id) ?? {};
      if (e.start) m.a = p;
      else m.b = p;
      moved.set(e.s.road.id, m);
      peeled.add(`${e.s.road.id}:${e.start}`);
    }
  }
  for (const [id, m] of moved) {
    const s = shapes.get(id)!;
    const a = m.a ?? map.nodes.find((n) => n.id === s.road.a)!;
    const b = m.b ?? map.nodes.find((n) => n.id === s.road.b)!;
    let pts = curvePts(a, b, s.road.c);
    if (m.b) pts = alongside(pts, m.b);
    if (m.a) pts = alongside(pts.reverse(), m.a).reverse();
    s.full = new Path(pts);
  }
  return peeled;
}

/** Bends the end of a slip road so it runs level with the road it joins, facing away along `end.h`. */
function alongside(pts: Pt[], end: Pose): Pt[] {
  const path = new Path(pts);
  const level = Math.min(36, path.length * 0.2);
  const cut = Math.max(2, path.length - Math.min(110, path.length * 0.6));
  const from = path.at(cut);
  const to = { x: end.x + Math.cos(end.h) * level, y: end.y + Math.sin(end.h) * level, h: wrap(end.h + Math.PI) };
  return [...path.slice(0, cut), ...turnPts(from, to).slice(1), { x: end.x, y: end.y }];
}

/** Stops each road where its edge would run into the next one, plus a little for a rounded kerb. */
function setTrims(arms: Arm[]): void {
  for (let i = 0; i < arms.length; i++) {
    const p = arms[i];
    const q = arms[(i + 1) % arms.length];
    const gap = arms.length === 1 ? Math.PI * 2 : (q.angle - p.angle + Math.PI * 2) % (Math.PI * 2);
    const fast = Math.max(p.type.mph, q.type.mph) >= 50;
    const r = arms.length === 2 ? 16 : fast ? 9 : 5;
    let tp = 2;
    let tq = 2;
    if ((p.peel || q.peel) && gap < 1.4) {
      tp = p.peel ? 18 : 30;
      tq = q.peel ? 18 : 30;
    } else if (gap > 0.02 && gap < Math.PI - 0.02) {
      const sin = Math.sin(gap);
      const cos = Math.cos(gap);
      const round = r / Math.tan(gap / 2);
      tp = Math.max(2, (q.half + p.half * cos) / sin + round);
      tq = Math.max(2, (p.half + q.half * cos) / sin + round);
    }
    const cap = 34;
    p.trim = Math.max(p.trim, Math.min(tp, cap));
    q.trim = Math.max(q.trim, Math.min(tq, cap));
  }
}

/** Decides which roads go first. The bigger road wins; otherwise it is the straightest pair. */
function setPriority(j: Junction): void {
  const { arms } = j;
  if (j.control !== "priority") return;
  const pairs: { p: number; q: number; score: number }[] = [];
  for (let p = 0; p < arms.length; p++) {
    for (let q = p + 1; q < arms.length; q++) {
      const straight = Math.PI - Math.abs(wrap(arms[p].angle - arms[q].angle));
      pairs.push({ p, q, score: (arms[p].type.rank + arms[q].type.rank) * 1.5 - straight * 2 - Math.abs(arms[p].type.rank - arms[q].type.rank) });
    }
  }
  pairs.sort((x, y) => y.score - x.score);
  const pick = pairs[(j.node.swap ?? 0) % pairs.length];
  arms.forEach((a, i) => (a.major = i === pick.p || i === pick.q));
}

function acrossMotorway(j: Junction, p: Arm, q: Arm): boolean {
  const [m] = j.arms.filter((a) => a.type.mph >= 50 && !a.peel);
  return !!m && Math.sin(p.angle - m.angle) * Math.sin(q.angle - m.angle) < 0;
}

/** Two lines of traffic in, sharing one road out, with a lane for everybody: nobody has to give way. */
function laneGain(j: Junction, out: Link): Map<Link, number> | null {
  const ins = j.arms.filter((a) => a.in && a.in.road !== out.road);
  if (ins.length < 2 || ins.some((a) => j.arms.some((b) => b.out && b.out !== out && b.road !== a.road))) return null;
  if (ins.reduce((n, a) => n + a.in!.lanes.length, 0) !== out.lanes.length) return null;
  const heading = wrap(j.arms.find((a) => a.out === out)!.mouth.h + Math.PI);
  const order = [...ins].sort((p, q) => wrap(heading - q.mouth.h) - wrap(heading - p.mouth.h));
  const at = new Map<Link, number>();
  let lane = 0;
  for (const a of order) {
    at.set(a.in!, lane);
    lane += a.in!.lanes.length;
  }
  return at;
}

function buildTurns(j: Junction, add: (s: Partial<Seg> & Pick<Seg, "key" | "kind" | "path">) => Seg): void {
  j.arms.forEach((arm, armIndex) => {
    if (!arm.in) return;
    const exits = j.arms
      .filter((b) => b.out && b.road !== arm.road)
      .map((b) => ({ arm: b, link: b.out!, bend: wrap((b.peel ? b.angle : b.mouth.h + Math.PI) - arm.mouth.h) }))
      // Nobody turns right across a motorway unless there are lights.
      .filter((e) => !(j.control === "priority" && (arm.type.id === "motorway" || e.arm.type.id === "motorway") && e.bend > 0.5))
      // Or gets from a slip road on one side of it to a slip road on the other.
      .filter((e) => !(arm.peel && e.arm.peel && acrossMotorway(j, arm, e.arm)))
      // A slip road leaves in one direction only: doubling back round a sharp corner is not a turning.
      .filter((e, _, list) => list.length === 1 || Math.abs(e.bend) < 2.7)
      .sort((p, q) => p.bend - q.bend);
    if (!exits.length) return;
    const n = arm.in.lanes.length;
    const through = [...exits].sort((p, q) => Math.abs(p.bend) - Math.abs(q.bend) + (Math.abs(p.arm.type.rank - arm.type.rank) - Math.abs(q.arm.type.rank - arm.type.rank)) * 0.08)[0];
    const hasThrough = Math.abs(through.bend) < 0.9 || exits.length === 1;
    const lefts = exits.filter((e) => (hasThrough ? e !== through && e.bend < through.bend : e.bend < 0));
    const rights = exits.filter((e) => (hasThrough ? e !== through && e.bend > through.bend : e.bend >= 0));

    const join = (lane: number, exit: (typeof exits)[number], to: number) => {
      const from = arm.in!.lanes[lane];
      const target = exit.link.lanes[to];
      const key = `n${j.node.id}:${from.key}>${target.key}`;
      if (from.outs.some((o) => o.key === key)) return;
      const path = new Path(turnPts(from.path.at(from.len), target.path.at(0)));
      const major = arm.major || j.control === "signals";
      const right = exit.bend > 0.5 && exits.length > 1;
      const seg = add({
        key, kind: "turn", path, from, to: target, junction: j, arm: armIndex, bend: exit.bend, bridge: j.bridge,
        vmax: Math.min(Math.max(from.link!.speed, target.link!.speed), Math.max(cornerSpeed(path.minRadius()), Math.abs(exit.bend) < 0.4 ? 16 : 0)),
        prio: (major ? 2 : 0) + (right ? 0 : 1), reach: new Set([exit.link]),
      });
      from.outs.push(seg);
      j.turns.push(seg);
    };
    /** Lanes for a road, matched to the lanes they lead into. */
    const spread = (lanes: number[], exit: (typeof exits)[number], side: "left" | "right" | "through") => {
      const m = exit.link.lanes.length;
      const gain = laneGain(j, exit.link);
      if (gain) {
        lanes.forEach((l) => join(l, exit, gain.get(arm.in!)! + l));
        return;
      }
      if (arm.peel && m > 1) {
        // Joining from a slip road means joining the nearest lane, whichever side it comes in on.
        const end = arm.in!.lanes[0].path.at(arm.in!.len);
        const gap = (k: number) => dist(end, exit.link.lanes[k].path.at(0));
        const right = gap(m - 1) < gap(0);
        lanes.forEach((l, i) => i < m && join(l, exit, right ? m - lanes.length + i : i));
        return;
      }
      if (side === "through") {
        // Keep lanes in line with the ones ahead, from the left unless a lane has just peeled off.
        const shift = lanes[0] > 0 && lanes.length <= m ? lanes[0] : 0;
        // With fewer lanes ahead, the spare ones simply end and drivers move over beforehand.
        lanes.forEach((l) => l - shift < m && join(l, exit, l - shift));
        const last = lanes[lanes.length - 1];
        for (let k = last - shift + 1; k < m; k++) join(last, exit, k);
      } else if (side === "left") {
        lanes.forEach((l, i) => i < m && join(l, exit, i));
        if (lanes.length === 1 && exits.length === 1) for (let k = 1; k < m; k++) join(lanes[0], exit, k);
      } else {
        lanes.forEach((l, i) => m - lanes.length + i >= 0 && join(l, exit, m - lanes.length + i));
      }
    };
    const all = Array.from({ length: n }, (_, i) => i);
    // Lane arrows set by hand, as long as every lane still leads somewhere.
    const chosen = j.node.lanes?.[arm.road.id];
    if (chosen?.length === n && chosen.every((ids) => exits.some((e) => ids.includes(e.arm.road.id)))) {
      for (const e of exits) {
        const lanes = all.filter((l) => chosen[l].includes(e.arm.road.id));
        if (lanes.length) spread(lanes, e, e === through && hasThrough ? "through" : e.bend < (hasThrough ? through.bend : 0) ? "left" : "right");
      }
      return;
    }
    if (hasThrough) {
      const leftLanes = lefts.reduce((k, e) => k + e.link.lanes.length, 0);
      const dropped = lefts.length > 0 && !rights.length && leftLanes + through.link.lanes.length === n;
      const ownRight = n >= 3 && rights.length > 0 && j.control !== "none" && arm.type.id !== "motorway";
      spread(dropped ? all.slice(leftLanes) : ownRight ? all.slice(0, -1) : all, through, "through");
      for (const e of lefts) spread(dropped ? all.slice(0, leftLanes) : [0], e, "left");
      for (const e of rights) spread([n - 1], e, "right");
    } else {
      const half = Math.ceil(n / 2);
      for (const e of lefts) spread(rights.length ? all.slice(0, half) : all, e, "left");
      for (const e of rights) spread(lefts.length ? all.slice(n - half) : all, e, "right");
    }
  });
}

function buildRoundabout(j: Junction, add: (s: Partial<Seg> & Pick<Seg, "key" | "kind" | "path">) => Seg): void {
  const ring = j.ring!;
  const { x, y, id } = j.node;
  const n = j.arms.length;
  const gapAfter = (i: number) => (j.arms[(i + 1) % n].angle - j.arms[i].angle + Math.PI * 4) % (Math.PI * 2) || Math.PI * 2;
  // Cars leave just before each arm and join just after it.
  const half = j.arms.map((a, i) => Math.min(Math.asin(Math.min(0.9, (a.half * 0.55 + 3.4) / ring.r)), gapAfter(i) * 0.4, gapAfter((i + n - 1) % n) * 0.4));
  const arcs: Seg[][] = [];
  const passes: Seg[][] = [];
  const speed = Math.min(13, cornerSpeed(ring.r));
  for (let i = 0; i < n; i++) {
    const a0 = j.arms[i].angle + half[i];
    const a1 = j.arms[i].angle + gapAfter(i) - half[(i + 1) % n];
    arcs.push([]);
    passes.push([]);
    for (let l = 0; l < ring.lanes; l++) {
      const r = ring.r - l * LANE;
      arcs[i].push(add({ key: `n${id}:ring${j.arms[i].road.id}:${l}`, kind: "ring", path: new Path(arcPts(x, y, r, a0, a1)), junction: j, lane: l, vmax: speed, bridge: j.bridge }));
      passes[i].push(add({ key: `n${id}:pass${j.arms[i].road.id}:${l}`, kind: "turn", path: new Path(arcPts(x, y, r, j.arms[i].angle - half[i], j.arms[i].angle + half[i])), junction: j, lane: l, vmax: speed, prio: 3, bridge: j.bridge }));
    }
  }
  for (let i = 0; i < n; i++) {
    const arm = j.arms[i];
    const before = arcs[(i + n - 1) % n];
    for (let l = 0; l < ring.lanes; l++) {
      const p = passes[i][l];
      p.from = before[l];
      p.to = arcs[i][l];
      before[l].outs.push(p);
      p.outs.push(arcs[i][l]);
      for (const b of j.arms) if (b.out && b !== arm) p.reach.add(b.out);
      j.turns.push(p);
    }
    if (arm.out) {
      for (let l = 0; l < ring.lanes; l++) {
        const target = arm.out.lanes[Math.min(l, arm.out.lanes.length - 1)];
        const path = new Path(turnPts(before[l].path.at(before[l].len), target.path.at(0)));
        const e = add({ key: `n${id}:off${arm.road.id}:${l}`, kind: "turn", path, from: before[l], to: target, junction: j, vmax: Math.min(speed + 1, cornerSpeed(path.minRadius())), prio: 3, bend: -0.6, bridge: j.bridge, reach: new Set([arm.out]) });
        before[l].outs.push(e);
        j.turns.push(e);
      }
    }
    if (arm.in) {
      const lanes = arm.in.lanes;
      lanes.forEach((from, k) => {
        for (let l = 0; l < ring.lanes; l++) {
          // Left lane takes the outside, for the first exits. The others take the inside, for exits further round.
          if (lanes.length > 1 && Math.min(k, 1) !== l) continue;
          const reach = new Set<Link>();
          for (let step = 1; step <= n; step++) {
            const b = j.arms[(i + step) % n];
            if (!b.out) continue;
            const near = step <= Math.ceil((n - 1) / 2);
            if (ring.lanes === 1 || (lanes.length === 1 && (l === 0 || step > 1)) || (l === 0 ? near : !near || (lanes.length > 1 && step > 1 && near))) reach.add(b.out);
          }
          if (!reach.size) continue;
          const path = new Path(turnPts(from.path.at(from.len), arcs[i][l].path.at(0)));
          const seg = add({ key: `n${id}:on${arm.road.id}:${k}:${l}`, kind: "turn", path, from, to: arcs[i][l], junction: j, arm: i, vmax: Math.min(speed, cornerSpeed(path.minRadius())), prio: 1, bend: -0.4, bridge: j.bridge, reach });
          from.outs.push(seg);
          j.turns.push(seg);
        }
      });
    }
  }
}

function findConflicts(j: Junction): void {
  for (let i = 0; i < j.turns.length; i++) {
    for (let k = i + 1; k < j.turns.length; k++) {
      const p = j.turns[i];
      const q = j.turns[k];
      if (p.from === q.from) {
        let until = 0;
        while (until < p.len && q.path.nearest(p.path.at(until)).d < TOUCH) until++;
        p.beside.push({ other: q, until });
        q.beside.push({ other: p, until });
        continue;
      }
      // On a plain bend the two directions never cross, however tight it is.
      if (j.arms.length === 2) continue;
      // One leads on to the other, so whoever is on them is simply following.
      if (p.to === q.from || q.to === p.from) continue;
      const merge = p.to === q.to;
      let a0 = Infinity;
      let a1 = -1;
      let b0 = Infinity;
      let b1 = -1;
      const steps = Math.ceil(p.len);
      for (let u = 0; u <= steps; u++) {
        const s = (p.len * u) / steps;
        const near = q.path.nearest(p.path.at(s));
        if (near.d > TOUCH) continue;
        a0 = Math.min(a0, s);
        a1 = Math.max(a1, s);
        b0 = Math.min(b0, near.s);
        b1 = Math.max(b1, near.s);
      }
      if (a1 < 0) continue;
      p.conflicts.push({ other: q, a0, a1: merge ? p.len : a1, b0, b1: merge ? q.len : b1, merge });
      q.conflicts.push({ other: p, a0: b0, a1: merge ? q.len : b1, b0: a0, b1: merge ? p.len : a1, merge });
    }
  }
}

function makeSignal(j: Junction): Signal {
  const phases: number[][] = [];
  const left = j.arms.map((_, i) => i).filter((i) => j.arms[i].in);
  while (left.length) {
    const i = left.shift()!;
    const phase = [i];
    if (!j.node.solo) {
      const across = left.find((k) => Math.abs(wrap(j.arms[i].angle - j.arms[k].angle)) > 2.3);
      if (across !== undefined) {
        phase.push(across);
        left.splice(left.indexOf(across), 1);
      }
    }
    phases.push(phase);
  }
  return { phases, phase: 0, stage: "green", timer: 0, idle: 0 };
}

/** The tarmac between the roads, with rounded corners. */
function outlineOf(j: Junction): Junction["outline"] {
  const out: Junction["outline"] = [];
  const n = j.arms.length;
  for (let i = 0; i < n; i++) {
    const p = j.arms[i];
    const q = j.arms[(i + 1) % n];
    // Facing in, a clockwise order of arms puts the next one on the left.
    const right = toLeft(p.mouth, p.mouth.h, -p.half);
    const left = toLeft(p.mouth, p.mouth.h, p.half);
    out.push({ p: right, c: null }, { p: left, c: null });
    const next = toLeft(q.mouth, q.mouth.h, -q.half);
    const reach = Math.max(60, dist(left, next) * 3);
    out.push({ p: next, c: rayMeet({ ...left, h: p.mouth.h }, { ...next, h: q.mouth.h }, reach) });
  }
  return out;
}
