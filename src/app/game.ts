/** Holds everything together: the map, the traffic, the tools and the camera. No React in here. */
import { CHALLENGES, TRIAL, type Challenge } from "../model/challenges";
import { BRIDGE, pounds } from "../model/cost";
import { addRoad, flipRoad, inWater, moveNode, nodeOf, removeNode, removeRoad, resettle, roadOf, roadPath, roadsAt, settle, splitRoad, JOIN, MIN_ROAD } from "../model/edit";
import { clamp, curvePts, dist, Path, wrap, type Pt } from "../model/geometry";
import { PRESETS } from "../model/presets";
import { looseEnds, placeStamp, spin, stampLines, STAMPS } from "../model/stamps";
import { bestScore, loadCurrent, loadWork, saveCurrent, saveWork, setBestScore, winStars } from "../model/storage";
import { ROAD_TYPES, type MapDoc, type NodeDoc, type RoadDoc, type RoadTypeId } from "../model/types";
import { buildNetwork, type Network } from "../net/network";
import { reachOf, Renderer, type Camera, type Draft, type Ghost, type Pick } from "../render/renderer";
import { carPose } from "../render/cars";
import { darkness } from "../sim/clock";
import { DT, Simulation, type Weather, type Wheel } from "../sim/simulation";
import type { Vehicle } from "../sim/vehicle";
import { Rules, type Trial } from "./play";
import { Sound } from "./sound";

export type Tool = "select" | "road" | "bulldoze" | "stamp";

/** The stamp that adds a pedestrian crossing instead of roads. */
export const CROSSING = "crossing";

/** One point on the chart of how things have gone. */
export interface Moment {
  flow: number;
  trips: number;
  /** The roads were changed around now. */
  edit: boolean;
}
const EVERY = 5;
const MOMENTS = 120;

/** Licence points. Twelve and you are off the road. */
const POINTS = { red: 3, crash: 6 };
export const LIMIT = 12;
export const pointsOf = (w: Wheel): number => w.reds * POINTS.red + w.crashes * POINTS.crash;

export interface Test {
  running: boolean;
  /** Traffic multiplier it has reached. */
  level: number;
  best: number;
  bad: number;
  since: number;
  before: number;
}

const HISTORY = 120;
const WARM_UP = 150;

export class Game {
  map: MapDoc;
  sim: Simulation;
  cam: Camera = { x: 0, y: 0, zoom: 1.6 };
  tool: Tool = "select";
  roadType: RoadTypeId = "avenue";
  curved = false;
  bridge = false;
  speed = 1;
  paused = false;
  heat = false;
  night = false;
  chosen: Pick = null;
  hover: Pick = null;
  follow = false;
  test: Test | null = null;
  result: { level: number; perMinute: number; record: boolean } | null = null;
  message = "";

  // The sky
  weather: Weather = "dry";
  days = false;
  emergencies = true;

  // Challenges
  rules: Rules | null = null;
  trial: Trial | null = null;
  verdict: { flow: number; stars: number; best: number } | null = null;

  // At the wheel
  ride: { wheel: Wheel; began: number; link: number } | null = null;
  rideOver: { metres: number; seconds: number; points: number; arrived: boolean } | null = null;

  // Ready-made junctions
  stamp = STAMPS[0].id;
  stampTurn = 0;

  history: Moment[] = [];
  private nextMoment = 0;
  private edited = false;
  readonly sound = new Sound();
  private nextSound = 0;
  /** The road whose lane arrows are being set, to point it out on the map. */
  arm: number | null = null;

  /** Road being drawn: where it starts, and the bend if it is curved. */
  start: Pt | null = null;
  bend: Pt | null = null;
  draftTo: Pt | null = null;
  snap: Pt | null = null;
  private pointer: Pt | null = null;

  private past: string[] = [];
  private future: string[] = [];
  private lastEdit = { key: "", at: 0 };
  private renderer: Renderer | null = null;
  private frame = 0;
  private last = 0;
  private owed = 0;
  private listeners = new Set<() => void>();
  version = 0;
  private saveTimer = 0;
  private messageTimer = 0;
  private rebuildDue = false;
  /** Set when browser storage is full or switched off. */
  unsaved = false;

  constructor(shared: MapDoc | null = null) {
    this.map = shared ?? loadCurrent() ?? PRESETS[0].make();
    this.sim = this.warm(this.map);
  }

  // --- Listening ----------------------------------------------------------

  subscribe = (fn: () => void): (() => void) => {
    this.listeners.add(fn);
    return () => this.listeners.delete(fn);
  };
  getVersion = (): number => this.version;

