/**
 * Drives the traffic. No drawing and no browser code, so it can be tested on its own.
 *
 * Cars follow the one in front (the Intelligent Driver Model). To cross a junction a car claims its turn,
 * and it can only claim one that nobody in its way has claimed. Giving way, lights and roundabouts are all
 * rules about who may claim first, so cars never drive through each other.
 */
import { makeRandom, type Pose } from "../model/geometry";
import type { Conflict, Gate, Junction, Link, Network, Seg } from "../net/network";
import { findRoutes, type Routes } from "./routes";
import { VEHICLES, type Hold, type Kind, type Vehicle } from "./vehicle";

export const DT = 1 / 30;
export const MAX_CARS = 2500;
const BRAKE = 2.6;
const HARDEST = 9;
const stopFor = (pending: Conflict[]): number => Math.min(Infinity, ...pending.map((x) => x.a0 - 0.5));
/** Gap between queuing cars, metres. */
const GAP = 1.8;
/** Following distance, seconds. */
const HEADWAY = 1.15;
const AMBER = 3;
const ALL_RED = 1.6;

export interface GateState {
  gate: Gate;
  /** Cars waiting to get in because the road is full. */
  queue: number;
  due: number;
  /** Nowhere to go from here. */
  cutOff: boolean;
}

export interface Stats {
  cars: number;
  /** 0 to 100: how fast traffic is moving against how fast it would like to. */
  flow: number;
  perMinute: number;
  waiting: number;
  arrived: number;
  /** Average seconds lost per trip. */
  delay: number;
}

export class Simulation {
  net: Network;
  cars: Vehicle[] = [];
  gates: GateState[] = [];
  routes: Routes = new Map();
  time = 0;
  /** Multiplies the traffic at every entrance. */
  demand = 1;
  arrived = 0;
  lost = 0;
  private flow = 1;
  private delay = 0;
  private recent: number[] = [];
  private random: () => number;
  private nextId = 1;
  private tick = 0;
  private claims = 0;
  /** Cars part-way through changing lanes. */
  private ghosts = 0;

  constructor(net: Network, seed = 1) {
    this.net = net;
    this.random = makeRandom(seed);
    this.setGates();
    this.routes = findRoutes(net);
  }

  private setGates(): void {
    const old = new Map(this.gates.map((g) => [g.gate.node.id, g]));
    this.gates = this.net.gates.map((gate) => {
      const was = old.get(gate.node.id);
      return { gate, queue: was?.queue ?? 0, due: was?.due ?? this.random() * 0.7, cutOff: false };
    });
  }

  /** Swaps in a changed road network, keeping every car that still has a road under it. */
  setNetwork(net: Network): void {
    const before = this.net;
    this.net = net;
    for (const l of net.links) {
      const was = before.links.find((o) => o.road.id === l.road.id && o.dir === l.dir);
      if (was) l.flow = was.flow;
    }
    for (const [id, j] of net.junctions) {
      const was = before.junctions.get(id)?.signal;
      if (was && j.signal && was.phases.length === j.signal.phases.length) Object.assign(j.signal, { phase: was.phase, stage: was.stage, timer: was.timer });
    }
    this.setGates();
    this.routes = findRoutes(net);
    const lanes = net.segs.filter((s) => s.kind === "lane");
    this.cars = this.cars.filter((c) => {
      const same = net.byKey.get(c.seg.key);
      const p = c.seg.path.at(Math.min(c.s, c.seg.len));
      let seg: Seg | null = null;
      let s = c.s;
      if (same && Math.hypot(same.path.at(0).x - c.seg.path.at(0).x, same.path.at(0).y - c.seg.path.at(0).y) < 25) {
        // The road has been stretched or nudged, so the car moves with it.
        seg = same;
        s = c.s * (same.len / c.seg.len);
      } else {
        let best = 3;
        for (const lane of lanes) {
          const near = lane.path.nearest(p);
          if (near.d >= best || Math.cos(lane.path.at(near.s).h - p.h) < 0.8) continue;
          best = near.d;
          seg = lane;
          s = near.s;
        }
      }
      if (!seg) return false;
      c.ghost = null;
      c.trail = c.trail.map((t) => net.byKey.get(t.key)).filter((t): t is Seg => !!t);
      if (seg !== same) c.trail = [];
      c.seg = seg;
      c.s = s;
      c.plan = [];
      c.wants = null;
      const link = seg.link ?? net.links.find((l) => l.road.id === c.next?.road.id && l.dir === c.next.dir);
      if (!link) return false;
      c.link = link;
      // A car part-way over a junction still has its claim on the turn it is on.
      c.holds = seg.kind === "turn" ? [{ turn: seg, start: c.odo - c.s, order: ++this.claims, pending: [], stop: Infinity }] : [];
      if (seg.kind === "lane") return this.choose(c);
      c.next = link;
      return true;
    });
    for (const c of this.cars) for (const h of c.holds) h.turn.holders.push(c);
  }

  /** Picks the next road for a car, and a new destination if the old one cannot be reached. */
  private choose(c: Vehicle): boolean {
    let way = this.routes.get(c.dest)?.[c.link.idx];
    if (!way) {
      const dest = this.pickDest(c.origin, c.link);
      if (dest === null) return false;
      c.dest = dest;
      way = this.routes.get(dest)![c.link.idx]!;
    }
    c.next = way.next;
    return true;
  }

