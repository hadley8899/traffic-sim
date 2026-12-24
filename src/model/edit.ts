/** Changes to the map. Each function edits the map it is given; the caller keeps copies for undo. */
import { crossings, curvePts, dist, lerp, Path, type Pt } from "./geometry";
import type { MapDoc, NodeDoc, RoadDoc, RoadTypeId } from "./types";

/** Closer than this to an existing junction and a road joins it. */
export const JOIN = 7;
export const MIN_ROAD = 12;

export const nodeOf = (m: MapDoc, id: number): NodeDoc => m.nodes.find((n) => n.id === id)!;
export const roadOf = (m: MapDoc, id: number): RoadDoc | undefined => m.roads.find((r) => r.id === id);
export const roadsAt = (m: MapDoc, node: number): RoadDoc[] => m.roads.filter((r) => r.a === node || r.b === node);
export const roadPath = (m: MapDoc, r: RoadDoc): Path => new Path(curvePts(nodeOf(m, r.a), nodeOf(m, r.b), r.c));

export function addNode(m: MapDoc, p: Pt): NodeDoc {
  const n: NodeDoc = { id: m.next++, x: p.x, y: p.y };
  m.nodes.push(n);
  return n;
}

/** Lane arrows are kept by road id, so they follow a road that gets a new one. */
function rename(n: NodeDoc, was: number, now: number): void {
  if (!n.lanes) return;
  n.lanes = Object.fromEntries(Object.entries(n.lanes).map(([k, v]) => [Number(k) === was ? now : k, v.map((l) => l.map((id) => (id === was ? now : id)))]));
}

/** Does this line go through a river? */
export function inWater(m: MapDoc, path: Path): boolean {
  return (m.rivers ?? []).some((r) => {
    const river = new Path(r.pts);
    for (let s = 0; s <= path.length; s += 3) if (river.nearest(path.at(s)).d < r.width / 2 + 2) return true;
    return false;
  });
}

/** Where a line reaches dry land on each side of any river, with space for a bridge to come down. */
function banks(m: MapDoc, path: Path): Pt[] {
  const out: Pt[] = [];
  const add = (s: number) => {
    if (s > MIN_ROAD && s < path.length - MIN_ROAD) out.push(path.at(s));
  };
  for (const r of m.rivers ?? []) {
    const river = new Path(r.pts);
    const wet = (s: number) => river.nearest(path.at(s)).d < r.width / 2 + 2;
    let from = -1;
    for (let s = 0; s <= path.length + 2; s += 2) {
      const now = s <= path.length && wet(s);
      if (now && from < 0) from = s;
      if (!now && from >= 0) {
        add(from - 8);
        add(s + 6);
        from = -1;
      }
    }
  }
  return out;
}

/** The curve's own parameter at a distance along the road. */
function paramAt(m: MapDoc, r: RoadDoc, s: number): number {
  const path = roadPath(m, r);
  if (!r.c) return s / path.length;
  let i = 0;
  while (i < path.cum.length - 2 && path.cum[i + 1] < s) i++;
  const span = path.cum[i + 1] - path.cum[i];
  return (i + (span > 0 ? (s - path.cum[i]) / span : 0)) / (path.pts.length - 1);
}

/** Cuts a road in two and returns the new junction. The first half keeps the road's id. */
export function splitRoad(m: MapDoc, r: RoadDoc, s: number): NodeDoc {
  const path = roadPath(m, r);
  if (s < JOIN) return nodeOf(m, r.a);
  if (s > path.length - JOIN) return nodeOf(m, r.b);
  const t = paramAt(m, r, s);
  const a = nodeOf(m, r.a);
  const b = nodeOf(m, r.b);
  const node = addNode(m, path.at(s));
  const second: RoadDoc = { ...r, id: m.next++, a: node.id, b: r.b };
  if (r.c) {
    second.c = lerp(r.c, b, t);
    r.c = lerp(a, r.c, t);
  }
  r.b = node.id;
  rename(b, r.id, second.id);
  m.roads.push(second);
  return node;
}