  changed(): void {
    this.version++;
    for (const fn of this.listeners) fn();
  }

  set(change: Partial<Settings>): void {
    Object.assign(this, change);
    this.changed();
  }

  say(text: string): void {
    this.message = text;
    clearTimeout(this.messageTimer);
    this.messageTimer = window.setTimeout(() => this.set({ message: "" }), 3200);
    this.changed();
  }

  // --- Running ------------------------------------------------------------

  attach(canvas: HTMLCanvasElement): () => void {
    this.renderer = new Renderer(canvas);
    this.renderer.resize();
    this.fit();
    const watch = new ResizeObserver(() => this.renderer?.resize());
    watch.observe(canvas);
    const loop = (now: number) => {
      this.frame = requestAnimationFrame(loop);
      this.tick(now);
    };
    this.frame = requestAnimationFrame(loop);
    return () => {
      cancelAnimationFrame(this.frame);
      watch.disconnect();
      this.renderer = null;
    };
  }

  private tick(now: number): void {
    const passed = Math.min(0.1, (now - this.last) / 1000);
    this.last = now;
    if (this.rebuildDue) this.rebuild();
    if (this.trial) this.runTrial();
    else if (!this.paused) {
      this.owed += passed * (this.ride ? 1 : this.speed);
      const began = performance.now();
      while (this.owed >= DT) {
        this.sim.step();
        this.owed -= DT;
        // On a slow machine, run slower instead of freezing.
        if (performance.now() - began > 24) this.owed = 0;
      }
      this.runTest(passed * this.speed);
    }
    this.listen(now);
    this.noteFlow();
    this.runRide();
    const car = this.car;
    if (this.chosen?.kind === "car" && !car) this.set({ chosen: null, follow: false });
    const watched = this.ride?.wheel.car ?? (this.follow ? car : null);
    if (watched) {
      const p = carPose(this.sim, watched, this.since);
      // At the wheel, look further ahead the faster it goes.
      const ahead = this.ride ? Math.min(watched.v * 1.6, 130 / this.cam.zoom) : 0;
      const pull = this.ride ? 0.07 : 0.12;
      this.cam.x += (p.x + Math.cos(p.h) * ahead - this.cam.x) * pull;
      this.cam.y += (p.y + Math.sin(p.h) * ahead - this.cam.y) * pull;
    }
    this.renderer?.draw(this.sim, this.cam, {
      chosen: this.chosen, hover: this.hover, removing: this.tool === "bulldoze", drawing: this.tool === "road",
      draft: this.draft, snap: this.tool === "road" ? this.snap : null, handle: this.handle,
      heat: this.heat, dark: this.dark, since: this.since, labels: !this.ride, ghost: this.ghost, arm: this.arm, driving: this.ride?.wheel.car.id ?? -1,
    }, now);
  }

  get dark(): number {
    return this.night ? 1 : this.days ? darkness(this.sim.clock) : 0;
  }

  /** Puts the player's weather and so on into a new simulation. */
  private dress(sim: Simulation): Simulation {
    const calm = !!this.rules;
    sim.weather = calm ? "dry" : this.weather;
    sim.days = !calm && this.days;
    sim.emergencies = !calm && this.emergencies;
    return sim;
  }

  sky(change: { weather?: Weather; days?: boolean; night?: boolean; emergencies?: boolean }): void {
    Object.assign(this, change);
    this.dress(this.sim);
    this.changed();
  }

  private get since(): number {
    return this.paused ? 0 : this.owed;
  }

  /** Starts with traffic already on the roads. */
  private warm(map: MapDoc): Simulation {
    this.history = [];
    this.nextMoment = 0;
    const sim = this.dress(new Simulation(buildNetwork(map), (Math.random() * 1e9) | 0));
    const until = performance.now() + 700;
    for (let i = 0; i < WARM_UP / DT && performance.now() < until; i++) sim.step();
    sim.happened.length = 0;
    return sim;
  }

  private rebuild(): void {
    this.rebuildDue = false;
    this.sim.setNetwork(buildNetwork(this.map));
  }

  // --- Changing the map ---------------------------------------------------

  /** Makes a change that can be undone. Changes with the same key close together count as one. */
  edit(fn: (m: MapDoc) => void, key = "", roads = true): void {
    if (this.trial) return;
    this.remember(key);
    fn(this.map);
    if (this.refused()) return;
    if (roads) {
      this.rebuild();
      this.edited = true;
    }
    this.store();
    this.checkChosen();
    this.changed();
  }

