/**
 * Boom Town: a town that never stops growing. A new place turns up every week and wants roads. Trips earn money,
 * money buys roads, and it is over when somebody runs out of patience.
 *
 * It only knows about the map and the traffic, so a robot can play it in tests.
 */
import { price, railLength, type Prices } from "../model/cost";
import { addRoad, roadPath, roadsAt } from "../model/edit";
import { dist, makeRandom, Path, type Pt } from "../model/geometry";
import { emptyMap, MARKS, type MapDoc, type Mark } from "../model/types";
import { DT, type Simulation } from "./simulation";

/** Seconds in a week. */
export const WEEK = 60;
export const DAYS = ["Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday", "Sunday"];
/** Thousands of pounds. */
const START = 500;
const FARE = 9;
/** Seconds before a new place minds that nobody has built it a road. */
const GRACE = 30;
const STUB = 42;

export interface Place {
  id: number;
  name: string;
  mark: Mark;
  /** The week it arrived, and the time. */
  week: number;
  born: number;
  /** 0 is content. At 1 it is all over. */
  anger: number;
  /** Somewhere it cannot get to. */
  cut: string;
  /** Extra traffic until this time, on match days. */
  surge: number;
}

export interface Perk {
  id: string;
  name: string;
  about: string;
  /** How many times it can be taken. */
  most: number;
}

export const PERKS: Perk[] = [
  { id: "grant", name: "Council grant", about: "£600k to spend, right now.", most: 99 },
  { id: "tarmac", name: "Cheap tarmac", about: "Roads cost a fifth less.", most: 3 },
  { id: "bridges", name: "Bridge builders", about: "Bridges cost half as much extra.", most: 2 },
  { id: "junctions", name: "Lights on the house", about: "Traffic lights and roundabouts are free.", most: 1 },
  { id: "buses", name: "Bus passes", about: "One driver in eight takes the bus instead.", most: 4 },
  { id: "tolls", name: "Toll booths", about: "Every trip earns a quarter more.", most: 4 },
  { id: "tea", name: "Tea van", about: "Everyone calms down, and waits a bit longer from now on.", most: 3 },
  { id: "lessons", name: "Driving lessons", about: "Drivers leave smaller gaps, so more fit through.", most: 3 },
  { id: "holiday", name: "Bank holiday", about: "Nobody new moves in next week.", most: 99 },
];

const NAMES: Record<Mark, string[]> = {
  homes: ["Ashby", "Meadow Lane", "Oakwood", "Brookfield", "Fairview", "Larkhill", "Willow End"],
  offices: ["Business Park", "Exchange Square", "Tech Quarter", "City Point", "Paper Street"],
  stadium: ["United Park", "Rovers Ground"],
  factory: ["Biscuit Works", "Brick Works", "Sock Factory"],
  castle: ["Castle Hill", "Old Fort"],
  hospital: ["Royal Hospital", "St Mary's"],
  farm: ["Hollow Farm", "Turnip Farm", "Goose Farm"],
  funfair: ["Funfair", "Pleasure Beach"],
};

/** Cars a minute when it arrives, how much that grows each week, and how popular it is. */
const TRADE: Record<Mark, [start: number, growth: number, pull: number]> = {
  homes: [4.5, 1.2, 1], offices: [4, 1.2, 1.7], stadium: [3, 0.8, 1.2], factory: [4, 0.9, 1.2],
  castle: [2.5, 0.6, 0.9], hospital: [3.5, 0.9, 1.1], farm: [2, 0.5, 0.6], funfair: [3, 0.8, 1.2],
};

export interface State {
  seed: number;
  /** The date, in the town everybody gets today. */
  daily: string;
  week: number;
  clock: number;
  time: number;
  money: number;
  trips: number;
  perks: string[];
  places: Place[];
  skip: boolean;
  offer: string[];
  over: string;
}