/** Finds or makes a junction at a point, joining whatever is already there. */
export function nodeAt(m: MapDoc, p: Pt, reach = JOIN): NodeDoc {
  let best: NodeDoc | null = null;
  for (const n of m.nodes) if (dist(n, p) < reach && (!best || dist(n, p) < dist(best, p))) best = n;
  if (best) return best;
  let hit: { r: RoadDoc; s: number; d: number } | null = null;
  for (const r of m.roads) {
    const near = roadPath(m, r).nearest(p);
    if (near.d < reach && (!hit || near.d < hit.d)) hit = { r, s: near.s, d: near.d };
  }
  return hit ? splitRoad(m, hit.r, hit.s) : addNode(m, p);
}

export interface NewRoad {
  from: Pt;
  to: Pt;
  c?: Pt | null;
  type: RoadTypeId;
  bridge?: boolean;
  /** Over a river, only bridge the water and its banks. */
  banks?: boolean;
}

/** Draws a road, making a junction everywhere it crosses another at the same level. */
export function addRoad(m: MapDoc, road: NewRoad): NodeDoc | null {
  if (dist(road.from, road.to) < MIN_ROAD) return null;
  if (road.banks && !road.c && !road.bridge) {
    const cuts = banks(m, new Path([road.from, road.to]));
    if (cuts.length) {
      let end: NodeDoc | null = null;
      const pts = [road.from, ...cuts, road.to];
      for (let i = 1; i < pts.length; i++) end = addRoad(m, { from: pts[i - 1], to: pts[i], type: road.type }) ?? end;
      return end;
    }
  }
  const a = nodeAt(m, road.from);
  const b = nodeAt(m, road.to);
  if (a.id === b.id) return null;
  if (road.bridge && !road.c) clearUnder(m, a.id, b.id);
  const wet = inWater(m, new Path(curvePts(a, b, road.c)));
  insert(m, { id: 0, a: a.id, b: b.id, type: road.type, c: road.c ?? null, bridge: road.bridge || wet });
  return b;
}

/** A bridge drawn along the top of a road takes its place, which is how you lift one over a railway. */
function clearUnder(m: MapDoc, a: number, b: number): void {
  const from = nodeOf(m, a);
  const to = nodeOf(m, b);
  const line = new Path([from, to]);
  const on = (id: number) => line.nearest(nodeOf(m, id)).d < 1;
  const under = m.roads.filter((r) => !r.c && !r.bridge && r.type !== "rail" && on(r.a) && on(r.b));
  // Only if it runs the whole way, so a stray road that lines up is left alone.
  const covered = under.reduce((sum, r) => sum + dist(nodeOf(m, r.a), nodeOf(m, r.b)), 0);
  if (covered < line.length - 1) return;
  const ends = { a: { ...from }, b: { ...to } };
  for (const r of under) removeRoad(m, r.id);
  for (const n of [ends.a, ends.b]) if (!m.nodes.some((o) => o.id === n.id)) m.nodes.push(n);
}

/** Puts a road in place piece by piece. A road with id 0 is new. */
function insert(m: MapDoc, road: RoadDoc): void {
  let rest: RoadDoc = { ...road };
  for (let guard = 0; guard < 60; guard++) {
    const path = roadPath(m, rest);
    let first: { s: number; node: () => NodeDoc } | null = null;
    for (const other of m.roads) {
      if (!!other.bridge !== !!rest.bridge) continue;
      for (const x of crossings(path, roadPath(m, other))) {
        if (x.s < JOIN || x.s > path.length - JOIN) continue;
        // Roads that already meet here share an end, so this is not a new crossing.
        const shared = [other.a, other.b].filter((id) => id === rest.a || id === rest.b);
        if (shared.some((id) => dist(nodeOf(m, id), x) < JOIN)) continue;
        if (!first || x.s < first.s) first = { s: x.s, node: () => splitRoad(m, other, x.t) };
      }
    }
    // Pass through any junction that is right on the line.
    for (const n of m.nodes) {
      if (n.id === rest.a || n.id === rest.b || rest.bridge) continue;
      if (roadsAt(m, n.id).every((r) => r.bridge) && roadsAt(m, n.id).length) continue;
      const near = path.nearest(n);
      if (near.d < 4 && near.s > JOIN && near.s < path.length - JOIN && (!first || near.s < first.s)) first = { s: near.s, node: () => n };
    }
    if (!first) break;
    const t = rest.c ? paramAt(m, rest, first.s) : 0;
    const node = first.node();
    if (node.id === rest.a || node.id === rest.b) break;
    const a = nodeOf(m, rest.a);
    const b = nodeOf(m, rest.b);
    place(m, { ...rest, b: node.id, c: rest.c ? lerp(a, rest.c, t) : null });
    rest = { ...rest, id: 0, a: node.id, c: rest.c ? lerp(rest.c, b, t) : null };
  }
  place(m, rest);
}