  /** Puts back a change that the challenge does not allow. */
  private refused(): boolean {
    const why = this.rules?.broken(this.map);
    if (!why) {
      this.rules?.tidy(this.map);
      return false;
    }
    this.map = JSON.parse(this.past.pop()!) as MapDoc;
    this.lastEdit.key = "";
    this.rebuild();
    this.checkChosen();
    this.sound.wrong();
    this.say(why);
    return true;
  }

  private remember(key: string): void {
    const now = performance.now();
    const again = key !== "" && key === this.lastEdit.key && now - this.lastEdit.at < 1200;
    this.lastEdit = { key, at: now };
    if (again) return;
    this.past.push(JSON.stringify(this.map));
    if (this.past.length > HISTORY) this.past.shift();
    this.future = [];
  }

  get canUndo(): boolean {
    return this.past.length > 0;
  }
  get canRedo(): boolean {
    return this.future.length > 0;
  }
  undo(): void {
    this.swap(this.past, this.future);
  }
  redo(): void {
    this.swap(this.future, this.past);
  }
  private swap(from: string[], to: string[]): void {
    if (this.trial) return;
    const doc = from.pop();
    if (!doc) return;
    this.edited = true;
    to.push(JSON.stringify(this.map));
    this.map = JSON.parse(doc) as MapDoc;
    this.lastEdit.key = "";
    this.cancelDraft();
    this.rebuild();
    this.store();
    this.checkChosen();
    this.changed();
  }

  private store(): void {
    clearTimeout(this.saveTimer);
    const work = this.rules?.challenge.id;
    this.saveTimer = window.setTimeout(() => {
      const failed = !(work ? saveWork(work, this.map) : saveCurrent(this.map));
      if (failed !== this.unsaved) this.set({ unsaved: failed });
    }, 300);
  }

  private checkChosen(): void {
    const has = (p: Pick) => !p || p.kind === "car" || (p.kind === "road" ? this.map.roads : this.map.nodes).some((o) => o.id === p.id);
    if (!has(this.chosen)) this.chosen = null;
    this.hover = null;
  }

  /** Opens a map to play with freely, or as a challenge. */
  open(map: MapDoc, challenge: Challenge | null = null): void {
    this.flush();
    this.stopTest(false);
    this.trial = null;
    this.verdict = null;
    this.ride = null;
    this.rideOver = null;
    this.arm = null;
    this.rules = challenge ? new Rules(challenge) : null;
    this.speed = 1;
    this.paused = false;
    this.past = [];
    this.future = [];
    this.map = map;
    this.sim = this.warm(map);
    this.chosen = null;
    this.hover = null;
    this.follow = false;
    this.result = null;
    this.cancelDraft();
    this.tool = map.roads.length ? "select" : "road";
    this.fit();
    this.store();
    this.changed();
  }

  /** Saves now rather than in a moment, before moving to another map. */
  private flush(): void {
    clearTimeout(this.saveTimer);
    if (this.rules) saveWork(this.rules.challenge.id, this.map);
    else saveCurrent(this.map);
  }

  // --- Challenges ---------------------------------------------------------

  startChallenge(c: Challenge, afresh = false): void {
    const work = afresh ? null : loadWork(c.id);
    this.open(work && !new Rules(c).broken(work) ? work : c.make(), c);
  }

  leaveChallenge(): void {
    // The map from before is still in storage: challenges are kept apart from it.
    this.flush();
    const back = loadCurrent() ?? PRESETS[0].make();
    this.open(back);
  }

  get nextChallenge(): Challenge | null {
    const at = CHALLENGES.findIndex((c) => c.id === this.rules?.challenge.id);
    return at < 0 ? null : (CHALLENGES[at + 1] ?? null);
  }

  /** Runs five minutes of the same traffic everybody gets, sped up. */
  startTrial(): void {
    if (!this.rules || this.trial) return;
    const why = this.rules.notReady(this.map);
    if (why) {
      this.sound.wrong();
      return this.say(why);
    }
    this.setTool("select");
    this.chosen = null;
    this.verdict = null;
    this.stopRide();
    this.history = [];
    this.nextMoment = 0;
    this.sim = this.dress(new Simulation(buildNetwork(this.map), TRIAL.seed));
    for (let i = 0; i < TRIAL.warm / DT; i++) this.sim.step();
    const total = Math.round(TRIAL.length / DT);
    this.trial = { sum: 0, count: 0, left: total, total };
    this.paused = false;
    this.fit();
    this.changed();
  }