  private pickDest(origin: number, from: Link): number | null {
    const shares = this.gates.find((g) => g.gate.node.id === origin)?.gate.node.to;
    const options: { id: number; w: number }[] = [];
    let total = 0;
    for (const { gate } of this.gates) {
      const id = gate.node.id;
      if (id === origin || !this.routes.get(id)?.[from.idx]) continue;
      const w = shares ? (shares[id] ?? 0) : (gate.node.pull ?? 1) * Math.max(0.2, gate.type.inflow / 10);
      if (w <= 0) continue;
      options.push({ id, w });
      total += w;
    }
    let r = this.random() * total;
    for (const o of options) if ((r -= o.w) <= 0) return o.id;
    return options.length ? options[options.length - 1].id : null;
  }

  step(): void {
    const dt = DT;
    this.tick++;
    this.time += dt;
    for (const j of this.net.junctions.values()) if (j.signal) this.runSignal(j, dt);
    this.sortCars();
    this.spawn(dt);
    this.ghosts = 0;
    for (const c of this.cars) if (c.ghost) this.ghosts++;
    for (const c of this.cars) this.lookAhead(c);
    for (const c of this.cars) if (c.holds.length) this.recheck(c);
    for (const c of this.cars) c.a = this.accelFor(c);
    for (const c of this.cars) if ((c.id + this.tick) % 8 === 0) this.changeLane(c);
    let i = 0;
    while (i < this.cars.length) {
      if (this.move(this.cars[i], dt)) i++;
      else {
        this.cars[i] = this.cars[this.cars.length - 1];
        this.cars.pop();
      }
    }
    if (this.tick % 15 === 0) this.measure();
    if (this.tick % 90 === 0) this.routes = findRoutes(this.net);
  }

  private sortCars(): void {
    for (const s of this.net.segs) {
      s.cars.length = 0;
      s.tails.length = 0;
    }
    for (const c of this.cars) {
      c.seg.cars.push(c);
      let at = c.s - c.spec.length;
      for (const t of c.trail) {
        if (at >= 0) break;
        at += t.len;
        t.tails.push({ car: c, at });
      }
    }
    for (const s of this.net.segs) if (s.cars.length > 1) s.cars.sort((p, q) => q.s - p.s || p.id - q.id);
  }

  // --- Lights -------------------------------------------------------------

  private runSignal(j: Junction, dt: number): void {
    const sig = j.signal!;
    if (!sig.phases.length) return;
    sig.timer += dt;
    const green = j.node.green ?? 14;
    if (sig.stage === "green") {
      let end = sig.timer >= green;
      if (j.node.smart ?? true) {
        const wanted = (phase: number) => sig.phases[phase].some((a) => j.arms[a].in!.lanes.some((l) => l.cars.some((c) => l.len - c.s < 45)));
        const others = sig.phases.some((_, i) => i !== sig.phase && wanted(i));
        sig.idle = wanted(sig.phase) ? 0 : sig.idle + dt;
        end = others && ((sig.idle > 1.2 && sig.timer > 3) || sig.timer >= green);
      }
      if (end && sig.phases.length > 1) this.setStage(j, "amber");
    } else if (sig.stage === "amber" && sig.timer >= AMBER) this.setStage(j, "red");
    else if (sig.stage === "red" && sig.timer >= ALL_RED) {
      for (let n = 0; n < sig.phases.length; n++) {
        sig.phase = (sig.phase + 1) % sig.phases.length;
        if (!(j.node.smart ?? true)) break;
        if (sig.phases[sig.phase].some((a) => j.arms[a].in!.lanes.some((l) => l.cars.some((c) => l.len - c.s < 45)))) break;
      }
      this.setStage(j, "green");
    }
  }

  private setStage(j: Junction, stage: "green" | "amber" | "red"): void {
    j.signal!.stage = stage;
    j.signal!.timer = 0;
    j.signal!.idle = 0;
  }

  lightFor(j: Junction, arm: number): "green" | "amber" | "red" {
    const s = j.signal!;
    return s.phases[s.phase]?.includes(arm) ? s.stage : "red";
  }

  // --- Arrivals -----------------------------------------------------------

  private spawn(dt: number): void {
    for (const g of this.gates) {
      const link = g.gate.enter;
      if (!link || link.road.closed) continue;
      const rate = ((g.gate.node.inflow ?? g.gate.type.inflow) * this.demand) / 60;
      if (rate <= 0) {
        g.queue = 0;
        continue;
      }
      g.due -= dt * rate;
      while (g.due <= 0) {
        g.queue = Math.min(g.queue + 1, 200);
        // Bunched a little, like real traffic, but never wildly.
        g.due += 0.35 - 0.65 * Math.log(1 - this.random() * 0.98);
      }
      if (g.queue > 0 && this.cars.length < MAX_CARS && this.enter(g, link)) g.queue--;
    }
  }

