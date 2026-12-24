/** What a change to the roads costs, in thousands of pounds. */
import { roadPath } from "./edit";
import { ROAD_TYPES, type LineDoc, type MapDoc, type RoadTypeId } from "./types";

export const LIGHTS = 40;
export const ROUNDABOUT = 80;
export const CROSSING = 20;
/** A bridge costs this many times more than the same road on the ground. */
export const BRIDGE = 3;

interface Tally {
  metres: Partial<Record<RoadTypeId, number>>;
  high: number;
  signals: number;
  roundabout: number;
  crossing: number;
}

export function tally(m: MapDoc): Tally {
  const t: Tally = { metres: {}, high: 0, signals: 0, roundabout: 0, crossing: 0 };
  const meet = new Map<number, number>();
  for (const r of m.roads) {
    const len = roadPath(m, r).length;
    t.metres[r.type] = (t.metres[r.type] ?? 0) + len;
    if (r.bridge && r.type !== "rail") t.high += len * ROAD_TYPES[r.type].cost * (BRIDGE - 1);
    for (const id of [r.a, r.b]) meet.set(id, (meet.get(id) ?? 0) + 1);
  }
  for (const n of m.nodes) {
    if ((meet.get(n.id) ?? 0) > 2 && (n.control === "signals" || n.control === "roundabout")) t[n.control]++;
    if (n.crossing) t.crossing++;
  }
  return t;
}

/** Counts only what has been added since. Bulldozing is free, but nothing is refunded for what was already there. */
export function spent(before: Tally, m: MapDoc): number {
  const now = tally(m);
  const more = (a: number, b: number) => Math.max(0, a - b);
  let sum = more(now.high, before.high) + more(now.signals, before.signals) * LIGHTS + more(now.roundabout, before.roundabout) * ROUNDABOUT + more(now.crossing, before.crossing) * CROSSING;
  for (const [type, metres] of Object.entries(now.metres) as [RoadTypeId, number][]) sum += more(metres, before.metres[type] ?? 0) * ROAD_TYPES[type].cost;
  return Math.round(sum);
}

export const pounds = (k: number): string => (Math.abs(k) >= 1000 ? `£${(k / 1000).toFixed(k % 1000 ? 2 : 0).replace(/(\.\d)0$/, "$1")}m` : `£${k}k`);

export interface Prices {
  /** Multiplies the price of roads, and what a bridge costs on top. */
  road: number;
  bridge: number;
  junction: number;
  line: number;
}

/** What a line costs: stops and vehicles, and for a tram the rails as well. */
export function lineCost(l: LineDoc): number {
  const far = l.stops.reduce((sum, s, i) => sum + (i ? Math.hypot(s.x - l.stops[i - 1].x, s.y - l.stops[i - 1].y) : 0), 0);
  return Math.round((l.kind === "tram" ? 120 + far * 0.6 + 5400 / l.every : 40 + 3600 / l.every) + l.stops.length * 10);
}

/** What every road on the map would cost today. Railways are not the player's. */
export function price(m: MapDoc, at: Prices): number {
  const t = tally(m);
  let sum = t.high * at.road * at.bridge + (t.signals * LIGHTS + t.roundabout * ROUNDABOUT) * at.junction + t.crossing * CROSSING;
  for (const [type, metres] of Object.entries(t.metres) as [RoadTypeId, number][]) if (type !== "rail") sum += metres * ROAD_TYPES[type].cost * at.road;
  for (const l of m.lines ?? []) sum += lineCost(l) * at.line;
  return sum;
}

export const railLength = (m: MapDoc): number => m.roads.filter((r) => r.type === "rail").reduce((sum, r) => sum + roadPath(m, r).length, 0);