  private runTrial(): void {
    const t = this.trial!;
    const until = performance.now() + 12;
    // About fifteen seconds in all.
    for (let i = 0; i < 10 && t.left > 0 && performance.now() < until; i++) {
      this.sim.step();
      t.left--;
      if (t.left % 30 === 0) {
        t.sum += this.sim.stats().flow;
        t.count++;
      }
    }
    if (t.left > 0) return;
    const flow = Math.round(t.sum / t.count);
    const { challenge } = this.rules!;
    const stars = this.rules!.stars(flow);
    winStars(challenge.id, stars);
    this.trial = null;
    this.verdict = { flow, stars, best: challenge.stars[Math.min(2, stars)] };
    if (stars) this.sound.star(stars);
    else this.sound.wrong();
    this.changed();
  }

  stopTrial(): void {
    this.trial = null;
    this.changed();
  }

  // --- At the wheel -------------------------------------------------------

  drive(c: Vehicle): void {
    this.stopTest(false);
    this.setTool("select");
    this.sim.drive(c);
    this.ride = { wheel: this.sim.wheel!, began: this.sim.time, link: c.link.idx };
    this.rideOver = null;
    this.chosen = null;
    this.hover = null;
    this.paused = false;
    this.cam.zoom = Math.max(5, this.cam.zoom);
    this.changed();
  }

  /** Which pedal is down: 1 to go, -1 to brake. */
  pedal(go: number): void {
    if (this.ride) this.ride.wheel.go = go;
  }

  /** Moves over a lane, and signals for the next junction. */
  signal(way: -1 | 1): void {
    const w = this.ride?.wheel;
    if (!w) return;
    if (w.turn === -way) w.turn = 0;
    else {
      w.turn = way;
      w.over = way;
    }
    this.changed();
  }

  stopRide(): void {
    if (!this.ride) return;
    this.finishRide(false);
    this.sim.letGo();
  }

  private finishRide(arrived: boolean): void {
    const { wheel, began } = this.ride!;
    this.rideOver = { metres: Math.round(wheel.metres), seconds: Math.round(this.sim.time - began), points: pointsOf(wheel), arrived };
    this.ride = null;
    this.changed();
  }

  private runRide(): void {
    const r = this.ride;
    if (!r) return;
    if (this.sim.wheel !== r.wheel) return this.finishRide(!this.sim.cars.includes(r.wheel.car));
    const link = r.wheel.car.seg.link?.idx;
    if (link !== undefined && link !== r.link) {
      // Round the corner, so stop signalling.
      r.link = link;
      r.wheel.turn = 0;
      r.wheel.over = 0;
      this.changed();
    }
    if (pointsOf(r.wheel) >= LIMIT) this.stopRide();
  }

  // --- Sound, messages and the chart ---------------------------------------

  /** Turns what has happened into sounds and messages. */
  private listen(now: number): void {
    const { sim, sound } = this;
    for (const h of sim.happened) {
      if (h === "crash") {
        sound.crash();
        if (this.ride) this.say(`Crash! ${POINTS.crash} points on your licence.`);
      } else if (h === "red") {
        sound.wrong();
        this.say(`That was red. ${POINTS.red} points on your licence.`);
      } else if (h === "train" && !this.trial && this.cam.zoom > 1) sound.horn();
    }
    sim.happened.length = 0;
    if (now < this.nextSound) return;
    this.nextSound = now + 120;
    if (this.paused || document.hidden) return sound.hush();
    const r = this.renderer;
    if (!r) return;
    const w = r.width / this.cam.zoom / 2;
    const h = r.height / this.cam.zoom / 2;
    const heard = (p: Pt) => Math.abs(p.x - this.cam.x) < w && Math.abs(p.y - this.cam.y) < h;
    let near = 0;
    let siren = 0;
    for (const c of sim.cars) {
      if (!heard(c.seg.path.at(c.s))) continue;
      near += Math.min(1, c.v / 12);
      if (c.spec.kind === "ambulance") siren = 1;
    }
    const close = clamp(this.cam.zoom / 4, 0.2, 1);
    const bell = this.sim.net.tracks.some((t) => t.crossings.some((x) => x.junction.shut && heard(x.junction.node)));
    sound.update({ hum: Math.min(1, near / 40) * (0.4 + close * 0.6), siren: siren * close, bell: bell && !this.trial ? close : 0, rain: sim.weather === "rain" ? 1 : 0, engine: this.ride ? this.ride.wheel.car.v : null });
  }

  private noteFlow(): void {
    const { time } = this.sim;
    if (time < this.nextMoment && this.nextMoment - time <= EVERY) return;
    // The clock goes back to nothing when the roads are cleared.
    if (time < this.nextMoment - EVERY) this.history = [];
    this.nextMoment = time + EVERY;
    const s = this.sim.stats();
    this.history.push({ flow: s.flow, trips: s.perMinute, edit: this.edited });
    this.edited = false;
    if (this.history.length > MOMENTS) this.history.shift();
  }

