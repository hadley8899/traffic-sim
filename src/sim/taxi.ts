/** Driving a taxi: people to collect, a clock to beat, and directions. */
import { makeRandom, wrap, type Pt } from "../model/geometry";
import type { Link, Network } from "../net/network";
import { DT, type Simulation } from "./simulation";
import { VEHICLES, type Vehicle } from "./vehicle";

const START = 100;
/** How close to stop, metres along the road. */
export const KERB = 11;

const LINES = [
  "I'm late for my own wedding.", "My cat is a very nervous passenger.", "Follow that ice cream van!", "I left the oven on.", "First day at work. No pressure.",
  "Mind my cello.", "I am definitely not a secret agent.", "There's a pie with my name on it.", "I've never seen this road before. Is it new?", "Please avoid the cows.",
  "I've got two minutes to win a quiz.", "This soup is hot. Gently, please.", "My train leaves soon. Probably.", "I'm meeting my hero. Quick!", "Do you know a short cut?",
];
const NAMES = ["Priya", "Tom", "Mrs Webb", "Kofi", "Elin", "Dai", "Grace", "Mr Patel", "Lola", "Finn", "Nadia", "Uncle Bob"];

export interface Fare {
  name: string;
  line: string;
  /** Where to go now, on which road. */
  link: Link;
  s: number;
  p: Pt;
  aboard: boolean;
  /** Metres, when the passenger got in. */
  far: number;
  /** Seconds on the clock below which there is no tip. */
  tipBy: number;
}

export interface Way {
  links: Link[];
  metres: number;
  /** What to do at the end of this road. */
  turn: "left" | "right" | "on" | "back" | "stop";
  /** Metres to it. */
  until: number;
}

export class Taxi {
  clock = START;
  money = 0;
  fares = 0;
  fare: Fare | null = null;
  /** The last thing that happened, for a message. */
  news = "";
  private last = -1;
  private tick = 0;
  private random: () => number;

  constructor(private sim: Simulation, readonly car: Vehicle) {
    this.random = makeRandom(Math.imul(car.id + 1, 7919) ^ Math.round(sim.time * 30));
    car.spec = VEHICLES.taxi;
    this.next();
  }

  /** Finds a car to turn into a taxi. */
  static pick(sim: Simulation): Vehicle | null {
    const free = sim.cars.filter((c) => c.spec.kind === "car" && c.seg.kind === "lane" && !c.holds.length && c.broken < sim.time && c.seg.outs.length && c.seg.len - c.s > 25);
    return free.sort((a, b) => b.seg.len - b.s - (a.seg.len - a.s))[0] ?? null;
  }

  private from(): { link: Link; s: number } {
    const { car } = this;
    const link = car.seg.link ?? this.sim.wheel?.guide ?? car.next ?? car.link;
    return { link, s: car.seg.kind === "lane" ? car.s : 0 };
  }

  /** Somewhere at the side of the road that is a sensible drive away. */
  private spot(near: number, far: number): { link: Link; s: number; p: Pt; metres: number } | null {
    const at = this.from();
    const { net } = this.sim;
    const reach = distances(net, at.link);
    const all = net.links.filter((l) => l.len > 45 && !l.road.bridge && !l.road.closed && l.speed < 20 && l !== at.link && reach[l.idx] < Infinity);
    const wide = all.length ? all : net.links.filter((l) => l.len > 45 && l !== at.link && reach[l.idx] < Infinity);
    if (!wide.length) return null;
    const list = wide.map((link) => ({ link, metres: reach[link.idx] - at.s }));
    const good = list.filter((o) => o.metres > near && o.metres < far);
    const pool = good.length ? good : list.sort((a, b) => Math.abs(a.metres - near) - Math.abs(b.metres - near)).slice(0, 2);
    const { link, metres } = pool[Math.floor(this.random() * pool.length)];
    const s = link.len * (0.4 + this.random() * 0.25);
    const lane = link.lanes[0];
    const p = lane.path.at(s * (lane.len / link.len));
    // Standing on the pavement.
    return { link, s, p: { x: p.x + Math.sin(p.h) * 3.6, y: p.y - Math.cos(p.h) * 3.6 }, metres: metres + s };
  }

  private next(): void {
    // There has to be a way back from the edge of the map.
    const at = this.sim.net.gates.some((g) => g.enter && g.exit) ? this.spot(90, 380) : null;
    if (!at) return void (this.fare = null);
    let line = this.last;
    while (line === this.last) line = Math.floor(this.random() * LINES.length);
    this.last = line;
    this.fare = { ...at, name: NAMES[Math.floor(this.random() * NAMES.length)], line: LINES[line], aboard: false, far: 0, tipBy: 0 };
  }

