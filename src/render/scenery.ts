/** Trees, houses and fields around the roads. Worked out from the map, so the same map always looks the same. */
import { offsetPts, Path, type Pt } from "../model/geometry";
import type { Network } from "../net/network";
import { block, house, sightAt, YARD, type Building, type Sight } from "./city";

export interface Tree extends Pt {
  r: number;
  tone: number;
}

export interface Field extends Pt {
  r: number;
  tone: number;
}

export interface Scenery {
  trees: Tree[];
  buildings: Building[];
  sights: Sight[];
  fields: Field[];
}

/** A repeatable random number for a place. */
function noise(x: number, y: number, k = 0): number {
  let h = Math.imul(x | 0, 374761393) ^ Math.imul(y | 0, 668265263) ^ Math.imul(k, 2147483647);
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}

/** Slow, rolling noise, for woods rather than evenly spread trees. */
function smooth(x: number, y: number, size: number, k: number): number {
  const fx = x / size;
  const fy = y / size;
  const ix = Math.floor(fx);
  const iy = Math.floor(fy);
  const ease = (t: number) => t * t * (3 - 2 * t);
  const u = ease(fx - ix);
  const v = ease(fy - iy);
  const top = noise(ix, iy, k) * (1 - u) + noise(ix + 1, iy, k) * u;
  const low = noise(ix, iy + 1, k) * (1 - u) + noise(ix + 1, iy + 1, k) * u;
  return top * (1 - v) + low * v;
}

const CELL = 24;

/** Quick answer to "how close is the nearest road?" */
class Near {
  private cells = new Map<string, { x: number; y: number; r: number }[]>();
  add(x: number, y: number, r: number): void {
    const key = `${Math.floor(x / CELL)},${Math.floor(y / CELL)}`;
    const list = this.cells.get(key);
    if (list) list.push({ x, y, r });
    else this.cells.set(key, [{ x, y, r }]);
  }
  /** Clear space around a point, up to about two cells. */
  room(x: number, y: number): number {
    let best = CELL * 1.5;
    const cx = Math.floor(x / CELL);
    const cy = Math.floor(y / CELL);
    for (let i = -2; i <= 2; i++)
      for (let j = -2; j <= 2; j++)
        for (const p of this.cells.get(`${cx + i},${cy + j}`) ?? []) best = Math.min(best, Math.hypot(p.x - x, p.y - y) - p.r);
    return best;
  }
}

export function makeScenery(net: Network): Scenery {
  const near = new Near();
  let x0 = -320;
  let y0 = -240;
  let x1 = 320;
  let y1 = 240;
  for (const s of net.roads) {
    for (let d = 0; d <= s.full.length; d += 5) {
      const p = s.full.at(d);
      near.add(p.x, p.y, s.half);
      x0 = Math.min(x0, p.x);
      y0 = Math.min(y0, p.y);
      x1 = Math.max(x1, p.x);
      y1 = Math.max(y1, p.y);
    }
  }
  for (const j of net.junctions.values()) near.add(j.node.x, j.node.y, j.ring ? j.ring.outer + 3 : j.arms.length > 1 ? 14 : 4);

  for (const s of net.rails) {
    for (let d = 0; d <= s.full.length; d += 5) {
      const p = s.full.at(d);
      near.add(p.x, p.y, s.half + 1);
    }
  }
  for (const r of net.doc.rivers ?? []) {
    const path = new Path(r.pts);
    for (let d = 0; d <= path.length; d += 7) {
      const p = path.at(d);
      near.add(p.x, p.y, r.width / 2 + 5);
    }
  }

  // What stands at the ends of roads, kept clear of any road that has been drawn through it.
  const sights: Sight[] = [];
  for (const g of net.gates) {
    if (!g.node.mark) continue;
    const s = net.roads.find((r) => r.road.a === g.node.id || r.road.b === g.node.id);
    if (!s) continue;
    const h = s.road.a === g.node.id ? s.full.at(0).h + Math.PI : s.full.at(s.full.length).h;
    const sight = sightAt(g.node, h);
    if (sight && near.room(g.node.x + Math.cos(h) * YARD, g.node.y + Math.sin(h) * YARD) > 12) {
      sight.parts = sight.parts.filter((b) => near.room(b.x, b.y) > Math.min(b.w, b.d) / 2 + 1);
      sights.push(sight);
    }
  }
  for (const s of sights) near.add(s.x, s.y, 30);

  // Houses line the slower roads, with taller blocks where the most roads meet.
  const hubs = [...net.junctions.values()].filter((j) => j.arms.length > 2 && !j.rail);
  const busy = (p: Pt) => hubs.reduce((n, j) => n + Math.max(0, 1 - Math.hypot(j.node.x - p.x, j.node.y - p.y) / 190), 0);
  const buildings: Building[] = sights.flatMap((s) => s.parts);
  for (const s of net.roads) {
    if (s.type.mph > 30 || s.road.bridge || s.type.id === "slip" || s.centre.length < 2) continue;
    for (const side of [1, -1]) {
      const line = new Path(offsetPts(s.centre, side * (s.half + 14)));
      for (let d = 14; d < line.length - 12; d += 19) {
        const p = line.at(d);
        const roll = noise(p.x, p.y, 3);
        if (roll < 0.22) continue;
        const w = 10 + noise(p.x, p.y, 4) * 5;
        const depth = 8 + noise(p.x, p.y, 5) * 3;
        if (near.room(p.x, p.y) < 7.5) continue;
        const tall = busy(p);
        if (tall > 1.5 && roll > 0.42) buildings.push(block(p, w + 3, depth + 2.5, Math.min(17, 7 + tall * 2 + noise(p.x, p.y, 15) * 5), noise(p.x, p.y, 16)));
        else buildings.push(house(p, w, depth, noise(p.x, p.y, 16)));
        near.add(p.x, p.y, 8.5);
      }
    }
  }

  const trees: Tree[] = [];
  const pad = 220;
  const step = Math.max(10, Math.sqrt(((x1 - x0 + pad * 2) * (y1 - y0 + pad * 2)) / 14000));
  for (let gx = Math.floor((x0 - pad) / step); gx <= (x1 + pad) / step; gx++) {
    for (let gy = Math.floor((y0 - pad) / step); gy <= (y1 + pad) / step; gy++) {
      const x = (gx + noise(gx, gy, 1)) * step;
      const y = (gy + noise(gx, gy, 2)) * step;
      const wood = smooth(x, y, 90, 7) * 0.7 + smooth(x, y, 35, 8) * 0.3;
      if (noise(gx, gy, 9) > (wood > 0.62 ? 0.85 : wood > 0.5 ? 0.22 : 0.035)) continue;
      const r = 2 + noise(gx, gy, 6) * 2.6;
      if (near.room(x, y) < r + 2.5) continue;
      trees.push({ x, y, r, tone: Math.floor(noise(gx, gy, 10) * 4) });
    }
  }
  trees.sort((a, b) => a.y - b.y);

  const fields: Field[] = [];
  for (let gx = Math.floor((x0 - pad) / 120); gx <= (x1 + pad) / 120; gx++)
    for (let gy = Math.floor((y0 - pad) / 120); gy <= (y1 + pad) / 120; gy++)
      fields.push({ x: (gx + noise(gx, gy, 11)) * 120, y: (gy + noise(gx, gy, 12)) * 120, r: 60 + noise(gx, gy, 13) * 70, tone: noise(gx, gy, 14) > 0.5 ? 1 : 0 });
  return { trees, buildings, sights, fields };
}