  private enter(g: GateState, link: Link): boolean {
    const dest = this.pickDest(g.gate.node.id, link);
    g.cutOff = dest === null;
    if (dest === null) {
      g.queue = 0;
      return false;
    }
    const next = this.routes.get(dest)![link.idx]!.next;
    const good = this.lanesFor(link, next);
    let lane: Seg | null = null;
    let room = 0;
    for (const l of link.lanes) {
      const last = l.cars[l.cars.length - 1];
      const free = (last ? last.s - last.spec.length : 200) + (good.includes(l) ? 25 : 0) + this.random() * 10;
      if ((!last || last.s - last.spec.length > 8 + last.v * 0.4) && free > room) {
        room = free;
        lane = l;
      }
    }
    if (!lane) return false;
    const kind = this.pickKind();
    const spec = VEHICLES[kind];
    const last = lane.cars[lane.cars.length - 1];
    const car: Vehicle = {
      id: this.nextId++, spec, colour: Math.floor(this.random() * 1000), mood: 0.92 + this.random() * 0.2,
      seg: lane, s: 0.1, v: 0, a: 0, odo: 0.1, trail: [], plan: [], holds: [], link, next, dest, origin: g.gate.node.id, born: this.time,
      slide: 0, ghost: null, laneWait: 1, wants: null, why: "", waiting: -1, stuck: 0, boxed: false, broken: 0,
    };
    car.v = Math.min(this.paceOn(car, lane), last ? last.v + 3 : Infinity) * 0.9;
    this.cars.push(car);
    lane.cars.push(car);
    return true;
  }

  private pickKind(): Kind {
    let r = this.random();
    for (const k of Object.keys(VEHICLES) as Kind[]) if ((r -= VEHICLES[k].share) <= 0) return k;
    return "car";
  }

  // --- Looking ahead ------------------------------------------------------

  private paceOn(c: Vehicle, seg: Seg): number {
    const limit = seg.link ? seg.link.speed : seg.vmax;
    // Lorries hold back on fast roads but keep up in town.
    const pace = limit > 20 ? c.spec.pace : Math.max(c.spec.pace, 0.95);
    return Math.min(limit * pace * c.mood, seg.vmax * (seg.kind === "lane" ? 1.1 : 1));
  }

  /** The lanes of a road that lead to the next one. */
  lanesFor(link: Link, next: Link | null): Seg[] {
    if (!next) return link.lanes;
    return link.lanes.filter((l) => l.outs.some((o) => o.reach.has(next)));
  }

  /** Works out the way for the next few seconds and claims junctions when close enough. */
  private lookAhead(c: Vehicle): void {
    const range = 12 + c.v * 2 + (c.v * c.v) / (2 * BRAKE);
    let d = c.seg.len - c.s;
    let from = c.seg;
    let target = c.seg.kind === "lane" ? c.next : (c.next ?? c.link);
    c.boxed = false;
    let open = true;
    for (let i = 0; d < range && i < 8; i++) {
      let seg = c.plan[i];
      if (!seg) {
        const found = this.follow(from, target, c);
        if (!found) break;
        seg = found;
        c.plan.push(seg);
      }
      if (seg.kind === "turn" && open && !c.holds.some((h) => h.turn === seg)) open = this.claim(c, seg, d);
      if (seg.kind === "lane") target = this.routes.get(c.dest)?.[seg.link!.idx]?.next ?? null;
      d += seg.len;
      from = seg;
    }
  }

  private follow(from: Seg, target: Link | null, c: Vehicle): Seg | null {
    if (from.kind === "turn") return from.to;
    if (!target) return null;
    if (from.kind === "ring") return from.outs.find((o) => o.to!.link === target) ?? from.outs.find((o) => o.to!.kind === "ring") ?? null;
    let best: Seg | null = null;
    let score = -Infinity;
    for (const o of from.outs) {
      if (!o.reach.has(target)) continue;
      let v = -o.to!.cars.length;
      const after = o.to!.link ? this.routes.get(c.dest)?.[o.to!.link.idx]?.next : null;
      if (after && o.to!.outs.some((t) => t.reach.has(after))) v += 6;
      if (v > score) {
        score = v;
        best = o;
      }
    }
    return best;
  }

  // --- Junctions ----------------------------------------------------------

  /** How far a car's front is past the start of a turn. Negative while it is still on its way. */
  private progress(h: Hold, c: Vehicle): number {
    return c.odo - h.start;
  }

  /** How far from the line a car makes up its mind: just enough to stop comfortably. */
  private decideAt(c: Vehicle): number {
    return (c.v * c.v) / (2 * BRAKE) + c.v * 0.8 + 5;
  }

