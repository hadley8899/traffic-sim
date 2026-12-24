/**
 * Drives the traffic. No drawing and no browser code, so it can be tested on its own.
 *
 * Cars follow the one in front (the Intelligent Driver Model). To cross a junction a car claims its turn,
 * and it can only claim one that nobody in its way has claimed. Giving way, lights and roundabouts are all
 * rules about who may claim first, so cars never drive through each other.
 */
import { makeRandom, type Pose } from "../model/geometry";
import type { Conflict, Gate, Junction, Link, Network, Seg } from "../net/network";
import { busyAt, DAY, outFrom, pullOf } from "./clock";
import { Mischief } from "./mischief";
import { stepWalk } from "./people";
import { findRoutes, type Routes } from "./routes";
import { trackPose, Trains } from "./trains";
import { Transit, type Run } from "./transit";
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

export type Weather = "dry" | "rain" | "snow";
const PACE: Record<Weather, number> = { dry: 1, rain: 0.88, snow: 0.66 };
const CARE: Record<Weather, number> = { dry: 1, rain: 1.2, snow: 1.6 };

/** Things worth a sound or a message. */
export type Happening = "train" | "ambulance" | "crash" | "red" | "left" | "arrived" | "turned";

/** What the player is doing at the wheel. */
export interface Wheel {
  car: Vehicle;
  go: number;
  /** Way to turn at the next junction: -1 left, 0 on, 1 right. */
  turn: -1 | 0 | 1;
  /** Lanes to move over now. */
  over: -1 | 0 | 1;
  metres: number;
  crashes: number;
  reds: number;
  /** Comes straight back in on reaching the edge of the map, as a taxi does. */
  again: boolean;
  /** The road a taxi should take next. Followed unless the player signals. */
  guide: Link | null;
  /** The last car it bumped, which does not count again until they have come apart. */
  hit: Vehicle | null;
}

export interface GateState {
  gate: Gate;
  /** Cars waiting to get in because the road is full. */
  queue: number;
  /** Where those in the queue are going, when there are buses to choose from. */
  going: number[];
  due: number;
  /** Its own luck, so that what the player builds does not change who turns up. */
  random: (() => number) | null;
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
  weather: Weather = "dry";
  /** Hours since midnight. It only moves, and only matters, when `days` is on. */
  clock = 8;
  days = false;
  /** Send out an ambulance now and then. */
  emergencies = false;
  trains = new Trains();
  mischief = new Mischief();
  transit = new Transit();
  /** Multiplies the gap drivers leave. */
  keen = 1;
  /** Road ends reached lately, for whoever wants to celebrate. */
  reached: number[] = [];
  wheel: Wheel | null = null;
  happened: Happening[] = [];
  private nextCall = 25;
  private flow = 1;
  private delay = 0;
  private recent: number[] = [];
  private random: () => number;
  private nextId = 1;
  private tick = 0;
  private claims = 0;
  /** Cars part-way through changing lanes. */
  private ghosts = 0;

  /** With `fair`, every road end has its own dice: the same people turn up whatever is built. */
  constructor(net: Network, private seed = 1, private fair = false) {
    this.net = net;
    this.random = makeRandom(seed);
    this.setGates();
    this.routes = findRoutes(net);
    this.transit.setNetwork(net);
  }

  private setGates(): void {
    const old = new Map(this.gates.map((g) => [g.gate.node.id, g]));
    this.gates = this.net.gates.map((gate) => {
      const was = old.get(gate.node.id);
      return { gate, queue: was?.queue ?? 0, going: was?.going ?? [], due: was?.due ?? this.random() * 0.7, cutOff: false, random: was?.random ?? (this.fair ? makeRandom((Math.imul(this.seed, 31) ^ Math.imul(gate.node.id, 104729)) >>> 0) : null) };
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
    for (const [id, j] of net.junctions) {
      const was = before.junctions.get(id);
      if (j.walk && was?.walk) Object.assign(j.walk, { ...was.walk, width: j.walk.width });
      j.shut = !!was?.shut && (j.rail || !!j.walk);
    }
    this.trains.setNetwork(net);
    this.setGates();
    this.routes = findRoutes(net);
    this.transit.setNetwork(net);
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
      if (c.run) this.transit.again(c, link);
      // A car part-way over a junction still has its claim on the turn it is on.
      c.holds = seg.kind === "turn" ? [{ turn: seg, start: c.odo - c.s, order: ++this.claims, pending: [], stop: Infinity }] : [];
      if (seg.kind === "lane") return this.choose(c);
      c.next = link;
      return true;
    });
    for (const c of this.cars) for (const h of c.holds) h.turn.holders.push(c);
    if (this.wheel && !this.cars.includes(this.wheel.car)) this.wheel = null;
  }