export class Boom implements State {
  seed: number;
  daily: string;
  week = 1;
  clock = 0;
  time = 0;
  money = START;
  trips = 0;
  perks: string[] = [];
  places: Place[] = [];
  skip = false;
  /** Perks to choose between. The game waits. */
  offer: string[] = [];
  /** The name of whoever gave up. */
  over = "";
  /** Things to tell the player, oldest first. */
  news: string[] = [];
  /** A place that has just arrived, to look at. */
  arrival: number | null = null;
  private paid = 0;
  private railway = 0;
  private counted = -1;
  private tick = 0;
  private readonly riverAt: number;
  private readonly sites: Pt[];

  constructor(seed: number, daily = "") {
    this.seed = seed;
    this.daily = daily;
    this.riverAt = (this.roll(3000)() - 0.5) * 110;
    this.sites = this.plan();
  }

  private roll(k: number): () => number {
    return makeRandom((Math.imul(this.seed, 7919) ^ Math.imul(k + 1, 104729)) >>> 0);
  }

  /** Where places may turn up, nearest first. */
  private plan(): Pt[] {
    const r = this.roll(1000);
    const out: Pt[] = [{ x: -150, y: 0 }, { x: 150, y: 0 }, { x: this.riverAt < 0 ? 95 : -95, y: r() < 0.5 ? -200 : 200 }];
    for (let i = 0; i < 600 && out.length < 60; i++) {
      const far = 200 + out.length * 15 + r() * 60;
      const a = r() * Math.PI * 2;
      const p = { x: Math.cos(a) * far * 1.15, y: Math.sin(a) * far * 0.85 };
      if (out.every((o) => dist(o, p) > 125)) out.push(p);
    }
    return out;
  }

  /** The first map: two places joined up, and a third waiting. */
  begin(): MapDoc {
    const r = this.roll(2000);
    const m = emptyMap(this.daily ? "Today's town" : "Boom Town");
    if (r() < 0.7) {
      const x = this.riverAt;
      m.rivers = [{ width: 24 + r() * 14, pts: [-1400, -700, -300, 0, 300, 700, 1400].map((y) => ({ x: x + (y ? (r() - 0.5) * 80 : 0), y })) }];
    }
    addRoad(m, { from: this.sites[0], to: this.sites[1], type: "street", banks: true });
    for (const [i, mark] of (["homes", "offices", "homes"] as const).entries()) this.settle(m, this.sites[i], mark, r);
    this.arrival = null;
    this.price(m);
    this.news = [`${this.places[2].name} needs a road. Join it to the town.`];
    return m;
  }

  /** Puts a place on the map, with the start of a road if it has none. */
  private settle(m: MapDoc, p: Pt, mark: Mark, r: () => number): void {
    let n = m.nodes.find((o) => dist(o, p) < 2);
    if (!n) {
      const d = Math.hypot(p.x, p.y);
      const in_ = { x: p.x * (1 - STUB / d), y: p.y * (1 - STUB / d) };
      addRoad(m, { from: p, to: in_, type: "street" });
      n = m.nodes.find((o) => dist(o, p) < 2)!;
      const inner = m.nodes.find((o) => dist(o, in_) < 2);
      if (inner) Object.assign(inner, { inflow: 0, pull: 0 });
    }
    const taken = this.places.map((o) => o.name);
    const free = NAMES[mark].filter((o) => !taken.includes(o));
    const name = free.length ? free[Math.floor(r() * free.length)] : `${NAMES[mark][Math.floor(r() * NAMES[mark].length)]} ${taken.length}`;
    Object.assign(n, { name, mark, inflow: TRADE[mark][0], pull: TRADE[mark][2] });
    this.places.push({ id: n.id, name, mark, week: this.week, born: this.time, anger: 0, cut: "", surge: 0 });
    this.arrival = n.id;
  }

  has(id: string): number {
    return this.perks.filter((p) => p === id).length;
  }

  get prices(): Prices {
    return { road: 0.8 ** this.has("tarmac"), bridge: 0.5 ** this.has("bridges"), junction: this.has("junctions") ? 0 : 1 };
  }