  /** Asks to cross. Returns true if the car may go. */
  private claim(c: Vehicle, turn: Seg, d: number): boolean {
    const grant = (pending: Conflict[] = []) => {
      c.why = "";
      c.holds.push({ turn, start: c.odo + d, order: ++this.claims, pending, stop: stopFor(pending) });
      turn.holders.push(c);
      c.waiting = -1;
      return true;
    };
    const no = (why: Vehicle["why"]) => {
      c.why = why;
      return false;
    };
    if (d > this.decideAt(c)) return false;
    if (d < 4 && c.v < 1 && c.waiting < 0) c.waiting = this.time;
    // Queue in order: the car in front must have its own claim first.
    const lane = turn.from!;
    for (const ahead of lane.cars) {
      if (ahead === c || (c.seg === lane && ahead.s <= c.s)) break;
      if (!ahead.holds.some((h) => h.turn.from === lane) || ahead.broken > this.time) return no("queue");
    }
    const j = turn.junction!;
    let amber = false;
    if (j.signal) {
      const light = this.lightFor(j, turn.arm);
      if (light === "red") return no("light");
      if (light === "amber") {
        amber = true;
        const turning = turn.prio < 3 && c.waiting >= 0;
        if (!turning && d > (c.v * c.v) / (2 * 4.5)) return no("light");
      }
    }
    if (!turn.conflicts.length) return grant();
    if (turn.to!.kind === "lane" || turn.from!.kind === "lane") {
      if (!this.roomAfter(c, turn)) {
        c.boxed = true;
        return no("full");
      }
    }
    if (turn.from!.kind === "lane" && turn.to!.kind === "ring" && this.ringFull(j, turn.to!.lane)) return no("full");
    // At lights, a car turning right pulls forward and waits in the middle for a gap.
    const wait = j.signal && turn.prio === 2 ? turn.conflicts.filter((x) => j.signal!.phases[j.signal!.phase].includes(x.other.arm) && x.a0 > 4) : [];
    const pending: Conflict[] = [];
    for (const x of turn.conflicts) {
      if (this.clear(c, d, turn, x, amber)) continue;
      if (!wait.includes(x)) return no("gap");
      pending.push(x);
    }
    return grant(pending.length ? wait : []);
  }

  /** Can this car cross one particular stream of traffic now? */
  private clear(c: Vehicle, d: number, turn: Seg, x: Conflict, amber: boolean): boolean {
    for (const u of x.other.holders) if (u !== c && this.inTheWay(c, d, turn, x, u)) return false;
    const j = turn.junction!;
    const o = x.other;
    if (o.prio < turn.prio || !o.from) return true;
    if (j.signal && (amber || this.lightFor(j, o.arm) !== "green") && o.arm >= 0) return true;
    const patience = c.waiting < 0 ? 0 : this.time - c.waiting;
    const margin = patience > 25 ? 0.2 : patience > 12 ? 0.6 : 1;
    for (const u of o.from.cars) {
      if (u.plan[0] !== o || u.holds.some((h) => h.turn === o) || u.broken > this.time) continue;
      const away = o.from.len - u.s;
      if (o.prio === turn.prio) {
        // Same importance: whoever stopped first.
        const first = c.waiting < 0 || u.waiting < c.waiting || (u.waiting === c.waiting && u.id < c.id);
        return !(u.waiting >= 0 && !u.boxed && away < 5 && first);
      }
      if (u.boxed && u.v < 1) return true;
      // Nobody rolls out in front of someone who has already waited their turn.
      if (u.waiting >= 0 && away < 5 && this.time - u.waiting > 3 && (c.waiting < 0 || u.waiting < c.waiting + 20)) return false;
      const eta = (away + x.b0) / Math.max(u.v, 1.5);
      const go = Math.max(0, d + (x.merge ? x.a0 + 4 : x.a1 + c.spec.length));
      const a = c.spec.accel * 0.85;
      // Joining a busy lane, drivers get bolder the longer they wait, and the lane makes room.
      const nerve = x.merge ? Math.max(0.35, ((o.from!.link?.speed ?? 0) > 20 ? 0.75 : 1) - patience / 15) : 1;
      return eta >= (-c.v + Math.sqrt(c.v * c.v + 2 * a * go)) / a * nerve + margin * nerve;
    }
    return true;
  }

  /** Too many cars going round already: letting more on would lock it up. */
  private ringFull(j: Junction, lane: number): boolean {
    let used = 0;
    let room = 0;
    const seen = new Set<Seg>();
    for (const t of j.turns) {
      for (const s of [t, t.to!]) {
        if (seen.has(s) || s.lane !== lane || s.kind === "lane" || (s.kind === "turn" && s.from!.kind === "lane")) continue;
        seen.add(s);
        if (s.kind === "ring" || s.to!.kind === "ring") room += s.len;
        for (const c of s.cars) used += c.spec.length + GAP;
      }
    }
    return used > room * 0.6;
  }

  /** Checks again for a gap while waiting in the middle. */
  private recheck(c: Vehicle): void {
    for (const h of c.holds) {
      if (!h.pending.length) continue;
      const at = this.progress(h, c);
      const amber = this.lightFor(h.turn.junction!, h.turn.arm) !== "green";
      if (c.v < 1 && c.waiting < 0) c.waiting = this.time;
      if (h.pending.every((x) => this.clear(c, -at, h.turn, x, amber))) {
        h.pending = [];
        h.stop = Infinity;
        h.order = ++this.claims;
        c.waiting = -1;
      }
    }
  }