  // --- Ready-made junctions -----------------------------------------------

  /** Where the stamp would land: lined up with the road or the road end it is near. */
  private landing(): { p: Pt; turn: number; ok: boolean } | null {
    const p = this.pointer;
    if (this.tool !== "stamp" || !p) return null;
    const reach = Math.max(12, 26 / this.cam.zoom);
    let near: { x: number; y: number; h: number; d: number; r: RoadDoc; s: number; len: number } | null = null;
    for (const r of this.map.roads) {
      if (r.type === "rail") continue;
      const path = roadPath(this.map, r);
      const q = path.nearest(p);
      if (q.d < reach && (!near || q.d < near.d)) near = { x: q.x, y: q.y, h: path.at(q.s).h, d: q.d, r, s: q.s, len: path.length };
    }
    if (this.stamp === CROSSING) {
      const t = near && ROAD_TYPES[near.r.type];
      const ok = !!near && !near.r.bridge && t!.mph < 50 && near.s > 18 && near.len - near.s > 18;
      return near ? { p: near, turn: near.h, ok } : { p, turn: 0, ok: false };
    }
    const s = STAMPS.find((o) => o.id === this.stamp)!;
    const turn = this.stampTurn;
    // An end that is close to a loose road end joins onto it.
    let best: Pt | null = null;
    let gap = reach;
    for (const end of looseEnds(s)) {
      const q = spin(end, turn);
      for (const n of this.map.nodes) {
        const d = dist(n, { x: p.x + q.x, y: p.y + q.y });
        if (d < gap) {
          gap = d;
          best = { x: n.x - q.x, y: n.y - q.y };
        }
      }
    }
    if (best) return { p: best, turn, ok: true };
    const node = this.map.nodes.find((n) => dist(n, p) < reach);
    if (node) return { p: { x: node.x, y: node.y }, turn, ok: true };
    return near ? { p: { x: near.x, y: near.y }, turn: turn + near.h, ok: true } : { p, turn, ok: true };
  }

  get ghost(): Ghost | null {
    const at = this.landing();
    if (!at) return null;
    if (this.stamp === CROSSING) {
      const a = { x: at.p.x - Math.cos(at.turn) * 2, y: at.p.y - Math.sin(at.turn) * 2 };
      const b = { x: at.p.x + Math.cos(at.turn) * 2, y: at.p.y + Math.sin(at.turn) * 2 };
      return { ok: at.ok, lines: [{ type: "avenue", bridge: false, pts: [a, b] }] };
    }
    return { ok: at.ok, lines: stampLines(STAMPS.find((o) => o.id === this.stamp)!, at.p, at.turn) };
  }

  turnStamp(by = Math.PI / 12): void {
    this.stampTurn = wrap(this.stampTurn + by);
    this.changed();
  }

  stampAt(p: Pt): void {
    this.pointer = p;
    const at = this.landing();
    if (!at) return;
    if (!at.ok) {
      this.sound.wrong();
      return this.say("Put it on a street or an avenue, away from junctions.");
    }
    if (this.stamp === CROSSING) this.addCrossing(at.p);
    else this.edit((m) => placeStamp(m, STAMPS.find((o) => o.id === this.stamp)!, at.p, at.turn));
    this.sound.place();
  }

  /** Splits the road here and lets people cross. */
  addCrossing(p: Pt): void {
    this.edit((m) => {
      let hit: { r: RoadDoc; s: number; d: number } | null = null;
      for (const r of m.roads) {
        if (r.type === "rail" || r.bridge) continue;
        const q = roadPath(m, r).nearest(p);
        if (!hit || q.d < hit.d) hit = { r, s: q.s, d: q.d };
      }
      if (hit) splitRoad(m, hit.r, hit.s).crossing = true;
    });
  }

  rename(name: string): void {
    this.edit((m) => (m.name = name.slice(0, 60)), "name", false);
  }

  setNode(id: number, change: Partial<NodeDoc>, key: string, roads = true): void {
    this.edit((m) => Object.assign(nodeOf(m, id), change), `${key}${id}`, roads);
  }
  setRoad(id: number, change: Partial<RoadDoc>): void {
    this.edit((m) => {
      Object.assign(roadOf(m, id)!, change);
      if ("c" in change || "bridge" in change) resettle(m, id);
    });
  }
  flip(id: number): void {
    this.edit((m) => flipRoad(roadOf(m, id)!));
  }
  remove(p: Pick): void {
    if (!p || p.kind === "car") return;
    this.sound.remove();
    this.edit((m) => (p.kind === "road" ? removeRoad(m, p.id) : removeNode(m, p.id)));
  }
  clearCars(): void {
    this.sim.reset();
    this.changed();
  }