  get fare(): number {
    return FARE * (1 + 0.25 * this.has("tolls"));
  }

  /** Takes the map as it is now as paid for. */
  private price(m: MapDoc): void {
    this.paid = price(m, this.prices);
    this.railway = railLength(m);
  }

  /** What would be left after paying for the map as it is now. */
  balance(m: MapDoc): number {
    return Math.round(this.money - (price(m, this.prices) - this.paid));
  }

  /** Pays for the changes. Taking a road away gives its price back. */
  settleUp(m: MapDoc): void {
    this.money = this.balance(m);
    this.price(m);
  }

  /** Says why a change is not allowed, or nothing if it is fine. */
  broken(m: MapDoc, before: { x: number; y: number; id: number }[]): string {
    for (const p of this.places) {
      const n = m.nodes.find((o) => o.id === p.id);
      const was = before.find((o) => o.id === p.id);
      if (!n || !roadsAt(m, p.id).length) return `${p.name} has to keep its road.`;
      if (was && dist(n, was) > 1) return `${p.name} has to stay where it is.`;
      if (roadsAt(m, p.id).length > 1) return `Only one road fits at ${p.name}. Join it further along.`;
    }
    if (railLength(m) < this.railway - 5) return "The railway has to stay.";
    const left = this.balance(m);
    if (left < 0 && left < this.money) return `You are £${Math.ceil(-left)}k short.`;
    return "";
  }

  /** Loose ends the player leaves bring no traffic. */
  tidy(m: MapDoc): void {
    for (const n of m.nodes) if (!this.places.some((p) => p.id === n.id) && roadsAt(m, n.id).length === 1) Object.assign(n, { inflow: 0, pull: 0 });
  }

  /** Gets a simulation ready to play in. */
  dress(sim: Simulation): void {
    sim.demand = 0.875 ** this.has("buses");
    sim.keen = 0.88 ** this.has("lessons");
    sim.days = false;
    this.counted = sim.arrived;
  }

  /** Call after every step of the simulation. Returns true if the roads have changed. */
  step(sim: Simulation, m: MapDoc): boolean {
    if (this.over || this.offer.length) return false;
    this.time += DT;
    this.clock += DT;
    if (this.counted < 0 || sim.arrived < this.counted) this.counted = sim.arrived;
    const made = sim.arrived - this.counted;
    if (made) {
      this.counted = sim.arrived;
      this.trips += made;
      this.money += made * this.fare;
    }
    if (this.tick++ % 15 === 0) this.moods(sim, m);
    if (this.clock < WEEK) return false;
    this.clock -= WEEK;
    this.week++;
    return this.grow(sim, m);
  }

  private moods(sim: Simulation, m: MapDoc): void {
    const patience = 1 + 0.25 * this.has("tea");
    const dt = 15 * DT;
    const ways = new Map(this.places.map((p) => [p, sim.gates.find((o) => o.gate.node.id === p.id)?.gate.enter ?? null]));
    const goes = (p: Place, q: Place) => {
      const enter = ways.get(p);
      return !!enter && !enter.road.closed && !!sim.routes.get(q.id)?.[enter.idx];
    };
    // The town is whichever place can reach the most others. Anybody who cannot get there and back is cut off.
    const ties = (p: Place) => this.places.filter((q) => q !== p && goes(p, q) && goes(q, p)).length;
    const hub = this.places.reduce((a, b) => (ties(b) > ties(a) ? b : a));
    for (const p of this.places) {
      const g = sim.gates.find((o) => o.gate.node.id === p.id);
      const n = m.nodes.find((o) => o.id === p.id);
      if (!g || !n) continue;
      const [start, growth] = TRADE[p.mark];
      n.inflow = Math.min(30, start + growth * (this.week - p.week)) * (p.surge > this.time ? 3 : 1);
      p.cut = p === hub || (goes(p, hub) && goes(hub, p)) ? "" : hub.name;
      let by = -1 / 18;
      if (p.cut) by = this.time - p.born > GRACE ? 1 / 55 : 0;
      if (g.queue > 3) by = Math.max(by, Math.min(1, (g.queue - 2) / 10) / 45);
      p.anger = Math.max(0, p.anger + (by * dt) / (by > 0 ? patience : 1));
      if (p.anger >= 1 && !this.over) this.over = p.name;
    }
  }