  private inTheWay(c: Vehicle, d: number, turn: Seg, x: Conflict, u: Vehicle): boolean {
    const h = u.holds.find((o) => o.turn === x.other);
    // Cars waiting in the middle have not crossed this stream yet, and will not until it is clear.
    if (!h || h.pending.some((p) => p.other === turn)) return false;
    const at = this.progress(h, u);
    if (at - u.spec.length > x.b1) return false;
    if (x.merge && u.v > 1.5) {
      // Following someone into the same lane is fine if they are clearly ahead.
      const mine = d + turn.len;
      const theirs = x.other.len - at;
      if (theirs + u.spec.length + 3 + c.v * 0.5 < mine) return false;
      // Or to go in front of someone with plenty of room to ease off. The longer the wait, the tighter the gap.
      const wait = c.waiting < 0 ? 0 : Math.min(1, (this.time - c.waiting) / 12);
      const joinAt = c.v * c.v + 2 * c.spec.accel * 0.8 * mine;
      const ease = Math.max(0, u.v * u.v - joinAt) / (2 * (3 + wait * 1.5));
      if (at < 0 && theirs - mine > c.spec.length + 3 + u.v * (0.8 - wait * 0.45) + ease) return false;
    }
    // It will be gone by the time this car gets there. `accelFor` brakes if that turns out wrong.
    if (!x.merge && !h.pending.length && u.v > 2.5 && u.a > -1 && at > -12) {
      const gone = (x.b1 + u.spec.length - at) / u.v;
      const a = c.spec.accel;
      const reach = (-c.v + Math.sqrt(c.v * c.v + 2 * a * Math.max(0, d + x.a0))) / a;
      if (reach > gone + 0.5) return false;
    }
    return true;
  }

  /** Is there space to get right across, so the car does not block the junction? */
  private roomAfter(c: Vehicle, turn: Seg): boolean {
    const to = turn.to!;
    let need = c.spec.length + GAP;
    for (const o of turn.junction!.turns) {
      if (o.to !== to) continue;
      for (const u of o.holders) if (u !== c && u.seg !== to) need += u.spec.length + GAP;
    }
    const last = to.cars[to.cars.length - 1];
    if (!last) return need <= Math.max(to.len, c.spec.length + GAP + 0.1);
    if (last.v > 5) return true;
    const free = last.s - last.spec.length + last.v * 1.2;
    return free >= Math.min(need, to.len * 0.95);
  }

  // --- Driving ------------------------------------------------------------

  private idm(c: Vehicle, want: number, gap: number, lead: number): number {
    const a = c.spec.accel;
    const free = 1 - (c.v / Math.max(want, 0.5)) ** 4;
    if (gap === Infinity) return a * Math.max(free, -1.6);
    const wish = GAP + Math.max(0, c.v * HEADWAY + (c.v * (c.v - lead)) / (2 * Math.sqrt(a * BRAKE)));
    return a * (Math.max(free, -1.6) - (wish / Math.max(gap, 0.1)) ** 2);
  }

  private accelFor(c: Vehicle): number {
    if (c.broken > this.time) return -4;
    const want = this.paceOn(c, c.seg);
    let a = this.idm(c, want, Infinity, 0);
    const see = (gap: number, v: number) => (a = Math.min(a, this.idm(c, want, gap, v)));
    const here = c.seg.cars.indexOf(c);
    let found = false;
    if (here > 0) {
      const u = c.seg.cars[here - 1];
      see(u.s - u.spec.length - c.s, u.v);
      found = true;
    } else {
      for (const t of c.seg.tails) if (t.car !== c) see(t.at - c.s, t.car.v);
    }
    if (this.ghosts) {
      // A car part-way through a lane change takes up both lanes.
      for (const u of c.seg.link?.lanes ?? []) {
        for (const g of u.cars) if (g.ghost === c.seg && g.s > c.s && g !== c) see(g.s - g.spec.length - c.s, g.v);
      }
      if (c.ghost) for (const g of c.ghost.cars) if (g.s > c.s) see(g.s - g.spec.length - c.s, g.v);
    }
    let d = c.seg.len - c.s;
    const range = 25 + c.v * 3 + (c.v * c.v) / (2 * BRAKE);
    const slowFor = (seg: Seg, at: number) => {
      const top = this.paceOn(c, seg);
      const need = (c.v * c.v - top * top) / (2 * Math.max(at, 0.5));
      if (need > 1.3) a = Math.min(a, -need);
    };
    for (const h of c.holds) {
      const at = this.progress(h, c);
      for (const x of h.turn.conflicts) {
        const room = x.a0 - 1 - at;
        if (x.merge || room < -1 || room > (c.v * c.v) / 6 + 2) continue;
        for (const u of x.other.holders) {
          const o = u.holds.find((q) => q.turn === x.other)!;
          if (o.order < h.order && !o.pending.some((q) => q.other === h.turn) && this.progress(o, u) - u.spec.length < x.b1) see(Math.max(room + GAP - 0.5, 0.1), 0);
        }
      }
    }
    for (const h of c.holds) if (h.pending.length) see(Math.max(h.stop - this.progress(h, c) + GAP - 0.3, 0.1), 0);
    for (const seg of c.plan) {
      if (d > range) break;
      if (seg.kind === "turn") {
        this.watchBeside(c, seg, d, see);
        a = Math.min(a, this.polite(c, seg, d));
        const held = c.holds.some((h) => h.turn === seg);
        if (!held) {
          if (d < this.decideAt(c)) see(Math.max(d + GAP - 0.6, 0.1), 0);
          break;
        }
        this.watchMerge(c, seg, d + seg.len, see);
      }
      slowFor(seg, d);
      if (!found && seg.kind !== "turn") for (const t of seg.tails) if (t.car !== c) see(d + t.at, t.car.v);
      if (!found && seg.cars.length) {
        const u = seg.cars[seg.cars.length - 1];
        if (u !== c) {
          see(d + u.s - u.spec.length, u.v);
          found = true;
        }
      }
      if (found && seg.kind === "lane") break;
      d += seg.len;
    }
    if (c.seg.kind === "turn") {
      this.watchBeside(c, c.seg, -c.s, see);
      this.watchMerge(c, c.seg, c.seg.len - c.s, see);
    }
    // In the wrong lane with the junction coming up: be ready to stop and wait for a space.
    if (!c.plan.length && c.seg.kind === "lane" && c.next && d < this.decideAt(c)) see(Math.max(c.seg.len - c.s + GAP - 0.6, 0.1), 0);
    return Math.max(Math.min(a, this.letIn(c, want)), -HARDEST);
  }