  // --- What is chosen -----------------------------------------------------

  get car(): Vehicle | null {
    return this.chosen?.kind === "car" ? (this.sim.cars.find((c) => c.id === this.chosen!.id) ?? null) : null;
  }

  choose(p: Pick): void {
    if (this.ride) return;
    this.chosen = p;
    this.arm = null;
    this.follow = false;
    this.clearOfPanel(p);
    this.changed();
  }

  /** On a phone the panel covers the bottom half, so slide what was chosen up into view. */
  private clearOfPanel(p: Pick): void {
    const r = this.renderer;
    if (!r || r.width >= 760 || p?.kind !== "node") return;
    const y = (nodeOf(this.map, p.id).y - this.cam.y) * this.cam.zoom + r.height / 2;
    if (y > r.height * 0.42) this.cam.y += (y - r.height * 0.3) / this.cam.zoom;
  }

  /** The dot that bends the chosen road. */
  get handle(): Pt | null {
    if (this.tool !== "select" || this.chosen?.kind !== "road") return null;
    const r = roadOf(this.map, this.chosen.id);
    if (!r) return null;
    const path = roadPath(this.map, r);
    const p = path.at(path.length / 2);
    return { x: p.x, y: p.y };
  }

  pickAt(p: Pt, touch = false): Pick {
    const slack = (touch ? 16 : 7) / this.cam.zoom;
    const { net } = this.sim;
    if (this.tool === "select") {
      let best: Vehicle | null = null;
      let near = Math.max(2.4, slack * 0.8);
      for (const c of this.sim.cars) {
        const q = carPose(this.sim, c, 0);
        const d = dist(q, p);
        if (d < near) {
          near = d;
          best = c;
        }
      }
      if (best) return { kind: "car", id: best.id };
    }
    let node: NodeDoc | null = null;
    let gap = Infinity;
    for (const n of this.map.nodes) {
      const d = dist(n, p);
      if (d < reachOf(net, n.id) + slack * 0.5 && d < gap) {
        gap = d;
        node = n;
      }
    }
    if (node) return { kind: "node", id: node.id };
    let road: Pick = null;
    let least = Infinity;
    for (const r of [...net.roads, ...net.rails]) {
      const d = r.full.nearest(p).d - r.half;
      // A bridge is on top, so it wins.
      const score = d - (r.road.bridge ? 5 : 0);
      if (d < slack * 0.6 && score < least) {
        least = score;
        road = { kind: "road", id: r.road.id };
      }
    }
    return road;
  }

  // --- Drawing roads ------------------------------------------------------

  /** Snaps to junctions, then roads, then neat angles. */
  snapTo(p: Pt, touch = false): { p: Pt; on: "node" | "road" | "angle" | null } {
    const reach = Math.max(JOIN + 1, (touch ? 24 : 14) / this.cam.zoom);
    let best: Pt | null = null;
    let d = reach + 3;
    for (const n of this.map.nodes) {
      if (dist(n, p) < d) {
        d = dist(n, p);
        best = n;
      }
    }
    if (best) return { p: { x: best.x, y: best.y }, on: "node" };
    d = reach;
    for (const r of this.map.roads) {
      const near = roadPath(this.map, r).nearest(p);
      if (near.d < d) {
        d = near.d;
        best = { x: near.x, y: near.y };
      }
    }
    if (best) return { p: { x: best.x, y: best.y }, on: "road" };
    const from = this.bend ?? this.start;
    if (from) {
      const len = dist(from, p);
      const angle = Math.atan2(p.y - from.y, p.x - from.x);
      // Line up with the roads already here, then with every 15 degrees.
      const wanted: number[] = [];
      const at = this.map.nodes.find((n) => dist(n, from) < 1);
      if (at && !this.bend) {
        for (const r of roadsAt(this.map, at.id)) {
          const path = roadPath(this.map, r);
          const h = r.a === at.id ? path.at(1).h : path.at(path.length - 1).h;
          for (let k = 0; k < 4; k++) wanted.push(h + (k * Math.PI) / 2);
        }
      }
      for (let k = 0; k < 24; k++) wanted.push((k * Math.PI) / 12);
      for (const w of wanted) {
        if (Math.abs(wrap(angle - w)) < 0.055) return { p: { x: from.x + Math.cos(w) * len, y: from.y + Math.sin(w) * len }, on: "angle" };
      }
    }
    return { p: { x: p.x, y: p.y }, on: null };
  }