  /** Picks the next road for a car, and a new destination if the old one cannot be reached. */
  private choose(c: Vehicle): boolean {
    if (c === this.wheel?.car) return this.steer(c);
    if (c.run) {
      const at = c.run.way.path.indexOf(c.link, c.run.at);
      if (at >= 0) c.run.at = at;
      if (at >= 0 || this.transit.again(c, c.link)) {
        c.next = c.run.way.path[c.run.at + 1] ?? null;
        return true;
      }
    }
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

  /** The road a vehicle takes after this one. */
  private onward(c: Vehicle, link: Link): Link | null {
    const at = c.run ? c.run.way.path.indexOf(link, c.run.at) : -1;
    if (at >= 0) return c.run!.way.path[at + 1] ?? null;
    return this.routes.get(c.dest)?.[link.idx]?.next ?? null;
  }

  private pickDest(origin: number, from: Link): number | null {
    const shares = this.gates.find((g) => g.gate.node.id === origin)?.gate.node.to;
    const options: { id: number; w: number }[] = [];
    let total = 0;
    for (const { gate } of this.gates) {
      const id = gate.node.id;
      if (id === origin || !this.routes.get(id)?.[from.idx]) continue;
      const w = shares ? (shares[id] ?? 0) : (gate.node.pull ?? 1) * Math.max(0.2, gate.type.inflow / 10) * (this.days ? pullOf(gate.node.place, this.clock) : 1);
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
    if (this.days) this.clock = (this.clock + (dt * 24) / DAY) % 24;
    this.mischief.step(this, dt);
    this.sortCars();
    this.trains.step(this.net, dt, this.random, () => this.happened.push("train"));
    for (const j of this.net.junctions.values()) {
      if (j.signal) this.runSignal(j, dt);
      if (j.walk) stepWalk(j, dt, this.days ? Math.min(1.5, busyAt(this.clock)) : 1, this.random);
    }
    this.transit.step(this, dt);
    this.spawn(dt);
    this.runAmbulances(dt);
    this.ghosts = 0;
    for (const c of this.cars) if (c.ghost) this.ghosts++;
    for (const c of this.cars) this.lookAhead(c);
    for (const c of this.cars) if (c.holds.length && c !== this.wheel?.car) this.recheck(c);
    for (const c of this.cars) c.a = this.accelFor(c);
    for (const c of this.cars) if ((c.id + this.tick) % 8 === 0 && c !== this.wheel?.car) {
      this.changeLane(c);
      this.goRound(c);
    }
    let i = 0;
    while (i < this.cars.length) {
      if (this.move(this.cars[i], dt)) i++;
      else {
        this.cars[i] = this.cars[this.cars.length - 1];
        this.cars.pop();
      }
    }
    if (this.wheel) this.watchDriver(this.wheel);
    if (this.happened.length > 50) this.happened.length = 0;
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
    const rush = this.ambulances ? sig.phases.findIndex((p) => p.some((a) => j.arms[a].in!.lanes.some((l) => l.cars.some((c) => c.spec.kind === "ambulance" && l.len - c.s < 110)))) : -1;
    if (rush >= 0) {
      // Lights change for an ambulance, but not for ever: cars waiting in the middle need the lights to change to get out of its way.
      if (sig.phase === rush && sig.stage === "green" && sig.timer < Math.max(green, 20)) return;
      if (sig.stage === "green") return this.setStage(j, "amber");
      if (sig.stage === "red" && sig.timer >= ALL_RED) {
        sig.phase = rush;
        return this.setStage(j, "green");
      }
    }
    // A tram on its way in gets a green light sooner, or keeps the one it has a little longer.
    if (this.transit.trams) {
      const tram = sig.phases.findIndex((p) => p.some((a) => j.arms[a].in!.lanes.some((l) => l.cars.some((c) => c.spec.kind === "tram" && !c.run?.until && l.len - c.s < 50))));
      if (tram >= 0 && tram === sig.phase && sig.stage === "green" && sig.timer < green + 8) return;
      if (tram >= 0 && tram !== sig.phase && sig.stage === "green" && sig.timer > 6) return this.setStage(j, "amber");
      if (tram >= 0 && tram !== sig.phase && sig.stage === "red" && sig.timer >= ALL_RED) {
        sig.phase = tram;
        return this.setStage(j, "green");
      }
    }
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
      const rate = ((g.gate.node.inflow ?? g.gate.type.inflow) * this.demand * (this.days ? busyAt(this.clock) * outFrom(g.gate.node.place, this.clock) : 1)) / 60;
      if (rate <= 0) {
        g.queue = 0;
        g.going = [];
        continue;
      }
      g.due -= dt * rate;
      while (g.due <= 0) {
        const dice = g.random ?? this.random;
        if (this.transit.lines.length) {
          // Choose where to go first: whoever is left without a bus still wants to get to the same place by car.
          const dest = this.pickDest(g.gate.node.id, link);
          if (!this.transit.takes(g, dest, dice, this.time) && g.queue < 200) {
            g.queue++;
            if (dest !== null) g.going.push(dest);
          }
        } else g.queue = Math.min(g.queue + 1, 200);
        // Bunched a little, like real traffic, but never wildly.
        g.due += 0.35 - 0.65 * Math.log(1 - (g.random ?? this.random)() * 0.98);
      }
      if (g.queue > 0 && this.cars.length < MAX_CARS && this.enter(g, link)) g.queue--;
    }
  }

  /** Sends out a bus or a tram. Returns false if there is no room for it yet. */
  sendRun(run: Run, from: number, to: number): boolean {
    const g = this.gates.find((o) => o.gate.node.id === from);
    if (!g?.gate.enter || this.cars.length >= MAX_CARS) return false;
    return this.enter(g, g.gate.enter, run.line.doc.kind, run, to);
  }

  /** Somebody has got where they were going. */
  arrive(at: number): void {
    this.reached.push(at);
    if (this.reached.length > 60) this.reached.length = 0;
    this.arrived++;
    this.recent.push(this.time);
  }

  private enter(g: GateState, link: Link, kind = this.pickKind(), run: Run | null = null, end: number | null = null): boolean {
    const first = run ? undefined : g.going.find((id) => this.routes.get(id)?.[link.idx]);
    const dest = end ?? first ?? this.pickDest(g.gate.node.id, link);
    if (!run) g.cutOff = dest === null;
    if (dest === null) {
      g.queue = 0;
      return false;
    }
    const next = run ? (run.way.path[1] ?? null) : this.routes.get(dest)![link.idx]!.next;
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
    const spec = VEHICLES[kind];
    const last = lane.cars[lane.cars.length - 1];
    const car: Vehicle = {
      id: this.nextId++, spec, colour: Math.floor(this.random() * 1000), mood: 0.92 + this.random() * 0.2,
      seg: lane, s: 0.1, v: 0, a: 0, odo: 0.1, free: 0, trail: [], plan: [], holds: [], link, next, dest, origin: g.gate.node.id, born: this.time,
      slide: 0, ghost: null, laneWait: 1, wants: null, why: "", waiting: -1, stuck: 0, boxed: false, broken: 0, aside: 0, lean: 0, run,
    };
    car.v = Math.min(this.paceOn(car, lane), last ? last.v + 3 : Infinity) * 0.9;
    this.cars.push(car);
    lane.cars.push(car);
    if (first !== undefined) g.going.splice(0, g.going.indexOf(first) + 1);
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
    const most = Math.min(limit * pace * c.mood, seg.vmax * (seg.kind === "lane" && c.spec.kind !== "ambulance" ? 1.1 : seg.link && c.spec.kind === "ambulance" ? 1.4 : 1)) * PACE[this.weather];
    // Pulled over for an ambulance: just creeping along.
    return c.aside > this.time && seg.kind === "lane" ? Math.min(most, 2.5) : most;
  }

  /** The lanes of a road that lead to the next one. */
  lanesFor(link: Link, next: Link | null): Seg[] {
    if (!next) return link.lanes;
    return link.lanes.filter((l) => l.outs.some((o) => o.reach.has(next)));
  }

  /** Works out the way for the next few seconds and claims junctions when close enough. */
  private lookAhead(c: Vehicle): void {
    if (c === this.wheel?.car) return this.lookOut(c);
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
      if (seg.kind === "lane") target = this.onward(c, seg.link!);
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
      const after = o.to!.link ? this.onward(c, o.to!.link) : null;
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
      if (this.passes(c, ahead)) continue;
      if (!ahead.holds.some((h) => h.turn.from === lane) || ahead.broken > this.time) return no("queue");
    }
    // Someone from this lane will be waiting in the middle, in the way. Claiming now would make the cars they are waiting for
    // wait for this one, and nobody would ever move.
    if (turn.beside.some((b) => b.other.holders.some((u) => u !== c && u.holds.some((h) => h.turn === b.other && h.pending.length && h.stop - u.spec.length < b.until)))) {
      c.boxed = true;
      return no("queue");
    }
    const j = turn.junction!;
    if (!j.signal && this.letsOut(c, turn)) return no("gap");
    if (j.shut && !(c.v > 2 && d < (c.v * c.v) / 9)) return no(j.rail ? "train" : "people");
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
    if (!turn.conflicts.length) {
      // Never stop on a railway or a pedestrian crossing.
      if ((j.rail || j.walk) && !this.roomAfter(c, turn)) return no("full");
      return grant();
    }
    if (turn.to!.kind === "lane" || turn.from!.kind === "lane") {
      if (!this.roomAfter(c, turn)) {
        c.boxed = true;
        return no("full");
      }
    }
    if (turn.from!.kind === "lane") {
      const ring = turn.to!.kind === "ring";
      if (ring && this.ringFull(j, turn.to!.lane)) return no("full");
      if ((ring && !this.exitClear(c, j, turn.to!.lane)) || !this.leavesSlack(c)) {
        c.boxed = true;
        return no("full");
      }
    }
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

  /** When a side road has waited far too long, whoever would fill the space it needs holds back. The longer the wait, the longer they hold. */
  private letsOut(c: Vehicle, turn: Seg): boolean {
    const waited = (u: Vehicle) => (u.waiting < 0 ? 0 : this.time - u.waiting);
    if (turn.from!.kind !== "lane" || waited(c) > 25) return false;
    const round = turn.to!.kind === "ring";
    for (const o of turn.junction!.turns) {
      if (o === turn || o.from === turn.from || o.from!.kind !== "lane" || (round ? o.to!.kind !== "ring" : o.to !== turn.to)) continue;
      const u = o.from!.cars[0];
      if (u && u !== c && u.plan[0] === o && u.broken <= this.time && waited(u) > 45 && waited(c) < (waited(u) - 25) / 4 && !u.holds.some((h) => h.turn === o)) return true;
    }
    return false;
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

  /** Is there space on the road this car wants off a roundabout, after everyone already going there? */
  private exitClear(c: Vehicle, j: Junction, lane: number): boolean {
    const exit = c.next;
    if (!exit) return true;
    const to = exit.lanes[Math.min(lane, exit.lanes.length - 1)];
    const last = to.cars[to.cars.length - 1];
    if (!last || last.v > 5) return true;
    let need = c.spec.length + GAP;
    const add = (s: Seg) => {
      for (const u of s.cars) if (u !== c && u.next === exit && Math.min(s.lane, exit.lanes.length - 1) === to.lane) need += u.spec.length + GAP;
    };
    for (const t of j.turns) {
      add(t);
      if (t.key.includes(":pass")) add(t.to!);
    }
    return last.s - last.spec.length + last.v * 2 >= Math.min(need, to.len * 0.95);
  }

  /**
   * Cars coming in from outside leave some space on short roads between junctions. If those fill right up in a loop,
   * every one of them waits for the next and nobody can ever move.
   */
  private leavesSlack(c: Vehicle): boolean {
    const to = c.next;
    if (!to || !c.link.entry || !to.inner) return true;
    let used = 0;
    let slow = 0;
    for (const l of to.lanes) {
      for (const u of l.cars) {
        used += u.spec.length + GAP;
        if (u.v < 3) slow++;
      }
    }
    return slow < 2 || used < to.len * to.lanes.length * 0.6;
  }

  /** The way off is full, so go round again rather than stop on the roundabout and block it. */
  private goRound(c: Vehicle): void {
    if (c.seg.kind !== "ring" || c.v > 0.5 || c.why !== "full" || c.plan[0]?.to?.kind !== "lane") return;
    if ((c.stuck += 8 * DT) < 2.5) return;
    const on = c.seg.outs.find((o) => o.to!.kind === "ring");
    if (!on || !this.roomAfter(c, on)) return;
    c.stuck = 0;
    c.plan = [on, on.to!];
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
    const wish = GAP + Math.max(0, c.v * HEADWAY * this.keen * CARE[this.weather] + (c.v * (c.v - lead)) / (2 * Math.sqrt(a * BRAKE)));
    return a * (Math.max(free, -1.6) - (wish / Math.max(gap, 0.1)) ** 2);
  }

  private accelFor(c: Vehicle): number {
    if (c.broken > this.time) return -4;
    if (c === this.wheel?.car) return this.pedals(c, this.wheel);
    if (c.run?.until) return -4;
    const want = this.paceOn(c, c.seg);
    let a = this.idm(c, want, Infinity, 0);
    const see = (gap: number, v: number) => (a = Math.min(a, this.idm(c, want, gap, v)));
    if (c.run) {
      const gap = this.transit.gapTo(c);
      if (gap !== null && gap > -4) see(Math.max(gap + GAP - 0.4, 0.1), 0);
    }
    let here = c.seg.cars.indexOf(c);
    let found = false;
    while (here > 0 && this.passes(c, c.seg.cars[here - 1])) here--;
    if (here > 0) {
      const u = c.seg.cars[here - 1];
      see(u.s - u.spec.length - c.s, u.v);
      found = true;
    } else {
      for (const t of c.seg.tails) if (t.car !== c && !this.passes(c, t.car)) see(t.at - c.s, t.car.v);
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
        let last = seg.cars.length - 1;
        while (last >= 0 && this.passes(c, seg.cars[last])) last--;
        const u = seg.cars[last];
        if (u && u !== c) {
          see(d + u.s - u.spec.length, u.v);
          found = true;
        }
      }
      if (found && seg.kind === "lane") break;
      d += seg.len;
    }
    if (this.mischief.acts.length) {
      for (const b of this.mischief.blocks) {
        let at = -c.s;
        for (let i = -1; i < c.plan.length; i++) {
          const seg = i < 0 ? c.seg : c.plan[i];
          if (seg === b.seg && at + b.s > -0.5) see(Math.max(at + b.s, 0.1), 0);
          at += seg.len;
        }
      }
    }
    if (c.seg.kind === "turn") {
      this.watchBeside(c, c.seg, -c.s, see);
      this.watchMerge(c, c.seg, c.seg.len - c.s, see);
    }
    // In the wrong lane with the junction coming up: be ready to stop and wait for a space.
    if (!c.plan.length && c.seg.kind === "lane" && c.next && d < this.decideAt(c)) see(Math.max(c.seg.len - c.s + GAP - 0.6, 0.1), 0);
    return Math.max(Math.min(a, this.letIn(c, want)), -HARDEST);
  }

  /** An ambulance goes by cars that have pulled over. */
  private passes(c: Vehicle, u: Vehicle): boolean {
    return c.spec.kind === "ambulance" && u.aside > this.time && u.seg.kind === "lane" && u.lean > 0.5 && u.v < 4;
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
    if (!link || link.lanes.length < 2 || c.ghost || c.aside > this.time || c.s < c.spec.length + 1 || c.broken > this.time) return;
    if (c.holds.some((h) => h.turn.from === c.seg) || c.run?.until) return;
    // A bus pulls in to the kerb for its stop, and only then gets ready to turn.
    const stop = c.run && c.run.at === c.run.way.calls[c.run.call]?.at ? this.transit.gapTo(c) : null;
    const good = stop !== null && stop > -4 ? [link.lanes[0]] : this.lanesFor(link, c.next);
    const right = !good.length || good.includes(c.seg);
    const left = stop ?? c.seg.len - c.s;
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
      else if (stop !== null) return;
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
    if (c.run) {
      // Goes round another way, and still makes its other stops.
      const run = c.run;
      if (!this.transit.again(c, next)) return void (c.run = run);
      run.way = { path: [c.link, ...run.way.path], calls: run.way.calls.map((k) => ({ ...k, at: k.at + 1 })) };
      Object.assign(c, { next, plan: [], wants: null });
      return;
    }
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
    // Soon after a junction, somebody may still be coming through it into that lane.
    if (s < 90) {
      for (const t of this.net.junctions.get(c.seg.link!.from)?.turns ?? []) {
        if (t.to !== lane) continue;
        for (const u of t.holders) {
          const hold = u.holds.find((h) => h.turn === t);
          const to = hold ? hold.start + t.len - u.odo : -1;
          if (u === c || to < 0) continue;
          const gap = to + s - c.spec.length;
          if (gap < 0.8 || this.idm(u, this.paceOn(u, lane), gap, c.v) < -hardest) return false;
        }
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
    c.free += step / this.paceOn(c, c.seg);
    c.laneWait -= dt;
    const over = c.aside > this.time && c.seg.kind === "lane" ? (c.spec.width > 2.3 ? 1.25 : 1) : c.spec.kind === "ambulance" && this.squeezing(c) ? -1.15 : 0;
    if (c.lean !== over) c.lean += Math.sign(over - c.lean) * Math.min(Math.abs(over - c.lean), (0.35 + Math.min(1.2, v * 0.2)) * dt);
    if (c === this.wheel?.car) this.wheel.metres += step;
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
      const late = at < 0 && c !== this.wheel?.car && (c.v * c.v) / 7 < -at && (h.turn.junction!.shut || (!!h.turn.junction!.signal && this.lightFor(h.turn.junction!, h.turn.arm) === "red"));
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

  /** Takes a car off the road without it having arrived. */
  take(c: Vehicle): boolean {
    const i = this.cars.indexOf(c);
    if (i < 0 || c === this.wheel?.car) return false;
    while (c.holds.length) this.release(c, 0);
    this.cars.splice(i, 1);
    return true;
  }

  /** Puts a car down on the nearest road with room for it, still going where it was going. */
  putBack(c: Vehicle, p: { x: number; y: number }, random: () => number): boolean {
    let best: { lane: Seg; s: number; d: number } | null = null;
    for (const l of this.net.links) {
      if (l.road.closed || l.len < 50) continue;
      for (const lane of l.lanes) {
        const s = 22 + random() * (lane.len - 44);
        const q = lane.path.at(s);
        const d = Math.hypot(q.x - p.x, q.y - p.y);
        if (best && d >= best.d) continue;
        const near = (at: number) => at - s < 26 && s - at < 26;
        if (this.cars.some((u) => (u.seg === lane || u.ghost === lane) && near(u.s)) || !lane.outs.length) continue;
        best = { lane, s, d };
      }
    }
    if (!best) return false;
    const link = best.lane.link!;
    Object.assign(c, { seg: best.lane, s: best.s, v: 0, a: 0, trail: [], plan: [], holds: [], link, next: null, slide: 0, ghost: null, wants: null, why: "", waiting: -1, stuck: 0, boxed: false, broken: this.time + 1.5, aside: 0, lean: 0 });
    if (!this.choose(c)) return false;
    this.cars.push(c);
    return true;
  }

  /** Turns the player round at the edge of the map. */
  private comeBack(c: Vehicle): boolean {
    const here = this.gates.find((g) => g.gate.node.id === c.link.to);
    const g = here?.gate.enter ? here : this.gates.find((o) => o.gate.enter && !o.gate.enter.road.closed);
    const lane = g?.gate.enter?.lanes.find((l) => !l.cars.some((u) => u !== c && u.s - u.spec.length < 9));
    if (!lane) {
      c.s = c.seg.len - 0.01;
      c.v = 0;
      return true;
    }
    while (c.holds.length) this.release(c, 0);
    Object.assign(c, { seg: lane, s: 0.1, v: Math.min(c.v, 6), trail: [], plan: [], link: lane.link!, next: null, slide: 0, ghost: null, wants: null });
    this.happened.push("turned");
    return this.steer(c);
  }

  private leave(c: Vehicle): boolean {
    if (c === this.wheel?.car && this.wheel.again) return this.comeBack(c);
    if (c.run) {
      while (c.holds.length) this.release(c, 0);
      this.transit.finish(c.run, this);
      return false;
    }
    this.reached.push(c.link.to);
    if (this.reached.length > 60) this.reached.length = 0;
    while (c.holds.length) this.release(c, 0);
    if (c === this.wheel?.car) this.happened.push("arrived");
    if (c.spec.kind === "ambulance") this.ambulances = Math.max(0, this.ambulances - 1);
    this.arrived++;
    this.recent.push(this.time);
    const took = this.time - c.born;
    this.delay += (Math.max(0, took - c.free) - this.delay) * 0.03;
    return false;
  }

  // --- Ambulances ---------------------------------------------------------

  private ambulances = 0;

  private runAmbulances(dt: number): void {
    if (this.emergencies && (this.nextCall -= dt) <= 0) {
      const ways = this.gates.filter((g) => g.gate.enter && !g.gate.enter.road.closed && !g.cutOff);
      const g = ways[Math.floor(this.random() * ways.length)];
      const sent = !!g && this.cars.length < MAX_CARS && this.enter(g, g.gate.enter!, "ambulance");
      if (sent) this.happened.push("ambulance");
      this.nextCall = sent ? 70 + this.random() * 80 : 3;
    }
    if (this.tick % 5) return;
    this.ambulances = 0;
    for (const c of this.cars) {
      if (c.spec.kind !== "ambulance") continue;
      this.ambulances++;
      // Everyone in its lane for the next hundred metres pulls over, until it has gone by.
      const warn = (seg: Seg, at: number) => {
        // On a fast road with lanes to spare it simply overtakes.
        if (seg.link!.speed > 20 && seg.link!.lanes.length > 1) return;
        for (const u of seg.cars) {
          const gap = at + u.s - c.s;
          if (u !== c && u.spec.kind !== "ambulance" && gap > -c.spec.length - 1 && gap - u.spec.length < 60 && u !== this.wheel?.car) u.aside = this.time + 0.7;
        }
      };
      let at = 0;
      if (c.seg.kind === "lane") warn(c.seg, 0);
      for (let i = 0; i < c.plan.length && at < 60; i++) {
        at += (i ? c.plan[i - 1] : c.seg).len;
        if (c.plan[i].kind === "lane") warn(c.plan[i], at);
      }
    }
  }

  /** Is an ambulance alongside a car that has pulled over, or about to be? */
  private squeezing(c: Vehicle): boolean {
    return c.seg.kind === "lane" && c.seg.cars.some((u) => u !== c && u.aside > this.time && u.s > c.s - c.spec.length - 2 && u.s - u.spec.length < c.s + 14);
  }

  // --- Taking the wheel ---------------------------------------------------

  drive(c: Vehicle): void {
    for (let i = c.holds.length - 1; i >= 0; i--) if (this.progress(c.holds[i], c) < 0) this.release(c, i);
    for (const h of c.holds) Object.assign(h, { pending: [], stop: Infinity });
    c.plan = [];
    c.wants = null;
    c.why = "";
    c.broken = 0;
    c.run = null;
    this.wheel = { car: c, go: 0, turn: 0, over: 0, metres: 0, crashes: 0, reds: 0, again: false, guide: null, hit: null };
    if (c.seg.kind === "lane") this.steer(c);
  }

  /** Hands the car back to its driver. */
  letGo(): void {
    const c = this.wheel?.car;
    this.wheel = null;
    if (!c || !this.cars.includes(c)) return;
    this.replan(c);
    if (c.seg.kind === "lane") {
      c.link = c.seg.link!;
      this.choose(c);
    }
  }

  /** Picks where the player's car goes next: the turn nearest to the way they are signalling. */
  private wayOn(c: Vehicle, from: Seg): Seg | null {
    const { turn, guide } = this.wheel!;
    if (guide && !turn) {
      const right = from.kind === "ring" ? from.outs.find((o) => o.to!.link === guide) ?? from.outs.find((o) => o.to!.kind === "ring") : from.outs.find((o) => o.reach.has(guide));
      if (right) return right;
    }
    if (from.kind === "ring") {
      const off = from.outs.find((o) => o.to!.kind === "lane");
      const on = from.outs.find((o) => o.to!.kind === "ring");
      // Straight on leaves by the exit nearest to straight ahead; left takes the next one.
      if (!off || turn === 1) return on ?? off ?? null;
      if (turn === -1) return off;
      const ahead = off.to!.path.at(0).h - (this.heading ?? c.seg.path.at(c.s).h);
      return Math.cos(ahead) > 0.75 || !on ? off : on;
    }
    const wish = turn * 1.4;
    let best: Seg | null = null;
    for (const o of from.outs) if (!best || Math.abs(o.bend - wish) < Math.abs(best.bend - wish)) best = o;
    return best;
  }
  /** Which way the player was heading when they joined a roundabout. */
  private heading: number | null = null;

  private steer(c: Vehicle): boolean {
    const way = c.seg.kind === "lane" ? this.wayOn(c, c.seg) : null;
    if (way) [c.next] = way.reach;
    else if (c.seg.kind === "lane") c.next = null;
    return true;
  }

  private lookOut(c: Vehicle): void {
    const w = this.wheel!;
    if (w.over && c.seg.kind === "lane") {
      const lane = c.seg.link!.lanes[c.seg.lane + w.over];
      if (lane && !c.ghost && c.v > 1 && c.seg.len - c.s > 8) this.slideInto(c, lane);
      w.over = 0;
    }
    // A taxi gets into the right lane for its next turn.
    if (w.guide && !w.turn && !c.ghost && c.seg.kind === "lane" && c.v > 1 && c.seg.len - c.s > 8 && !c.seg.outs.some((o) => o.reach.has(w.guide!))) {
      const { lanes } = c.seg.link!;
      const good = lanes.findIndex((l) => l.outs.some((o) => o.reach.has(w.guide!)));
      const lane = lanes[c.seg.lane + Math.sign(good - c.seg.lane)];
      // Only when there is space beside it.
      if (good >= 0 && !lane.cars.some((u) => u.s - u.spec.length < c.s + 3 && u.s > c.s - c.spec.length - 3 - u.v * 0.5)) this.slideInto(c, lane);
    }
    // Decide late, so there is time to change your mind.
    let d = c.seg.len - c.s;
    const near = Math.max(6, c.v * 0.8);
    if (c.seg.kind === "lane" && !c.holds.some((h) => h.turn.from === c.seg)) c.plan = [];
    let from = c.seg;
    for (let i = 0; i < 4 && d < near + 14; i++) {
      let seg = c.plan[i];
      if (!seg) {
        const next = from.kind === "turn" ? from.to : this.wayOn(c, from);
        if (!next) break;
        seg = next;
        c.plan.push(seg);
        if (!i) this.steer(c);
      }
      if (seg.kind === "turn" && d < near && !c.holds.some((h) => h.turn === seg)) {
        if (seg.from!.kind === "lane" && seg.to!.kind === "ring") this.heading = seg.from!.path.at(seg.from!.len).h;
        c.holds.push({ turn: seg, start: c.odo + d, order: ++this.claims, pending: [], stop: Infinity });
        seg.holders.push(c);
        const j = seg.junction!;
        if ((j.signal && seg.arm >= 0 && this.lightFor(j, seg.arm) === "red" && c.v > 4) || (j.shut && c.v > 4)) {
          w.reds++;
          this.happened.push("red");
        }
      }
      d += seg.len;
      from = seg;
    }
  }

  private pedals(c: Vehicle, w: Wheel): number {
    const seg = c.plan[0] && c.seg.len - c.s < c.v * 0.9 ? c.plan[0] : c.seg;
    // The road only holds a car so fast round a bend.
    const grip = (seg.kind === "lane" ? Math.max(seg.vmax * 1.5, 13) : seg.vmax * 1.35) * PACE[this.weather];
    if (c.v > grip) return -7;
    // The road ends where the map does, unless there is a way out.
    if (!c.seg.outs.length && c.next === null && this.net.junctions.get(c.link.to)?.arms.length !== 1) return -7;
    if (w.again && w.go >= 0) {
      const room = this.clearAhead(c);
      if (room.gap < 1.5 + Math.max(0, c.v - room.v) * 0.5 + Math.max(0, c.v * c.v - room.v * room.v) / 11) return -8;
      if (room.gap < 4 + c.v * 0.5 && c.v > room.v) return Math.max(-8, (room.v - c.v) * 1.5);
    }
    return w.go > 0 ? 3.6 * (1 - c.v / 48) : w.go < 0 ? -7 * PACE[this.weather] : -0.5 - c.v * 0.02;
  }

  /** Taxis brake by themselves for whatever is right in front. */
  private clearAhead(c: Vehicle): { gap: number; v: number } {
    let best = { gap: Infinity, v: 0 };
    // Follow the road round, so a car on a bend counts and one in the next lane does not.
    const spots: { x: number; y: number; h: number; at: number }[] = [];
    let seg = c.seg;
    let s = c.s;
    let done = 0;
    for (let i = -1; done < 40 && i < c.plan.length; i++) {
      if (i >= 0) {
        seg = c.plan[i];
        s = 0;
      }
      for (; s < seg.len && done < 40; s += 2, done += 2) spots.push({ ...seg.path.at(s), at: done });
    }
    for (const u of this.cars) {
      if (u === c || u.seg.bridge !== c.seg.bridge) continue;
      const it = this.boxOf(u);
      if (Math.abs(it.x - spots[0].x) > 50 || Math.abs(it.y - spots[0].y) > 50) continue;
      for (const p of spots) {
        if (p.at >= best.gap || Math.hypot(it.x - p.x, it.y - p.y) > it.l + 3) continue;
        if (!touching({ x: p.x, y: p.y, h: p.h, l: 1.2, w: c.spec.width / 2 + 0.1 }, it)) continue;
        best = { gap: Math.max(0, p.at - 1.2), v: Math.max(0, u.v * Math.cos(it.h - p.h)) };
        break;
      }
    }
    return best;
  }

  private watchDriver(w: Wheel): void {
    const c = w.car;
    if (!this.cars.includes(c)) {
      this.wheel = null;
      return;
    }
    if (c.broken > this.time || c.v < 0.5) return;
    const me = this.boxOf(c);
    if (w.hit && (!this.cars.includes(w.hit) || !touching(me, this.boxOf(w.hit)))) w.hit = null;
    for (const u of this.cars) {
      if (u === c || u === w.hit || u.seg.bridge !== c.seg.bridge) continue;
      const it = this.boxOf(u);
      if (Math.abs(it.x - me.x) > 14 || Math.abs(it.y - me.y) > 14 || !touching(me, it)) continue;
      w.crashes++;
      this.happened.push("crash");
      w.hit = u;
      c.v = 0;
      u.v = 0;
      c.broken = this.time + 2.5;
      u.broken = this.time + 5;
      return;
    }
    for (const t of this.trains.list) {
      for (let s = 2; s < t.carriages * 20; s += 4) {
        const p = trackPose(t.track, t, s);
        if (c.seg.bridge || Math.hypot(p.x - me.x, p.y - me.y) > 3.5 || t.track.high.some(([a, b]) => (t.back ? t.track.path.length - t.s + s : t.s - s) > a && (t.back ? t.track.path.length - t.s + s : t.s - s) < b)) continue;
        w.crashes += 2;
        this.happened.push("crash");
        c.v = 0;
        c.broken = this.time + 8;
        return;
      }
    }
  }

  private boxOf(c: Vehicle): Box {
    const f = this.poseOf(c, c.spec.length * 0.15);
    const r = this.poseOf(c, c.spec.length * 0.85);
    return { x: (f.x + r.x) / 2, y: (f.y + r.y) / 2, h: Math.atan2(f.y - r.y, f.x - r.x), l: c.spec.length / 2 - 0.2, w: c.spec.width / 2 - 0.2 };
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
    const by = c.slide + c.lean;
    if (!by) return p;
    // Ease the slide so the car leans into the lane change and straightens up.
    return { x: p.x + Math.sin(p.h) * by, y: p.y - Math.cos(p.h) * by, h: p.h };
  }

  /** The rest of a car's journey, for drawing. */
  routeOf(c: Vehicle): Link[] {
    const out: Link[] = [c.link];
    let link: Link | null = c.next;
    for (let i = 0; link && i < 80; i++) {
      out.push(link);
      link = this.onward(c, link);
    }
    return out;
  }

  /** Clears the roads and starts the clock again. With a seed, the traffic that follows is always the same. */
  reset(seed?: number): void {
    this.cars = [];
    this.wheel = null;
    this.mischief = new Mischief();
    this.trains = new Trains();
    this.transit.clear();
    this.ambulances = 0;
    this.nextCall = 25;
    this.reached.length = 0;
    if (seed !== undefined) {
      Object.assign(this, { nextId: 1, tick: 0, claims: 0 });
      this.random = makeRandom(seed);
      this.gates = [];
      this.setGates();
    }
    for (const j of this.net.junctions.values()) {
      j.shut = false;
      if (j.signal) Object.assign(j.signal, { phase: 0, stage: "green", timer: 0, idle: 0 });
      if (j.walk) Object.assign(j.walk, { stage: "open", timer: 8, due: 1, people: [] });
    }
    for (const s of this.net.segs) {
      s.cars.length = 0;
      s.tails.length = 0;
      s.holders.length = 0;
    }
    for (const g of this.gates) {
      g.queue = 0;
      g.going = [];
    }
    for (const l of this.net.links) l.flow = 1;
    this.routes = findRoutes(this.net);
    Object.assign(this, { arrived: 0, lost: 0, time: 0, flow: 1, delay: 0, recent: [] });
  }
}

interface Box {
  x: number;
  y: number;
  h: number;
  /** Half the length and half the width. */
  l: number;
  w: number;
}

function touching(a: Box, b: Box): boolean {
  for (const q of [a, b]) {
    for (const h of [q.h, q.h + Math.PI / 2]) {
      const size = (o: Box) => o.l * Math.abs(Math.cos(o.h - h)) + o.w * Math.abs(Math.sin(o.h - h));
      if (Math.abs((a.x - b.x) * Math.cos(h) + (a.y - b.y) * Math.sin(h)) > size(a) + size(b)) return false;
    }
  }
  return true;
}
