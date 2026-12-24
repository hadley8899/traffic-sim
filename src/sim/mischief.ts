/** Cows, aliens and worse. Nothing here happens unless somebody asks for it. */
import { dist, makeRandom, wrap, type Pt } from "../model/geometry";
import type { Network, Seg } from "../net/network";
import type { Simulation } from "./simulation";
import type { Vehicle } from "./vehicle";

export type Trouble = "cows" | "ufo" | "tornado" | "meteor" | "rex";

/** A car in the air. */
export interface Cargo {
  car: Vehicle;
  x: number;
  y: number;
  h: number;
  /** Metres off the ground. */
  high: number;
  /** Where it was picked up, and how long ago. */
  t: number;
}

export interface Act {
  id: number;
  kind: Trouble;
  x: number;
  y: number;
  h: number;
  t: number;
  /** Cows: how far each has got across, and how far along the road. The herd waits for a gap. */
  herd: { across: number; along: number; pace: number }[];
  half: number;
  cargo: Cargo[];
  /** Where the UFO is going with a car. */
  to: Pt | null;
  /** The road it blocks. */
  blocks: { seg: Seg; s: number }[];
  net: Network | null;
}

const IMPACT = 1.6;
const REPAIR = 26;
const LONGEST: Record<Trouble, number> = { cows: 60, ufo: 14, tornado: 24, meteor: IMPACT + REPAIR, rex: 80 };

export class Mischief {
  acts: Act[] = [];
  /** Things to hear. */
  heard: (Trouble | "impact")[] = [];
  private nextId = 1;
  private random = makeRandom(77);

  /** Every place traffic has to stop for. */
  get blocks(): { seg: Seg; s: number }[] {
    return this.acts.flatMap((a) => a.blocks);
  }

  /** Sends some cows over a road picked at random. */
  cows(sim: Simulation, r: () => number): boolean {
    const roads = sim.net.links.filter((l) => !l.road.bridge && l.speed < 20 && l.len > 60);
    if (!roads.length) return false;
    const l = roads[Math.floor(r() * roads.length)];
    return this.add("cows", l.lanes[0].path.at(l.len / 2), sim);
  }

  add(kind: Trouble, p: Pt, sim: Simulation): boolean {
    if (this.acts.length >= 6) return false;
    const a: Act = { id: this.nextId++, kind, x: p.x, y: p.y, h: 0, t: 0, herd: [], half: 0, cargo: [], to: null, blocks: [], net: null };
    if (kind === "cows") {
      const road = nearestRoad(sim.net, p);
      if (!road) return false;
      Object.assign(a, { x: road.x, y: road.y, h: road.h, half: road.half });
      for (let i = 0; i < 7; i++) a.herd.push({ across: -road.half - 5 - i * 1.7 - this.random() * 2, along: (this.random() - 0.5) * 7, pace: 1.5 + this.random() * 0.5 });
    }
    if (kind === "rex") {
      // Comes in from the edge of the map and walks through the point.
      const far = Math.max(260, ...sim.gates.map((g) => dist(g.gate.node, p) + 60));
      a.h = this.random() * Math.PI * 2;
      a.x = p.x - Math.cos(a.h) * Math.min(far, 330);
      a.y = p.y - Math.sin(a.h) * Math.min(far, 330);
    }
    if (kind === "tornado") a.h = this.random() * Math.PI * 2;
    this.acts.push(a);
    this.heard.push(kind);
    return true;
  }

  step(sim: Simulation, dt: number): void {
    if (!this.acts.length) return;
    for (const a of this.acts) {
      a.t += dt;
      if (a.kind === "cows") this.walkCows(a, sim, dt);
      else if (a.kind === "ufo") this.flyUfo(a, sim, dt);
      else if (a.kind === "tornado") this.blow(a, sim, dt);
      else if (a.kind === "meteor") this.land(a, sim);
      else this.stomp(a, sim, dt);
      this.carry(a, sim, dt);
    }
    this.acts = this.acts.filter((a) => a.cargo.length || a.t < LONGEST[a.kind]);
  }

  private walkCows(a: Act, sim: Simulation, dt: number): void {
    if (a.net !== sim.net) this.block(a, sim, a.half + 2, 6);
    // They wait on the verge until the cars already there have gone.
    const front = Math.max(...a.herd.map((c) => c.across));
    const busy = front < -a.half + 1 && a.t < 9 && sim.cars.some((c) => !c.seg.bridge && dist(sim.poseOf(c, c.spec.length / 2), a) < 9);
    for (const c of a.herd) if (!busy || c.across < -a.half - 3) c.across += c.pace * dt;
    if (a.herd.every((c) => c.across > a.half + 2)) a.blocks = [];
    if (a.herd.every((c) => c.across > a.half + 16)) a.t = LONGEST.cows;
  }

  private land(a: Act, sim: Simulation): void {
    if (a.t < IMPACT) return;
    if (!a.half) {
      a.half = 7;
      this.heard.push("impact");
      // A copy, because lifting a car takes it out of the list.
      for (const c of [...sim.cars]) {
        const d = c.seg.bridge ? 99 : dist(sim.poseOf(c, c.spec.length / 2), a);
        if (d < 7) this.lift(a, c, sim);
        else if (d < 26) c.broken = sim.time + 4;
      }
    }
    if (a.t > IMPACT + REPAIR - 2) a.blocks = [];
    else if (a.net !== sim.net) this.block(a, sim, a.half, a.half + 3);
  }