  private grow(sim: Simulation, m: MapDoc): boolean {
    const r = this.roll(this.week);
    const names = this.places.length;
    this.news = [];
    if (this.skip) this.news.push("Bank holiday: nobody new this week.");
    else {
      const site = this.sites.find((s) => this.fits(m, s));
      const kinds = MARKS.filter((k) => this.places.filter((p) => p.mark === k).length < (k === "homes" ? 7 : k === "offices" ? 5 : 2));
      // Everything turns up once before most things turn up twice.
      const fresh = kinds.filter((k) => !this.places.some((p) => p.mark === k));
      const pool = fresh.length && r() < 0.7 ? fresh : kinds;
      if (site && pool.length) {
        this.settle(m, site, pool[Math.floor(r() * pool.length)], r);
        this.news.push(`${this.places[names].name} has arrived. Give it a road.`);
      }
    }
    this.skip = false;
    // The weather changes, and things happen.
    const sky = r();
    const was = sim.weather;
    sim.weather = this.week < 4 ? "dry" : sky < 0.16 ? "rain" : sky < 0.23 ? "snow" : "dry";
    if (sim.weather !== was) this.news.push(sim.weather === "dry" ? "The weather has cleared up." : sim.weather === "rain" ? "Rain all week. Traffic will be slower." : "Snow! Everyone is crawling.");
    if (this.week >= 6 && !this.railway && r() < 0.5) this.layRailway(m, r);
    const ground = this.places.find((p) => p.mark === "stadium" && p.week < this.week);
    const luck = r();
    if (ground && luck < 0.45) {
      ground.surge = this.time + 28;
      this.news.push(`Match day at ${ground.name}! Expect a crowd.`);
    } else if (this.week > 3 && luck > 0.8 && sim.mischief.cows(sim, r)) this.news.push("Cows on the road!");
    else if (this.week > 9 && luck > 0.72 && luck < 0.8) {
      sim.mischief.add("rex", { x: 0, y: 0 }, sim);
      this.news.push("Something very large is walking towards town.");
    }
    const can = PERKS.filter((p) => this.has(p.id) < p.most && (p.id !== "bridges" || m.rivers || this.railway));
    while (this.offer.length < 3 && can.length) this.offer.push(can.splice(Math.floor(r() * can.length), 1)[0].id);
    this.price(m);
    return true;
  }

  /** Is there space for a place here? */
  private fits(m: MapDoc, s: Pt): boolean {
    if (this.places.some((p) => dist(m.nodes.find((n) => n.id === p.id) ?? { x: 1e6, y: 0 }, s) < 90)) return false;
    const d = Math.hypot(s.x, s.y);
    const line = [0, STUB / 2, STUB].map((k) => ({ x: s.x * (1 - k / d), y: s.y * (1 - k / d) }));
    // The place itself stands beyond the end of its road.
    const yard = { x: s.x * (1 + 34 / d), y: s.y * (1 + 34 / d) };
    for (const r of m.rivers ?? []) {
      const river = new Path(r.pts);
      if ([...line, yard].some((p) => river.nearest(p).d < r.width / 2 + 28)) return false;
    }
    return m.roads.every((r) => {
      const path = roadPath(m, r);
      return line.every((p) => path.nearest(p).d > 20) && path.nearest(yard).d > 34;
    });
  }