  /** Follows cars from other roads that are joining the same lane just ahead. */
  private watchMerge(c: Vehicle, seg: Seg, mine: number, see: (gap: number, v: number) => void): void {
    for (const x of seg.conflicts) {
      if (!x.merge) continue;
      for (const u of x.other.holders) {
        const h = u.holds.find((o) => o.turn === x.other);
        // A car waiting for this one to go is not in front of it.
        if (!h || u === c || h.pending.some((p) => p.other === seg)) continue;
        const theirs = x.other.len - this.progress(h, u);
        if (theirs < mine && theirs > -u.spec.length) see(mine - theirs - u.spec.length, u.v);
      }
    }
  }

  /** Someone setting off from the same line on another turn is still in front until the two part. */
  private watchBeside(c: Vehicle, seg: Seg, d: number, see: (gap: number, v: number) => void): void {
    for (const b of seg.beside) {
      for (const u of b.other.cars) {
        const tail = u.s - u.spec.length;
        if (u !== c && tail < b.until && d + u.s > 0 && !(d + u.s === 0 && u.id > c.id)) see(d + tail, u.v);
      }
    }
  }

  /** Now and then a driver on the main road eases off to let in someone who has been waiting to join. */
  private polite(c: Vehicle, turn: Seg, d: number): number {
    if (c.id % 3 || d < 12 || c.v < 6) return Infinity;
    for (const x of turn.conflicts) {
      if (!x.merge || x.other.prio >= turn.prio) continue;
      const u = x.other.from!.cars[0];
      if (!u || u.waiting < 0 || this.time - u.waiting < 2 || u.plan[0] !== x.other || u.boxed) continue;
      const need = (c.v * c.v - 25) / (2 * d);
      if (need < 2.2) return need > 0.5 ? -need : Infinity;
    }
    return Infinity;
  }

  /** Leaves a gap for a car in the next lane that needs to move over. */
  private letIn(c: Vehicle, want: number): number {
    const link = c.seg.link;
    if (!link || link.lanes.length < 2) return Infinity;
    let a = Infinity;
    for (const k of [c.seg.lane - 1, c.seg.lane + 1]) {
      const lane = link.lanes[k];
      if (!lane) continue;
      for (const u of lane.cars) {
        if (u.wants !== c.seg || u.broken > this.time) continue;
        const gap = u.s - u.spec.length - c.s;
        // Someone stranded where the lane runs out: one driver in three eases off well before.
        if (u.v < 2 && c.v > 6 && gap > 12 && gap < 110 && c.id % 3 === 0) {
          const need = (c.v * c.v - 16) / (2 * gap);
          if (need < 2.4 && need > 0.5) a = Math.min(a, -need);
        }
        if (gap < 0.5 || gap > 22) continue;
        a = Math.min(a, Math.max(this.idm(c, want, gap, u.v), -1.8));
      }
    }
    return a;
  }

  // --- Lanes --------------------------------------------------------------

  private changeLane(c: Vehicle): void {
    const link = c.seg.link;
    c.wants = null;
    if (!link || link.lanes.length < 2 || c.ghost || c.s < c.spec.length + 1 || c.broken > this.time) return;
    if (c.holds.some((h) => h.turn.from === c.seg)) return;
    const good = this.lanesFor(link, c.next);
    const right = !good.length || good.includes(c.seg);
    const left = c.seg.len - c.s;
    if (!right) {
      let to = c.seg.lane;
      for (const g of good) if (to === c.seg.lane || Math.abs(g.lane - c.seg.lane) < Math.abs(to - c.seg.lane)) to = g.lane;
      const hops = Math.abs(to - c.seg.lane);
      // Leave it as late as a real driver would, but not later.
      if (left > 60 + hops * (40 + c.v * 6)) return this.overtake(c, link, null);
      const lane = link.lanes[c.seg.lane + Math.sign(to - c.seg.lane)];
      c.wants = lane;
      const urgent = left < 30 + c.v * 2;
      if (this.canMove(c, lane, urgent ? 5 : 3)) this.slideInto(c, lane);
      else if (link.speed > 20 && left < 25 + c.v * 2.2) this.missTurn(c);
      else if (left < 6 && c.v < 0.5 && (c.stuck += 8 * DT) > 5) this.missTurn(c);
      return;
    }
    c.stuck = 0;
    if (c.laneWait > 0) return;
    this.overtake(c, link, left < 130 ? good : null);
  }