function place(m: MapDoc, r: RoadDoc): void {
  const same = m.roads.find((o) => ((o.a === r.a && o.b === r.b) || (o.a === r.b && o.b === r.a)) && !o.c && !r.c && !!o.bridge === !!r.bridge);
  if (same) {
    // Drawing over a road replaces it, which is how you upgrade one by hand.
    same.type = r.type;
    delete same.mph;
    same.a = r.a;
    same.b = r.b;
    return;
  }
  // A new road needs new lane arrows, or nobody could turn into it.
  if (!r.id) for (const id of [r.a, r.b]) delete nodeOf(m, id).lanes;
  m.roads.push({ ...r, id: r.id || m.next++ });
}

export function removeRoad(m: MapDoc, id: number): void {
  const r = roadOf(m, id);
  if (!r) return;
  m.roads = m.roads.filter((o) => o.id !== id);
  for (const end of [r.a, r.b]) tidyNode(m, end);
}

export function removeNode(m: MapDoc, id: number): void {
  for (const r of roadsAt(m, id)) removeRoad(m, r.id);
  m.nodes = m.nodes.filter((n) => n.id !== id);
}

/** Drops a junction with no roads, and heals a straight road that no longer needs a join. */
function tidyNode(m: MapDoc, id: number): void {
  const at = roadsAt(m, id);
  if (!at.length) {
    m.nodes = m.nodes.filter((n) => n.id !== id);
    return;
  }
  if (at.length !== 2) return;
  const [p, q] = at;
  if (p.type !== q.type || p.mph !== q.mph || p.c || q.c || !!p.bridge !== !!q.bridge || p.closed || q.closed) return;
  const n = nodeOf(m, id);
  if (n.crossing) return;
  const far = (r: RoadDoc) => nodeOf(m, r.a === id ? r.b : r.a);
  const [x, y] = [far(p), far(q)];
  if (x.id === y.id) return;
  const bend = Math.atan2(n.y - x.y, n.x - x.x) - Math.atan2(y.y - n.y, y.x - n.x);
  if (Math.abs(Math.sin(bend)) > 0.01 || Math.cos(bend) < 0) return;
  // Both halves must run the same way, which matters for one-way roads.
  if (p.b === id && q.a === id) p.b = q.b;
  else if (p.a === id && q.b === id) p.a = q.a;
  else return;
  rename(y, q.id, p.id);
  m.roads = m.roads.filter((r) => r.id !== q.id);
  m.nodes = m.nodes.filter((o) => o.id !== id);
}

/** Moves a junction, taking curves with it. Call `settle` when the drag ends. */
export function moveNode(m: MapDoc, id: number, p: Pt): void {
  const n = nodeOf(m, id);
  const dx = p.x - n.x;
  const dy = p.y - n.y;
  for (const r of roadsAt(m, id)) if (r.c) r.c = { x: r.c.x + dx / 2, y: r.c.y + dy / 2 };
  n.x = p.x;
  n.y = p.y;
}

/** After a move: joins a junction dropped on another, and makes junctions at any new crossings. */
export function settle(m: MapDoc, id: number): void {
  const n = m.nodes.find((o) => o.id === id);
  if (!n) return;
  const onto = m.nodes.find((o) => o.id !== id && dist(o, n) < JOIN);
  if (onto) {
    for (const r of roadsAt(m, id)) {
      if (r.a === id) r.a = onto.id;
      if (r.b === id) r.b = onto.id;
    }
    m.roads = m.roads.filter((r) => r.a !== r.b);
    m.nodes = m.nodes.filter((o) => o.id !== id);
    id = onto.id;
  }
  for (const r of [...roadsAt(m, id)]) resettle(m, r.id);
}

/** Puts one road down again so that it joins anything it now crosses. */
export function resettle(m: MapDoc, id: number): void {
  const r = roadOf(m, id);
  if (!r) return;
  if (inWater(m, roadPath(m, r))) r.bridge = true;
  m.roads = m.roads.filter((o) => o.id !== id);
  insert(m, r);
}

export function flipRoad(r: RoadDoc): void {
  [r.a, r.b] = [r.b, r.a];
}