  hoverAt(p: Pt | null, touch = false): void {
    this.pointer = p;
    if (!p) {
      this.hover = null;
      this.snap = null;
      return;
    }
    if (this.ride || this.trial || this.tool === "stamp") {
      this.hover = null;
      this.snap = null;
      return;
    }
    if (this.tool === "road") {
      const s = this.snapTo(p, touch);
      this.snap = s.on === "node" || s.on === "road" ? s.p : null;
      this.draftTo = s.p;
      this.hover = null;
    } else this.hover = this.pickAt(p, touch);
  }

  get draft(): Draft | null {
    if (this.tool !== "road" || !this.start || !this.draftTo) return null;
    const to = this.draftTo;
    const c = this.curved ? this.bend : null;
    const len = Math.round(dist(this.start, to));
    const ok = dist(this.start, to) >= MIN_ROAD;
    const from = this.bend ?? this.start;
    const angle = Math.round((Math.atan2(from.y - to.y, to.x - from.x) * 180) / Math.PI + 360) % 360;
    let price = "";
    if (ok && this.rules) {
      const path = new Path(curvePts(this.start, to, c));
      price = ` · ${pounds(Math.round(path.length * ROAD_TYPES[this.roadType].cost * (this.bridge || inWater(this.map, path) ? BRIDGE : 1)))}`;
    }
    return { type: this.roadType, from: this.start, to, c, bridge: this.bridge, ok, note: ok ? `${len} m · ${angle}°${price}` : "Too short" };
  }

  /** A click with the road tool. */
  placeAt(p: Pt, touch = false): void {
    const at = this.snapTo(p, touch).p;
    if (!this.start) {
      this.start = at;
      this.draftTo = at;
      return this.changed();
    }
    if (this.curved && !this.bend) {
      if (dist(this.start, at) < MIN_ROAD / 2) return;
      this.bend = at;
      return this.changed();
    }
    if (dist(this.start, at) < MIN_ROAD) return;
    const from = this.start;
    const c = this.curved ? this.bend : null;
    let end: NodeDoc | null = null;
    const joined = this.map.nodes.some((n) => dist(n, at) < JOIN) || this.map.roads.some((r) => roadPath(this.map, r).nearest(at).d < JOIN);
    this.edit((m) => {
      end = addRoad(m, { from, to: at, c, type: this.roadType, bridge: this.bridge });
    });
    this.sound.place();
    // Carry on from the end, unless it has just joined something.
    const next = end as NodeDoc | null;
    this.start = next && !joined ? { x: next.x, y: next.y } : null;
    this.bend = null;
    this.changed();
  }

  cancelDraft(): void {
    this.start = null;
    this.bend = null;
    this.changed();
  }

  setTool(tool: Tool): void {
    if (tool !== "select") this.stopRide();
    this.cancelDraft();
    this.tool = tool;
    this.hover = null;
    this.snap = null;
    if (tool !== "select") {
      this.chosen = null;
      this.follow = false;
    }
    if (this.pointer) this.hoverAt(this.pointer);
    this.changed();
  }

  // --- Dragging -----------------------------------------------------------