  /** Too late to get across: takes the way its lane goes, and finds another route or somewhere else to be. */
  private missTurn(c: Vehicle): void {
    c.stuck = 0;
    if (!c.seg.outs.length) return;
    const [next] = c.seg.outs[Math.floor(this.random() * c.seg.outs.length)].reach;
    if (!next || next.road.closed) return;
    if (!this.routes.get(c.dest)?.[next.idx]) c.dest = this.pickDest(c.origin, next) ?? c.dest;
    if (!this.routes.get(c.dest)?.[next.idx]) return;
    c.next = next;
    c.plan = [];
    c.wants = null;
  }

  /** Moves over to go faster, or back to the left when there is no reason to stay out. */
  private overtake(c: Vehicle, link: Link, only: Seg[] | null): void {
    if (c.laneWait > 0 || c.v < 1) return;
    const want = this.paceOn(c, c.seg);
    const ahead = (lane: Seg): Vehicle | null => {
      let u: Vehicle | null = null;
      for (const o of lane.cars) {
        if (o === c || o.s <= c.s) break;
        u = o;
      }
      return u;
    };
    const rate = (lane: Seg): number => {
      const u = ahead(lane);
      return u ? this.idm(c, want, Math.max(u.s - u.spec.length - c.s, 0.1), u.v) : this.idm(c, want, Infinity, 0);
    };
    const now = rate(c.seg);
    // Move out to make room for cars joining from a slip road.
    const joining = c.seg.lane === 0 && c.seg.len - c.s < 220 && c.seg.outs.some((o) => o.conflicts.some((x) => x.merge && x.other.prio < o.prio && x.other.from!.cars.some((u) => x.other.from!.len - u.s < 120)));
    let best: Seg | null = null;
    let gain = joining ? -0.4 : 0.35;
    for (const k of [c.seg.lane - 1, c.seg.lane + 1]) {
      const lane = link.lanes[k];
      if (!lane || (only && !only.includes(lane))) continue;
      const g = rate(lane) - now + (k < c.seg.lane ? 0.3 : -0.15) * (link.speed > 20 ? 1 : 0.4);
      if (g > gain && this.canMove(c, lane, 2)) {
        gain = g;
        best = lane;
      }
    }
    if (best) this.slideInto(c, best);
  }

  private canMove(c: Vehicle, lane: Seg, hardest: number): boolean {
    const s = (c.s / c.seg.len) * lane.len;
    for (const u of lane.cars) {
      if (u.s >= s) {
        const gap = u.s - u.spec.length - s;
        if (gap < 0.8 || this.idm(c, this.paceOn(c, lane), gap, u.v) < -hardest) return false;
      } else {
        const gap = s - c.spec.length - u.s;
        if (gap < 0.8 || this.idm(u, this.paceOn(u, lane), gap, c.v) < -hardest) return false;
        break;
      }
    }
    for (const l of c.seg.link!.lanes) {
      for (const u of l.cars) if (u !== c && u.ghost === lane && u.s - u.spec.length < s + 1 && u.s > s - c.spec.length - 1) return false;
    }
    return true;
  }

  private slideInto(c: Vehicle, lane: Seg): void {
    const old = c.seg;
    const from = old.path.at(c.s);
    const s = (c.s / old.len) * lane.len;
    const to = lane.path.at(s);
    c.slide += (from.x - to.x) * Math.sin(to.h) - (from.y - to.y) * Math.cos(to.h);
    old.cars.splice(old.cars.indexOf(c), 1);
    let i = lane.cars.findIndex((u) => u.s < s);
    if (i < 0) i = lane.cars.length;
    lane.cars.splice(i, 0, c);
    c.seg = lane;
    c.s = s;
    c.ghost = old;
    this.ghosts++;
    c.plan = [];
    c.trail = [];
    c.wants = null;
    c.laneWait = 4 + this.random() * 3;
  }

  // --- Moving -------------------------------------------------------------

