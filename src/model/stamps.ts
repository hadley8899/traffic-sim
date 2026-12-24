/** Ready-made junctions that can be dropped onto a map in one go. */
import { addRoad, nodeAt, type NewRoad } from "./edit";
import { curvePts, dist, type Pt } from "./geometry";
import type { MapDoc, NodeDoc, RoadTypeId } from "./types";

export interface Stamp {
  id: string;
  name: string;
  about: string;
  roads: NewRoad[];
  nodes: { p: Pt; change: Partial<NodeDoc> }[];
}

const P = (x: number, y: number): Pt => ({ x, y });
const road = (type: RoadTypeId, from: Pt, to: Pt, c?: Pt, bridge = false): NewRoad => ({ type, from, to, c, bridge });

/** Turns a point about the middle. */
export const spin = (p: Pt, a: number): Pt => ({ x: p.x * Math.cos(a) - p.y * Math.sin(a), y: p.x * Math.sin(a) + p.y * Math.cos(a) });
const four = (fn: (at: (x: number, y: number) => Pt) => NewRoad[]): NewRoad[] =>
  [0, 1, 2, 3].flatMap((k) => fn((x, y) => (k === 0 ? P(x, y) : k === 1 ? P(-y, x) : k === 2 ? P(-x, -y) : P(y, -x))));

const arms = (type: RoadTypeId, r: number): NewRoad[] => four((at) => [road(type, at(0, 0), at(r, 0))]);

const LOOP = 78;
const REACH = 350;
const cloverleaf: NewRoad[] = [
  road("motorway", P(-REACH - 110, 0), P(REACH + 110, 0)),
  road("motorway", P(0, -REACH - 110), P(0, -LOOP)),
  road("motorway", P(0, -LOOP), P(0, LOOP), undefined, true),
  road("motorway", P(0, LOOP), P(0, REACH + 110)),
  ...four((at) => [
    // Left turns cut the corner. Right turns go past, then loop round to the left.
    road("slip", at(-REACH, 0), at(0, -REACH), at(-122, -122)),
    road("slip", at(LOOP, 0), at(LOOP * 2, -LOOP), at(LOOP * 2, 0)),
    road("slip", at(LOOP * 2, -LOOP), at(LOOP, -LOOP * 2), at(LOOP * 2, -LOOP * 2)),
    road("slip", at(LOOP, -LOOP * 2), at(0, -LOOP), at(0, -LOOP * 2)),
  ]),
];

const magic: NewRoad[] = Array.from({ length: 5 }, (_, i) => {
  const at = (k: number, r: number) => spin(P(0, -r), (k * 2 * Math.PI) / 5);
  return [road("avenue", at(i, 88), at(i + 1, 88)), road("avenue", at(i, 88), at(i, 170))];
}).flat();

export const STAMPS: Stamp[] = [
  { id: "lights", name: "Traffic lights", about: "A crossroads with lights", roads: arms("avenue", 70), nodes: [{ p: P(0, 0), change: { control: "signals" } }] },
  { id: "roundabout", name: "Roundabout", about: "A big two-lane roundabout", roads: arms("avenue", 80), nodes: [{ p: P(0, 0), change: { control: "roundabout", radius: 28 } }] },
  { id: "magic", name: "Magic roundabout", about: "Five roundabouts in a ring, like Swindon's", roads: magic, nodes: Array.from({ length: 5 }, (_, i) => ({ p: spin(P(0, -88), (i * 2 * Math.PI) / 5), change: { control: "roundabout" as const, radius: 17 } })) },
  {
    id: "interchange", name: "Motorway junction", about: "Slip roads up to two roundabouts over a motorway",
    roads: [
      road("motorway", P(-400, 0), P(-300, 0)), road("motorway", P(-300, 0), P(300, 0)), road("motorway", P(300, 0), P(400, 0)),
      road("dual", P(0, -200), P(0, -105)), road("dual", P(0, 105), P(0, 200)), road("dual", P(0, -105), P(0, 105), undefined, true),
      road("slip", P(-300, 0), P(0, -105), P(-130, -22)), road("slip", P(0, -105), P(300, 0), P(130, -22)),
      road("slip", P(300, 0), P(0, 105), P(130, 22)), road("slip", P(0, 105), P(-300, 0), P(-130, 22)),
    ],
    nodes: [{ p: P(0, -105), change: { control: "roundabout", radius: 30 } }, { p: P(0, 105), change: { control: "roundabout", radius: 30 } }],
  },
  { id: "cloverleaf", name: "Cloverleaf", about: "Two motorways cross and nobody ever stops", roads: cloverleaf, nodes: [] },
];

/** The lines of a stamp once turned and moved, for showing where it will go. */
export const stampLines = (s: Stamp, at: Pt, turn: number): { type: RoadTypeId; bridge: boolean; pts: Pt[] }[] => {
  const put = (p: Pt) => {
    const q = spin(p, turn);
    return { x: q.x + at.x, y: q.y + at.y };
  };
  return s.roads.map((r) => ({ type: r.type, bridge: !!r.bridge, pts: curvePts(put(r.from), put(r.to), r.c && put(r.c)) }));
};

/** The road ends sticking out of a stamp, which join onto whatever they are dropped on. */
export function looseEnds(s: Stamp): Pt[] {
  const all = s.roads.flatMap((r) => [r.from, r.to]);
  return all.filter((p) => all.filter((q) => dist(p, q) < 1).length === 1 && Math.hypot(p.x, p.y) > 1);
}

export function placeStamp(m: MapDoc, s: Stamp, at: Pt, turn = 0): void {
  const put = (p: Pt) => {
    const q = spin(p, turn);
    return { x: q.x + at.x, y: q.y + at.y };
  };
  for (const r of s.roads) addRoad(m, { ...r, from: put(r.from), to: put(r.to), c: r.c ? put(r.c) : null });
  for (const n of s.nodes) Object.assign(nodeAt(m, put(n.p)), n.change);
}