  /** Starts moving a junction, or bending the chosen road. Returns false if there is nothing there to drag. */
  grab(p: Pt, touch = false): { move: (q: Pt) => void; drop: () => void } | null {
    if (this.tool !== "select" || this.ride || this.trial) return null;
    const h = this.handle;
    const slack = (touch ? 22 : 12) / this.cam.zoom;
    const road = this.chosen?.kind === "road" ? roadOf(this.map, this.chosen.id) : undefined;
    if (h && road && dist(h, p) < slack) {
      this.remember("");
      return {
        move: (q) => {
          const a = nodeOf(this.map, road.a);
          const b = nodeOf(this.map, road.b);
          const mid = { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
          // The curve passes half way to its control point.
          const c = { x: mid.x + (q.x - mid.x) * 2, y: mid.y + (q.y - mid.y) * 2 };
          const live = roadOf(this.map, road.id);
          if (live) live.c = dist(q, mid) < 5 / Math.min(1, this.cam.zoom) ? null : c;
          this.rebuildDue = true;
        },
        drop: () => {
          resettle(this.map, road.id);
          this.finishDrag();
        },
      };
    }
    const node = this.pickAt(p, touch);
    if (node?.kind !== "node") return null;
    const id = node.id;
    // Only the middle of a big junction drags, and only once it has been chosen.
    if (this.chosen?.kind !== "node" || this.chosen.id !== id) return null;
    const from = nodeOf(this.map, id);
    const off = { x: from.x - p.x, y: from.y - p.y };
    this.remember("");
    return {
      move: (q) => {
        const to = { x: q.x + off.x, y: q.y + off.y };
        moveNode(this.map, id, to);
        this.rebuildDue = true;
      },
      drop: () => {
        settle(this.map, id);
        this.finishDrag();
      },
    };
  }

  private finishDrag(): void {
    if (this.refused()) return;
    this.edited = true;
    this.rebuild();
    this.store();
    this.checkChosen();
    this.changed();
  }

  // --- Camera -------------------------------------------------------------

  toWorld(x: number, y: number): Pt {
    const r = this.renderer!;
    return { x: this.cam.x + (x - r.width / 2) / this.cam.zoom, y: this.cam.y + (y - r.height / 2) / this.cam.zoom };
  }

  pan(dx: number, dy: number): void {
    if (this.ride) return;
    this.follow = false;
    this.cam.x -= dx / this.cam.zoom;
    this.cam.y -= dy / this.cam.zoom;
  }

  zoomAt(x: number, y: number, by: number): void {
    const before = this.toWorld(x, y);
    this.cam.zoom = clamp(this.cam.zoom * by, 0.18, 14);
    const after = this.toWorld(x, y);
    if (this.follow || this.ride) return;
    this.cam.x += before.x - after.x;
    this.cam.y += before.y - after.y;
  }

  zoomBy(by: number): void {
    if (this.renderer) this.zoomAt(this.renderer.width / 2, this.renderer.height / 2, by);
  }

  /** Shows the whole map, leaving room for the toolbars. */
  fit(): void {
    const r = this.renderer;
    if (!r) return;
    this.follow = false;
    const { nodes } = this.map;
    if (!nodes.length) {
      this.cam = { x: 0, y: 0, zoom: 1.8 };
      return;
    }
    const xs = nodes.map((n) => n.x);
    const ys = nodes.map((n) => n.y);
    const [x0, x1, y0, y1] = [Math.min(...xs), Math.max(...xs), Math.min(...ys), Math.max(...ys)];
    const small = r.width < 700;
    const [top, foot, side] = small ? [130, 160, 58] : [84, 110, 60];
    const zoom = clamp(Math.min((r.width - side * 2) / Math.max(120, x1 - x0), (r.height - top - foot) / Math.max(120, y1 - y0)), 0.3, 4);
    this.cam = { x: (x0 + x1) / 2, y: (y0 + y1) / 2 + (foot - top) / 2 / zoom, zoom };
  }

  // --- Rush hour test -----------------------------------------------------

  /** Turns the traffic up bit by bit until the roads cannot cope. */
  startTest(): void {
    this.stopRide();
    if (this.test?.running) return this.stopTest(false);
    this.result = null;
    this.test = { running: true, level: 0.6, best: 0, bad: 0, since: 0, before: this.sim.demand };
    this.sim.reset();
    this.sim.demand = 0.6;
    this.paused = false;
    this.speed = Math.max(this.speed, 4);
    this.changed();
  }

  private runTest(dt: number): void {
    const t = this.test;
    if (!t?.running) return;
    const s = this.sim.stats();
    t.since += dt;
    if (this.sim.time > 60) t.best = Math.max(t.best, s.perMinute);
    // Give each level half a minute, so queues have time to show.
    if (t.since > 30) {
      t.since = 0;
      t.level = Math.round((t.level + 0.1) * 10) / 10;
      this.sim.demand = t.level;
    }
    t.bad = this.sim.time > 60 && (s.flow < 30 || s.waiting > 40) ? t.bad + dt : Math.max(0, t.bad - dt * 2);
    if (t.bad > 12 || t.level > 8) this.stopTest(true);
  }

  stopTest(finished: boolean): void {
    const t = this.test;
    if (!t) return;
    this.test = null;
    this.sim.demand = t.before;
    this.speed = 1;
    if (finished) {
      const record = t.best > bestScore(this.map.name);
      if (record) setBestScore(this.map.name, t.best);
      this.result = { level: t.level, perMinute: t.best, record };
    }
    this.changed();
  }

  get net(): Network {
    return this.sim.net;
  }

  /** A name for a road end. */
  gateName(id: number): string {
    const n = this.map.nodes.find((o) => o.id === id);
    return n?.name || (n ? `Road end ${this.net.gates.findIndex((g) => g.node.id === id) + 1}` : "somewhere");
  }
}

/** What the interface may set directly. */
type Settings = globalThis.Pick<Game, "tool" | "roadType" | "curved" | "bridge" | "speed" | "paused" | "heat" | "night" | "chosen" | "follow" | "message" | "result" | "unsaved" | "stamp" | "verdict" | "rideOver" | "arm">;