  /** Moves a car on. Returns false when it has left the map. */
  private move(c: Vehicle, dt: number): boolean {
    const v = Math.max(0, c.v + c.a * dt);
    const step = ((c.v + v) / 2) * dt;
    c.v = v;
    c.s += step;
    c.odo += step;
    c.laneWait -= dt;
    if (c.slide) {
      const by = Math.min(Math.abs(c.slide), (0.2 + Math.min(1.9, v * 0.25)) * dt);
      c.slide -= Math.sign(c.slide) * by;
      if (Math.abs(c.slide) < 1.2) c.ghost = null;
    }
    while (c.s >= c.seg.len) {
      if (!c.plan.length && c.seg.kind !== "turn") {
        if (c.seg.link && !c.next) return this.leave(c);
        c.s = c.seg.len - 0.01;
        c.v = 0;
        break;
      }
      const next = c.plan.shift() ?? c.seg.to!;
      c.s -= c.seg.len;
      c.trail.unshift(c.seg);
      if (c.trail.length > 4) c.trail.pop();
      c.seg = next;
      c.ghost = null;
      if (next.kind === "lane") {
        c.link = next.link!;
        c.waiting = -1;
        c.stuck = 0;
        if (!this.choose(c)) return this.drop(c);
        // The plan was made with the routes of a moment ago.
        if (c.plan.length && (!c.next || !c.plan[0].reach.has(c.next))) this.replan(c);
      }
    }
    for (let i = c.holds.length - 1; i >= 0; i--) {
      const h = c.holds[i];
      const at = this.progress(h, c);
      const done = at - c.spec.length > h.turn.len;
      // Claimed but never set off: let others use the junction.
      const stalled = at < 0 && c.v < 0.3 && c.seg !== h.turn && (c.stuck += dt) > 3;
      // The light went red before it reached the line, and there is still room to stop.
      const late = at < 0 && !!h.turn.junction!.signal && (c.v * c.v) / 7 < -at && this.lightFor(h.turn.junction!, h.turn.arm) === "red";
      if (!done && !stalled && !late) continue;
      if (stalled) c.stuck = 0;
      this.release(c, i);
    }
    return true;
  }

  private replan(c: Vehicle): void {
    for (let i = c.holds.length - 1; i >= 0; i--) if (this.progress(c.holds[i], c) < 0) this.release(c, i);
    c.plan = [];
  }

  private release(c: Vehicle, i: number): void {
    const { turn } = c.holds[i];
    const k = turn.holders.indexOf(c);
    if (k >= 0) turn.holders.splice(k, 1);
    c.holds.splice(i, 1);
  }

  private drop(c: Vehicle): false {
    while (c.holds.length) this.release(c, 0);
    this.lost++;
    return false;
  }

  private leave(c: Vehicle): false {
    while (c.holds.length) this.release(c, 0);
    this.arrived++;
    this.recent.push(this.time);
    const took = this.time - c.born;
    const ideal = c.odo / 15;
    this.delay += (Math.max(0, took - ideal) - this.delay) * 0.03;
    return false;
  }

  // --- Measuring ----------------------------------------------------------

  private measure(): void {
    let sum = 0;
    let n = 0;
    const per = new Map<Link, { sum: number; n: number }>();
    for (const c of this.cars) {
      const r = Math.min(1, c.v / Math.max(1, this.paceOn(c, c.seg)));
      sum += r;
      n++;
      if (c.seg.kind !== "lane") continue;
      const p = per.get(c.link) ?? { sum: 0, n: 0 };
      p.sum += r;
      p.n++;
      per.set(c.link, p);
    }
    // Cars that cannot even get onto the map count as standing still.
    for (const g of this.gates) n += Math.min(g.queue, 40) * 0.5;
    this.flow += ((n > 0 ? sum / n : 1) - this.flow) * 0.06;
    for (const l of this.net.links) {
      const p = per.get(l);
      l.flow += ((p ? p.sum / p.n : 1) - l.flow) * 0.07;
    }
    while (this.recent.length && this.recent[0] < this.time - 60) this.recent.shift();
  }

  stats(): Stats {
    const span = Math.min(60, Math.max(10, this.time));
    return {
      cars: this.cars.length,
      flow: Math.round(this.flow * 100),
      perMinute: Math.round((this.recent.length * 60) / span),
      waiting: this.gates.reduce((n, g) => n + g.queue, 0),
      arrived: this.arrived,
      delay: Math.round(this.delay),
    };
  }

  /** Where a point on a car is, measured back from its front bumper. */
  poseOf(c: Vehicle, back: number, ahead = 0): Pose {
    let s = c.s - back + ahead;
    let seg = c.seg;
    let i = 0;
    while (s < 0 && i < c.trail.length) {
      seg = c.trail[i++];
      s += seg.len;
    }
    for (i = 0; s > seg.len && seg === (i ? c.plan[i - 1] : c.seg) && c.plan[i]; i++) {
      s -= seg.len;
      seg = c.plan[i];
    }
    const p = seg.path.at(s);
    if (!c.slide) return p;
    // Ease the slide so the car leans into the lane change and straightens up.
    return { x: p.x + Math.sin(p.h) * c.slide, y: p.y - Math.cos(p.h) * c.slide, h: p.h };
  }

  /** The rest of a car's journey, for drawing. */
  routeOf(c: Vehicle): Link[] {
    const out: Link[] = [c.link];
    let link: Link | null = c.next;
    for (let i = 0; link && i < 80; i++) {
      out.push(link);
      link = this.routes.get(c.dest)?.[link.idx]?.next ?? null;
    }
    return out;
  }

  /** Clears the roads and starts the clock again. */
  reset(): void {
    this.cars = [];
    for (const s of this.net.segs) {
      s.cars.length = 0;
      s.holders.length = 0;
    }
    for (const g of this.gates) g.queue = 0;
    for (const l of this.net.links) l.flow = 1;
    Object.assign(this, { arrived: 0, lost: 0, time: 0, flow: 1, delay: 0, recent: [] });
  }
}