  private flyUfo(a: Act, sim: Simulation, dt: number): void {
    if (a.t > 2.2 && a.t < 5 && !a.cargo.length && !a.to) {
      const near = sim.cars.filter((c) => c !== sim.wheel?.car && dist(sim.poseOf(c, c.spec.length / 2), a) < 45);
      near.sort((p, q) => dist(sim.poseOf(p, 0), a) - dist(sim.poseOf(q, 0), a));
      if (near[0]) this.lift(a, near[0], sim);
    }
    if (a.cargo.length && a.t > 6 && !a.to) {
      const l = sim.net.links[Math.floor(this.random() * sim.net.links.length)];
      if (l) a.to = l.lanes[0].path.at(l.len / 2);
    }
    const goal = a.to ?? (a.t > 6 ? { x: a.x + 400, y: a.y - 300 } : null);
    if (goal) {
      const d = dist(goal, a);
      const go = Math.min(d, 75 * dt);
      if (d > 0.1) {
        a.x += ((goal.x - a.x) / d) * go;
        a.y += ((goal.y - a.y) / d) * go;
      }
    }
  }

  private blow(a: Act, sim: Simulation, dt: number): void {
    a.h += (this.random() - 0.5) * 5 * dt;
    // It has a taste for traffic.
    let best: Vehicle | null = null;
    let near = 150;
    for (const c of [...sim.cars]) {
      const d = dist(sim.poseOf(c, 0), a);
      if (d < near && d > 12) {
        near = d;
        best = c;
      }
      if (d < 10 && a.t > 1.5 && a.t < 20 && a.cargo.length < 9 && c !== sim.wheel?.car) this.lift(a, c, sim);
    }
    if (best) {
      const p = sim.poseOf(best, 0);
      a.h += Math.max(-1.4, Math.min(1.4, wrap(Math.atan2(p.y - a.y, p.x - a.x) - a.h))) * dt;
    }
    a.x += Math.cos(a.h) * 13 * dt;
    a.y += Math.sin(a.h) * 13 * dt;
  }

  private stomp(a: Act, sim: Simulation, dt: number): void {
    a.x += Math.cos(a.h) * 9 * dt;
    a.y += Math.sin(a.h) * 9 * dt;
    for (const c of [...sim.cars]) {
      if (c === sim.wheel?.car) continue;
      const d = dist(sim.poseOf(c, c.spec.length / 2), a);
      if (d < 7 && !c.seg.bridge) this.lift(a, c, sim);
      else if (d < 26 && c.broken < sim.time) c.broken = sim.time + 1.2;
    }
  }

  private lift(a: Act, c: Vehicle, sim: Simulation): void {
    const p = sim.poseOf(c, c.spec.length / 2);
    if (!sim.take(c)) return;
    a.cargo.push({ car: c, x: p.x, y: p.y, h: p.h, high: 0.1, t: 0 });
  }

  /** Moves whatever is in the air, and puts it down somewhere with room. */
  private carry(a: Act, sim: Simulation, dt: number): void {
    a.cargo = a.cargo.filter((c) => {
      c.t += dt;
      if (a.kind === "ufo") {
        const over = a.to && dist(a, a.to) < 1;
        c.x = a.x;
        c.y = a.y;
        c.h += 0.7 * dt;
        c.high += (over ? -13 : 7) * dt;
        c.high = Math.min(18, c.high);
        if (over && c.high <= 0) {
          a.t = Math.max(a.t, 9);
          return !this.drop(c, sim, a);
        }
        return true;
      }
      if (a.kind === "tornado") {
        const spin = c.t * 3.4 + c.car.id;
        const r = 3 + c.high * 0.35;
        c.x += (a.x + Math.cos(spin) * r - c.x) * Math.min(1, dt * 6);
        c.y += (a.y + Math.sin(spin) * r - c.y) * Math.min(1, dt * 6);
        c.h += 6 * dt;
        c.high = c.t < 3.5 ? Math.min(20, c.high + 6 * dt) : c.high - 9 * dt;
        return c.high > 0 || !this.drop(c, sim);
      }
      // Kicked or blown into the air.
      c.x += Math.cos(c.car.id * 2.4) * 11 * dt;
      c.y += Math.sin(c.car.id * 2.4) * 11 * dt;
      c.h += 7 * dt;
      c.high = Math.max(0, 11 * c.t - 5 * c.t * c.t);
      return c.t < 2.2 || !this.drop(c, sim);
    });
  }

  private drop(c: Cargo, sim: Simulation, near?: Pt): boolean {
    return sim.putBack(c.car, near ?? c, this.random) || c.t > 20;
  }

  /** Finds every lane that runs through the trouble. */
  private block(a: Act, sim: Simulation, reach: number, back: number): void {
    a.net = sim.net;
    a.blocks = [];
    for (const seg of sim.net.segs) {
      if (seg.bridge) continue;
      const near = seg.path.nearest(a);
      if (near.d < (seg.kind === "lane" && a.kind === "cows" ? 1.9 + a.half : Math.min(reach, 5))) a.blocks.push({ seg, s: Math.max(0, near.s - back) });
    }
  }
}

export function nearestRoad(net: Network, p: Pt): { x: number; y: number; h: number; d: number; half: number } | null {
  let best: { x: number; y: number; h: number; d: number; half: number } | null = null;
  for (const r of net.roads) {
    if (r.road.bridge) continue;
    const q = r.full.nearest(p);
    if (!best || q.d < best.d) best = { x: q.x, y: q.y, h: r.full.at(q.s).h, d: q.d, half: r.half };
  }
  return best;
}