  /** The roads may have been swapped underneath. */
  private live(link: Link): Link | null {
    return this.sim.net.links.find((l) => l.road.id === link.road.id && l.dir === link.dir) ?? null;
  }

  get there(): boolean {
    const { car, fare } = this;
    return !!fare && car.seg.link === fare.link && Math.abs(car.s - 2 - fare.s * (car.seg.len / fare.link.len)) < KERB;
  }

  /** Call after every step. Returns what has just happened. */
  step(): "aboard" | "paid" | "over" | null {
    this.clock -= DT;
    if (this.tick++ % 6 === 0) {
      const { wheel } = this.sim;
      // Half way through a junction, keep heading for the same way out.
      if (wheel?.car === this.car && this.car.seg.kind === "lane") wheel.guide = this.way()?.links[1] ?? null;
    }
    if (this.clock <= 0) return "over";
    if (!this.fare) this.next();
    const f = this.fare;
    if (!f) return null;
    const link = this.live(f.link);
    if (!link) {
      this.fare = null;
      return null;
    }
    f.link = link;
    if (!this.there || this.car.v > 1.5) return null;
    if (!f.aboard) {
      const to = this.spot(220, 900);
      if (!to) return null;
      const extra = to.metres / 9 + 18;
      Object.assign(f, to, { aboard: true, far: to.metres, tipBy: this.clock });
      this.clock += extra;
      this.news = `${f.name}: “${f.line}”`;
      return "aboard";
    }
    const tip = this.clock > f.tipBy + 3 ? Math.ceil((this.clock - f.tipBy) / 4) : 0;
    const pay = 3 + Math.round(f.far / 60);
    this.money += pay + tip;
    this.fares++;
    this.clock += 12;
    this.news = tip ? `£${pay} and a £${tip} tip from ${f.name}!` : `£${pay} from ${f.name}.`;
    this.next();
    return "paid";
  }

  /** Directions to the passenger, or to where they want to go. */
  way(): Way | null {
    const f = this.fare;
    if (!f) return null;
    const at = this.from();
    const { car } = this;
    const here = car.seg.kind === "lane" ? car.seg.len - car.s : 0;
    if (at.link === f.link && at.s < f.s + KERB) return { links: [], metres: Math.max(0, f.s - at.s), until: Math.max(0, f.s - at.s), turn: "stop" };
    const links = path(this.sim.net, at.link, f.link);
    if (!links) return null;
    const metres = links.slice(1).reduce((sum, l) => sum + l.len, here) - f.link.len + f.s;
    const b = links[1];
    let turn: Way["turn"] = "on";
    if (b) {
      if (b.road.id === at.link.road.id) turn = "back";
      else {
        const by = wrap(b.lanes[0].path.at(0).h - at.link.lanes[0].path.at(at.link.lanes[0].len).h);
        turn = by < -0.6 ? "left" : by > 0.6 ? "right" : "on";
      }
    }
    return { links, metres, until: here, turn };
  }
}

/** The ways on from a road, counting turning round at the edge of the map. */
function onward(net: Network, l: Link): Link[] {
  const out = l.next.map((n) => n.link);
  const gate = net.gates.find((g) => g.exit === l);
  if (gate?.enter) out.push(gate.enter);
  return out;
}

/** Metres from the start of one road to the start of every other. */
export function distances(net: Network, from: Link): number[] {
  const d = net.links.map(() => Infinity);
  d[from.idx] = 0;
  const open = [from];
  while (open.length) {
    open.sort((a, b) => d[b.idx] - d[a.idx]);
    const l = open.pop()!;
    for (const n of onward(net, l)) {
      const far = d[l.idx] + l.len + 8;
      if (far >= d[n.idx]) continue;
      d[n.idx] = far;
      open.push(n);
    }
  }
  return d;
}

/** The shortest way from one road to another, or all the way round and back to the same one. */
function path(net: Network, from: Link, to: Link): Link[] | null {
  const d = distances(net, from);
  const back = new Map<Link, Link>();
  let best = Infinity;
  for (const l of net.links) {
    if (d[l.idx] === Infinity) continue;
    for (const n of onward(net, l)) {
      const far = d[l.idx] + l.len + 8;
      if (n === from && to === from) {
        if (far < best) {
          best = far;
          back.set(from, l);
        }
      } else if (n !== from && Math.abs(far - d[n.idx]) < 1e-6 && !back.has(n)) back.set(n, l);
    }
  }
  if (to !== from && d[to.idx] === Infinity) return null;
  const out = [to];
  for (let l = back.get(to), i = 0; l && i < 200; l = back.get(l), i++) {
    out.unshift(l);
    if (l === from) return out;
  }
  return null;
}