  /** A main line straight through the middle of everything. */
  private layRailway(m: MapDoc, r: () => number): void {
    const far = Math.max(420, ...m.nodes.map((n) => Math.abs(n.x) + 170));
    for (let i = 0; i < 60; i++) {
      const y = (r() - 0.5) * 420;
      const tilt = (r() - 0.5) * 60;
      const at = (x: number) => ({ x, y: y + (x / far) * tilt });
      const line = new Path([at(-far), at(far)]);
      if (m.nodes.some((n) => line.nearest(n).d < 24)) continue;
      if (this.places.some((p) => { const n = m.nodes.find((o) => o.id === p.id)!; const d = Math.hypot(n.x, n.y); return line.nearest({ x: n.x * (1 + 34 / d), y: n.y * (1 + 34 / d) }).d < 34; })) continue;
      const xs = [-far];
      if (m.rivers) {
        const river = new Path(m.rivers[0].pts);
        let mid = 0;
        for (let x = -300; x <= 300; x += 5) if (river.nearest(at(x)).d < river.nearest(at(mid)).d) mid = x;
        xs.push(mid - 45, mid + 45);
      }
      xs.push(far);
      // Its ends of the river bridge must not land on a road.
      if (xs.slice(1, -1).some((x) => m.roads.some((o) => roadPath(m, o).nearest(at(x)).d < 26))) continue;
      for (let k = 1; k < xs.length; k++) addRoad(m, { from: at(xs[k - 1]), to: at(xs[k]), type: "rail" });
      for (const n of m.nodes) if (Math.abs(Math.abs(n.x) - far) < 1) n.trains = 30;
      this.railway = railLength(m);
      this.news.push("A railway has been built right through town.");
      return;
    }
  }

  /** Takes one of the perks on offer, and the week begins. */
  take(id: string, sim: Simulation, m: MapDoc): void {
    if (!this.offer.includes(id)) return;
    this.offer = [];
    this.perks.push(id);
    if (id === "grant") this.money += 600;
    if (id === "holiday") this.skip = true;
    if (id === "tea") for (const p of this.places) p.anger = 0;
    this.dress(sim);
    this.price(m);
  }

  /** How worried to be, 0 to 1, by place. */
  get worst(): Place {
    return this.places.reduce((a, b) => (b.anger > a.anger ? b : a));
  }

  save(): State {
    const { seed, daily, week, clock, time, money, trips, perks, places, skip, offer, over } = this;
    return { seed, daily, week, clock, time, money, trips, perks, places, skip, offer, over };
  }

  /** Picks up a saved game, or returns null if it does not make sense. */
  static load(data: unknown, m: MapDoc): Boom | null {
    const s = data as State | null;
    const num = (v: unknown) => typeof v === "number" && Number.isFinite(v);
    if (!s || ![s.seed, s.week, s.clock, s.time, s.money, s.trips].every(num) || !Array.isArray(s.places) || s.places.length < 2 || !Array.isArray(s.perks) || !Array.isArray(s.offer) || s.over) return null;
    const known = (id: unknown) => PERKS.some((p) => p.id === id);
    if (!s.perks.every(known) || !s.offer.every(known)) return null;
    if (!s.places.every((p) => p && MARKS.includes(p.mark) && typeof p.name === "string" && [p.anger, p.born, p.week, p.surge].every(num) && m.nodes.some((n) => n.id === p.id))) return null;
    const b = new Boom(s.seed, typeof s.daily === "string" ? s.daily : "");
    Object.assign(b, { week: s.week, clock: s.clock, time: s.time, money: s.money, trips: s.trips, perks: s.perks, places: s.places.map((p) => ({ ...p, cut: "" })), skip: !!s.skip, offer: s.offer });
    b.price(m);
    return b;
  }
}

/** The same town for everyone on the same day. */
export const today = (now = new Date()): string => `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}-${String(now.getDate()).padStart(2, "0")}`;
export const seedOf = (day: string): number => [...day].reduce((h, c) => Math.imul(h ^ c.charCodeAt(0), 16777619) >>> 0, 2166136261) >>> 1;
