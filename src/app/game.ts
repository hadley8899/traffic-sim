/** Holds everything together: the map, the traffic, the tools and the camera. No React in here. */
import { BADGES } from "../model/badges";
import { CHALLENGES, TRIAL, type Challenge } from "../model/challenges";
import { BRIDGE, lineCost, pounds } from "../model/cost";
import { addRoad, flipRoad, inWater, moveNode, nodeOf, removeNode, removeRoad, resettle, roadOf, roadPath, roadsAt, settle, splitRoad, JOIN, MIN_ROAD } from "../model/edit";
import { clamp, curvePts, dist, Path, wrap, type Pt } from "../model/geometry";
import { PRESETS } from "../model/presets";
import { looseEnds, placeStamp, spin, stampLines, STAMPS } from "../model/stamps";
import { GOALS, has, opened, STARTS, TOWNS, type HeadStart, type TownKind } from "../model/town";
import { addPoints, badgesWon, bestScore, endRun, keepBeside, loadCurrent, loadRun, loadWork, readMap, record, saveCurrent, saveRun, saveWork, setBestScore, setRecord, setTouched, touched, townPoints, winBadge, winStars } from "../model/storage";
import { MOST_LINES, MOST_STOPS, ROAD_TYPES, type LineDoc, type LineKind, type MapDoc, type NodeDoc, type StopDoc, type RoadDoc, type RoadTypeId } from "../model/types";
import { buildNetwork, type Network } from "../net/network";
import { reachOf, Renderer, type Beacon, type Camera, type Draft, type Ghost, type Pick, type Popup } from "../render/renderer";
import { carPose } from "../render/cars";
import { Boom, DAYS, seedOf, today, WEEK } from "../sim/boom";
import { darkness } from "../sim/clock";
import { nearestRoad, type Trouble } from "../sim/mischief";
import { DT, Simulation, type Weather, type Wheel } from "../sim/simulation";
import { Taxi, type Way } from "../sim/taxi";
import { checkLine, type Line } from "../sim/transit";
import type { Vehicle } from "../sim/vehicle";
import { advice, jams, SLOW, why, type Culprit } from "../sim/why";
import { Rules, type Trial } from "./play";
import { Sound } from "./sound";

export type Tool = "select" | "road" | "bulldoze" | "stamp" | "chaos" | "line";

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
/** Taxi drivers get off lightly, or no shift would last. */
const TAXI = { red: 1, crash: 3 };
const rate = (w: Wheel) => (w.again ? TAXI : POINTS);
export const LIMIT = 12;
export const pointsOf = (w: Wheel): number => w.reds * rate(w).red + w.crashes * rate(w).crash;

export interface Test {
  running: boolean;
  /** Traffic multiplier it has reached. */
  level: number;
  best: number;
  bad: number;
  since: number;
  before: number;
}

export interface Blame {
  culprit: Culprit;
  what: string;
  tip: string;
  /** Cars it is holding up. */
  cars: number;
  /** From the car that was asked about, along the queue. Empty when looking at the whole map. */
  way: Pt[];
  /** The car that was asked about, or -1 for the worst jam on the map. */
  car: number;
}

const FULL = "There is no room to keep your own map. Delete one under Maps, then open the link again.";
/** How to put things back if a change is refused. */
interface Undo {
  map: string;
  /** A step was added to the undo list for it. */
  added: boolean;
  future: string[];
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

  // Boom Town
  boom: Boom | null = null;
  boomOver: { place: string; week: number; trips: number; best: number; record: boolean; daily: string; moods: number[]; goals: { text: string; done: boolean }[] } | null = null;
  private nextSave = 0;
  private dragging = false;
  /** Where the camera is heading by itself. */
  private glide: Camera | null = null;

  // Taxi
  taxi: Taxi | null = null;
  taxiOver: { money: number; fares: number; best: number; record: boolean; banned: boolean } | null = null;
  private route: Way | null = null;
  private nextRoute = 0;

  // Chaos
  trouble: Trouble = "cows";
  private unleashed = new Set<Trouble>();

  // Prizes
  badges = badgesWon();
  popups: Popup[] = [];
  /** When the confetti went up. */
  private party = -1e9;

  /** What is holding things up, while the player is looking at it. It is looked up again as the traffic changes. */
  blame: Blame | null = null;
  private nextBlame = 0;

  // Buses and trams
  lineKind: LineKind = "bus";
  /** Stops of the line being drawn. */
  stops: StopDoc[] = [];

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
    const mine = loadCurrent();
    const kept = shared && mine ? this.putAside(mine) : "";
    // With nowhere to put the player's own map, it stays where it is.
    this.map = (shared && kept !== null ? shared : mine) ?? PRESETS[0].make();
    if (shared && kept !== null) setTouched(false);
    this.sim = this.warm(this.map);
    if (kept) this.say(`Your own map is safe. Find “${kept}” under Maps.`);
    else if (kept === null) this.say(FULL);
  }

  /** Keeps the player's map under Maps if they have worked on it. Returns its name, "" if there was no need, or null if there is no room. */
  private putAside(m: MapDoc): string | null {
    const plain = (o: MapDoc) => JSON.stringify(readMap(o));
    if (!m.roads.length || !(touched() ?? !PRESETS.some((p) => plain(p.make()) === plain(m)))) return "";
    return keepBeside(m) || null;
  }

  /** Opens somebody else's map, or another of the player's own, without losing the one they have. */
  swapFor(map: MapDoc, must = false): void {
    this.flush();
    const mine = loadCurrent();
    const kept = mine ? this.putAside(mine) : "";
    if (kept === null && must) return this.say(FULL);
    this.open(map);
    setTouched(false);
    if (kept) this.say(`Your last map is safe. Find “${kept}” under Maps.`);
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
    // Drawing stops while the page is hidden, so save and go quiet first.
    const hide = () => {
      if (document.hidden) this.flush();
      this.sound.sleep(document.hidden);
    };
    const go = () => this.flush();
    document.addEventListener("visibilitychange", hide);
    window.addEventListener("pagehide", go);
    const loop = (now: number) => {
      this.frame = requestAnimationFrame(loop);
      this.tick(now);
    };
    this.frame = requestAnimationFrame(loop);
    return () => {
      cancelAnimationFrame(this.frame);
      watch.disconnect();
      document.removeEventListener("visibilitychange", hide);
      window.removeEventListener("pagehide", go);
      this.renderer = null;
    };
  }

  private tick(now: number): void {
    const passed = Math.min(0.1, (now - this.last) / 1000);
    this.last = now;
    if (this.rebuildDue) this.rebuild();
    if (this.trial) this.runTrial();
    else if (!this.paused) {
      this.owed += this.waiting ? 0 : passed * (this.ride ? 1 : this.speed);
      const began = performance.now();
      const from = this.sim.time;
      while (this.owed >= DT) {
        this.sim.step();
        this.owed -= DT;
        if (this.boom && this.runBoom(this.boom)) break;
        if (this.taxi) this.runTaxi(this.taxi);
        // On a slow machine, run slower instead of freezing.
        if (performance.now() - began > 24) this.owed = 0;
      }
      this.runTest(this.sim.time - from);
    }
    this.listen(now);
    this.noteFlow();
    this.runRide();
    this.cheer();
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
    if (this.glide && !watched) {
      const { glide, cam } = this;
      const ease = Math.min(1, passed * 4);
      cam.x += (glide.x - cam.x) * ease;
      cam.y += (glide.y - cam.y) * ease;
      cam.zoom *= (glide.zoom / cam.zoom) ** ease;
      if (Math.abs(glide.zoom / cam.zoom - 1) < 0.003 && dist(glide, cam) * cam.zoom < 1) {
        cam.zoom = glide.zoom;
        this.glide = null;
      }
    }
    if (this.blame && now > this.nextBlame) {
      this.nextBlame = now + 1000;
      this.findBlame(this.blame.car, true);
    }
    if (this.taxi && now > this.nextRoute) {
      this.nextRoute = now + 200;
      this.route = this.taxi.way();
    }
    this.popups = this.popups.filter((p) => now - p.since < 1600);
    this.renderer?.draw(this.sim, this.cam, {
      popups: this.popups, beacons: this.beacons, party: now - this.party, fare: this.taxi?.fare ?? null, way: this.taxi ? (this.route?.links ?? []) : null,
      low: this.tool !== "select" && this.tool !== "chaos", newLine: this.newLine, lines: this.tool === "line", aim: this.aim,
      chosen: this.chosen, hover: this.hover, removing: this.tool === "bulldoze", drawing: this.tool === "road",
      draft: this.draft, snap: this.tool === "road" ? this.snap : null, handle: this.handle,
      heat: this.heat, dark: this.dark, since: this.since, labels: !this.ride, ghost: this.ghost, arm: this.arm, blame: this.blameMark, driving: this.ride?.wheel.car.id ?? -1,
    }, now);
  }

  get dark(): number {
    return this.night ? 1 : this.days ? darkness(this.sim.clock) : 0;
  }

  /** Puts the player's weather and so on into a new simulation. */
  private dress(sim: Simulation): Simulation {
    if (this.boom) {
      this.boom.dress(sim);
      return sim;
    }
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
    const { daily = "" } = this.boom ?? {};
    const sim = this.dress(new Simulation(buildNetwork(map), daily ? seedOf(daily) : (Math.random() * 1e9) | 0, !!daily));
    const until = performance.now() + (this.boom && this.boom.time < 1 ? 0 : 700);
    for (let i = 0; i < WARM_UP / DT && performance.now() < until; i++) sim.step();
    sim.happened.length = 0;
    sim.reached.length = 0;
    if (this.boom) this.boom.dress(sim);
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
    const undo = this.remember(key);
    fn(this.map);
    if (this.refused(undo)) return;
    if (roads) {
      this.rebuild();
      this.edited = true;
    }
    this.store();
    this.checkChosen();
    this.changed();
  }

  /** Puts back a change that the challenge does not allow. */
  private refused(undo: Undo): boolean {
    const { boom } = this;
    const before = JSON.parse(undo.map) as MapDoc;
    const why = boom ? boom.broken(this.map, before.nodes) : this.rules?.broken(this.map);
    if (!why) {
      this.rules?.tidy(this.map);
      boom?.tidy(this.map);
      boom?.settleUp(this.map);
      return false;
    }
    this.map = before;
    if (undo.added) this.past.pop();
    this.future = undo.future;
    boom?.settleUp(this.map);
    this.lastEdit.key = "";
    this.rebuild();
    this.checkChosen();
    this.sound.wrong();
    this.say(why);
    return true;
  }

  private remember(key: string): Undo {
    const now = performance.now();
    const again = key !== "" && key === this.lastEdit.key && now - this.lastEdit.at < 1200;
    this.lastEdit = { key, at: now };
    const undo: Undo = { map: JSON.stringify(this.map), added: !again, future: this.future };
    if (again) return undo;
    this.past.push(undo.map);
    if (this.past.length > HISTORY) this.past.shift();
    this.future = [];
    return undo;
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
    const next = JSON.parse(doc) as MapDoc;
    const why = this.boom?.broken(next, this.map.nodes);
    if (why) {
      from.push(doc);
      this.sound.wrong();
      return this.say(why);
    }
    this.boom?.settleUp(next);
    this.edited = true;
    to.push(JSON.stringify(this.map));
    this.map = next;
    this.lastEdit.key = "";
    this.cancelDraft();
    this.rebuild();
    this.store();
    this.checkChosen();
    this.changed();
  }

  private store(): void {
    if (this.edited && !this.boom && !this.rules) setTouched(true);
    clearTimeout(this.saveTimer);
    this.saveTimer = window.setTimeout(() => {
      const failed = !this.save();
      if (failed !== this.unsaved) this.set({ unsaved: failed });
    }, 300);
  }

  /** Each kind of game keeps its map in its own place. */
  private save(): boolean {
    if (this.boom) return this.boom.over ? true : saveRun(this.boom.save(), this.map);
    return this.rules ? saveWork(this.rules.challenge.id, this.map) : saveCurrent(this.map);
  }

  private checkChosen(): void {
    const has = (p: Pick) => !p || p.kind === "car" || (p.kind === "road" ? this.map.roads : p.kind === "line" ? (this.map.lines ?? []) : this.map.nodes).some((o) => o.id === p.id);
    if (!has(this.chosen)) this.chosen = null;
    this.hover = null;
  }

  /** Opens a map to play with freely, as a challenge, or in Boom Town. */
  open(map: MapDoc, challenge: Challenge | null = null, boom: Boom | null = null): void {
    this.flush();
    this.stopTest(false);
    this.trial = null;
    this.verdict = null;
    this.ride = null;
    this.rideOver = null;
    this.taxi = null;
    this.taxiOver = null;
    this.boom = boom;
    this.boomOver = null;
    this.popups = [];
    this.blame = null;
    this.arm = null;
    if (this.tool === "chaos") this.tool = "select";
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
    if (boom && this.roadType === "rail") this.roadType = "street";
    this.stops = [];
    this.tool = map.roads.length ? "select" : "road";
    this.fit();
    this.store();
    this.changed();
  }

  /** Saves now rather than in a moment, before moving to another map. */
  private flush(): void {
    clearTimeout(this.saveTimer);
    this.save();
  }

  // --- Challenges ---------------------------------------------------------

  startChallenge(c: Challenge, afresh = false): void {
    const work = afresh ? null : loadWork(c.id);
    this.open(work && !new Rules(c).broken(work) ? work : c.make(), c);
  }

  /** Back to the player's own map. It is still in storage: the games are kept apart from it. */
  goHome(): void {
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
    if (stars === 3) {
      this.celebrate();
      this.award("star");
    }
    if (!stars) this.sound.wrong();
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
    this.taxi = null;
    this.sim.drive(c);
    this.ride = { wheel: this.sim.wheel!, began: this.sim.time, link: c.link.idx };
    this.rideOver = null;
    this.chosen = null;
    this.hover = null;
    this.paused = false;
    const at = this.sim.poseOf(c, 0);
    this.glide = null;
    this.cam = { x: at.x, y: at.y, zoom: Math.max(5, this.cam.zoom) };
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
    const points = pointsOf(wheel);
    if (points >= LIMIT) this.award("banned");
    if (this.taxi) {
      const { money, fares } = this.taxi;
      const beat = setRecord("taxi", money);
      this.taxiOver = { money, fares, best: record("taxi"), record: beat, banned: points >= LIMIT };
      if (beat) this.celebrate();
      this.taxi = null;
      this.route = null;
      this.ride = null;
      return this.changed();
    }
    this.rideOver = { metres: Math.round(wheel.metres), seconds: Math.round(this.sim.time - began), points, arrived };
    this.ride = null;
    this.changed();
  }

  private runRide(): void {
    const r = this.ride;
    if (!r) return;
    if (this.sim.wheel !== r.wheel) return this.finishRide(!this.sim.cars.includes(r.wheel.car));
    if (r.wheel.metres > 1000 && !pointsOf(r.wheel)) this.award("clean");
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
        if (this.ride) this.say(`Crash! ${rate(this.ride.wheel).crash} points on your licence.`);
      } else if (h === "red") {
        sound.wrong();
        const cost = this.ride ? rate(this.ride.wheel).red : POINTS.red;
        this.say(`That was red. ${cost} ${cost === 1 ? "point" : "points"} on your licence.`);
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
    if (s.perMinute >= 100 && !this.trial) this.award("busy");
  }

  // --- Boom Town ----------------------------------------------------------

  /** Starts a new town, or today's, which is the same for everybody. */
  startBoom(daily = false, kind: TownKind = "market", start: HeadStart = ""): void {
    const day = daily ? today() : "";
    const points = townPoints();
    const boom = new Boom(daily ? seedOf(day) : (Math.random() * 1e9) | 0, day, has(TOWNS, kind, points) ? kind : "market", has(STARTS, start, points) ? start : "");
    this.open(boom.begin(), null, boom);
    this.setTool("road");
    this.roadType = "street";
    this.bridge = false;
    this.fit();
    if (daily) this.award("daily");
    this.say(boom.news[0]);
  }

  /** The town that was left half way through, if there is one. */
  savedBoom(): { boom: Boom; map: MapDoc } | null {
    const run = loadRun();
    const boom = run && Boom.load(run.state, run.map);
    return run && boom ? { boom, map: run.map } : null;
  }

  resumeBoom(): void {
    const run = this.savedBoom();
    if (!run) return this.startBoom();
    this.open(run.map, null, run.boom);
    this.paused = !run.boom.offer.length;
    if (this.paused) this.say("Paused. Press Play when you are ready.");
  }

  /** Nothing moves while there is a choice to make. */
  get waiting(): boolean {
    return !!this.boom && (this.boom.offer.length > 0 || !!this.boom.over || this.dragging);
  }

  /** Returns true if time should stop for now. */
  private runBoom(boom: Boom): boolean {
    const grown = boom.step(this.sim, this.map);
    if (boom.met.length) this.goalsMet(boom);
    if (boom.over) {
      this.stopRide();
      this.rideOver = null;
      endRun();
      const beat = setRecord(boom.daily ? `boom ${boom.daily}` : "boom", boom.trips);
      this.boomOver = { place: boom.over, week: boom.week, trips: boom.trips, best: record(boom.daily ? `boom ${boom.daily}` : "boom"), record: beat, daily: boom.daily, moods: boom.diary, goals: this.goals(boom) };
      if (beat) this.celebrate();
      this.sound.wrong();
      this.chosen = null;
      this.cancelDraft();
      return true;
    }
    if (!grown) return false;
    // The town has changed, so there is no going back to how it was.
    this.past = [];
    this.future = [];
    this.rebuild();
    this.cancelDraft();
    this.store();
    this.sound.week();
    for (const n of [5, 10, 15]) if (boom.week >= n) this.award(`boom${n}`);
    this.changed();
    return true;
  }

  goals(boom: Boom): { text: string; done: boolean }[] {
    return boom.goals.map((id) => ({ text: GOALS.find((g) => g.id === id)!.text, done: boom.done.includes(id) }));
  }

  private goalsMet(boom: Boom): void {
    const before = townPoints();
    const more = boom.met.reduce((n, g) => n + g.worth, 0);
    addPoints(more);
    const open = opened(before, before + more);
    const [first] = boom.met;
    boom.met = [];
    // Kept at once, so that closing the page now cannot earn it twice.
    this.flush();
    this.celebrate();
    this.sound.star(2);
    if (boom.done.length === 3) this.award("goals");
    this.say(`Goal met: ${first.text}. ${open.length ? `You have unlocked ${open.join(" and ")}.` : `${more} ${more === 1 ? "point" : "points"} for your next town.`}`);
  }

  /** Takes a perk, and shows what is new. */
  takePerk(id: string): void {
    const { boom } = this;
    if (!boom) return;
    boom.take(id, this.sim, this.map);
    this.past = [];
    this.future = [];
    this.sound.star(1);
    const n = this.map.nodes.find((o) => o.id === boom.arrival);
    if (n && !this.ride) {
      const all = this.whole();
      if (all && !this.onScreen(n, 110)) this.glide = { ...all, zoom: Math.min(all.zoom, this.cam.zoom) };
    }
    boom.arrival = null;
    this.store();
    if (boom.news.length) this.say(boom.news.join(" "));
    this.changed();
  }

  get weekday(): string {
    return this.boom ? DAYS[Math.min(6, Math.floor((this.boom.clock / WEEK) * 7))] : "";
  }

  /** Is this point on the screen, at least this many pixels from the edge? */
  private onScreen(p: Pt, inset: number): boolean {
    const r = this.renderer!;
    return Math.abs(p.x - this.cam.x) * this.cam.zoom < r.width / 2 - inset && Math.abs(p.y - this.cam.y) * this.cam.zoom < r.height / 2 - inset;
  }

  /** Places that want something. */
  private get beacons(): Beacon[] {
    if (!this.boom) return [];
    const at = new Map(this.map.nodes.map((n) => [n.id, n]));
    return this.boom.places.flatMap((p) => {
      const n = at.get(p.id);
      return n ? [{ id: p.id, x: n.x, y: n.y, anger: p.anger, cut: !!p.cut, crowd: p.surge > this.boom!.time }] : [];
    });
  }

  /** Slides the view over to a place. */
  lookAt(id: number): void {
    const n = this.map.nodes.find((o) => o.id === id);
    if (n) this.glide = { x: n.x, y: n.y, zoom: Math.max(this.cam.zoom, 1.4) };
  }

  // --- Taxi ---------------------------------------------------------------

  startTaxi(): void {
    if (this.rules || this.boom) this.goHome();
    this.paused = false;
    const car = Taxi.pick(this.sim);
    if (!car) return this.say("There is no car to use as a taxi. Add some roads and traffic first.");
    this.drive(car);
    this.sim.wheel!.again = true;
    this.taxi = new Taxi(this.sim, car);
    this.route = this.taxi.way();
    this.taxiOver = null;
    if (!this.taxi.fare) {
      this.taxi = null;
      this.stopRide();
      this.rideOver = null;
      return this.say("Taxis need two-way roads and a bit more of a town. Try another map.");
    }
    this.say(`${this.taxi.fare.name} needs a taxi. Follow the yellow line and stop beside them.`);
  }

  get way(): Way | null {
    return this.route;
  }

  private runTaxi(taxi: Taxi): void {
    const what = taxi.step();
    if (!what) return;
    this.nextRoute = 0;
    if (what === "over") return this.stopRide();
    if (what === "aboard") this.sound.place();
    else {
      this.sound.cash();
      this.award("fare");
      if (taxi.money >= 100) this.award("cabbie");
      const p = carPose(this.sim, taxi.car, 0);
      this.pop(p, taxi.news.split(" ")[0]);
    }
    this.say(taxi.news);
  }

  // --- Chaos and prizes ----------------------------------------------------

  /** Where trouble would strike. */
  private get aim(): Pt | null {
    if (this.tool !== "chaos" || !this.pointer) return null;
    const p = this.pointer;
    if (this.trouble !== "cows") return p;
    const road = nearestRoad(this.net, p);
    return road && road.d < 60 ? road : null;
  }

  unleash(p: Pt): void {
    const road = nearestRoad(this.net, p);
    if (this.trouble === "cows" && (!road || road.d > 60)) return this.say("Cows need a road to cross.");
    if (!this.sim.mischief.add(this.trouble, p, this.sim)) return this.say("That is quite enough for now.");
    this.unleashed.add(this.trouble);
    if (this.trouble === "cows") this.award("cows");
    if (this.unleashed.size === 5) this.award("chaos");
  }

  private award(id: string): void {
    if (this.badges.includes(id)) return;
    this.badges = [...this.badges, id];
    winBadge(id);
    this.celebrate();
    this.sound.star(2);
    this.say(`Badge won: ${BADGES.find((b) => b.id === id)!.name}`);
  }

  private celebrate(): void {
    this.party = performance.now();
  }

  private pop(p: Pt, text: string): void {
    this.popups.push({ x: p.x, y: p.y, text, since: performance.now() });
    if (this.popups.length > 24) this.popups.shift();
  }

  /** Money going up, and strange noises. */
  private cheer(): void {
    const { sim } = this;
    if (this.boom && sim.reached.length) {
      const fare = `+£${Math.round(this.boom.fare)}k`;
      for (const id of sim.reached) {
        const n = this.boom.places.some((p) => p.id === id) && this.map.nodes.find((o) => o.id === id);
        if (n && this.onScreen(n, 0)) this.pop(n, fare);
      }
      this.sound.coin();
      if (sim.time > this.nextSave || sim.time < this.nextSave - 20) {
        this.nextSave = sim.time + 6;
        this.store();
      }
    }
    sim.reached.length = 0;
    for (const h of sim.mischief.heard) this.sound.trouble(h);
    sim.mischief.heard.length = 0;
    for (const a of sim.mischief.acts) {
      if (a.kind === "ufo" && a.t > 9 && a.to && !a.cargo.length) this.award("ufo");
      if (a.cargo.length >= 5) this.award("storm");
    }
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
    if (p.kind === "line") return this.edit((m) => void (m.lines = m.lines?.filter((l) => l.id !== p.id)));
    this.edit((m) => (p.kind === "road" ? removeRoad(m, p.id) : removeNode(m, p.id)));
  }
  clearCars(): void {
    this.sim.reset();
    this.changed();
  }

  // --- Buses and trams -----------------------------------------------------

  /** Where a click with the line tool lands: a road end, or a stop at the side of a road. */
  private stopAt(p: Pt, touch = false): { stop: StopDoc; ok: boolean; note: string } {
    const reach = (touch ? 30 : 20) / this.cam.zoom;
    const end = this.net.gates
      .map((g) => ({ g, d: dist(g.node, p) }))
      .filter((o) => o.d < Math.max(14, 42 / this.cam.zoom))
      .sort((a, b) => a.d - b.d)[0];
    if (end) {
      const { id, x, y } = end.g.node;
      const stop = { x, y, at: id };
      if (!this.stops.length) return { stop, ok: true, note: "Start here" };
      if (this.stops[0].at === id) return { stop, ok: false, note: "Finish at a different road end" };
      return { stop, ok: true, note: `Finish here${this.boom ? ` · ${pounds(this.linePrice([...this.stops, stop]))}` : ""}` };
    }
    if (!this.stops.length) return { stop: { ...p }, ok: false, note: "Start at a road end" };
    let near: { x: number; y: number; d: number } | null = null;
    for (const r of this.net.roads) {
      if (r.road.bridge || r.type.mph >= 50) continue;
      const q = r.full.nearest(p);
      if (q.d < r.half + reach && (!near || q.d < near.d)) near = q;
    }
    if (!near) return { stop: { ...p }, ok: false, note: "Stops go on streets and avenues" };
    if (this.stops.length >= MOST_STOPS - 1) return { stop: { ...near }, ok: false, note: "That is as many stops as it can have" };
    if (this.stops.some((s) => dist(s, near) < 25)) return { stop: { x: near.x, y: near.y }, ok: false, note: "Too close to the last stop" };
    return { stop: { x: near.x, y: near.y }, ok: true, note: "Stop here" };
  }

  private linePrice(stops: StopDoc[]): number {
    return Math.round(lineCost({ id: 0, kind: this.lineKind, every: 60, stops }) * (this.boom?.prices.line ?? 1));
  }

  private get newLine() {
    if (this.tool !== "line" || (this.chosen && !this.stops.length)) return null;
    const at = this.pointer && this.stopAt(this.pointer);
    return { stops: this.stops, to: at ? at.stop : null, ok: !!at?.ok, note: at?.note ?? "", tram: this.lineKind === "tram" };
  }

  /** A click with the line tool. */
  addStop(p: Pt, touch = false): void {
    if ((this.map.lines?.length ?? 0) >= MOST_LINES) return this.say(`${MOST_LINES} lines is the most there can be. Remove one first.`);
    const { stop, ok, note } = this.stopAt(p, touch);
    if (!ok) {
      this.sound.wrong();
      return this.say(`${note}.`);
    }
    this.chosen = null;
    if (!this.stops.length || stop.at === undefined) {
      this.stops = [...this.stops, stop];
      this.sound.place();
      return this.changed();
    }
    const stops = [...this.stops, stop];
    const wrong = checkLine(this.net, stops);
    if (wrong) {
      this.sound.wrong();
      return this.say(wrong);
    }
    const line: LineDoc = { id: this.map.next, kind: this.lineKind, every: 60, stops };
    this.stops = [];
    this.edit((m) => {
      m.next++;
      (m.lines ??= []).push(line);
    });
    if (!this.map.lines?.some((l) => l.id === line.id)) return;
    this.sound.place();
    this.chosen = { kind: "line", id: line.id };
    if (line.kind === "tram") this.award("tram");
    this.changed();
  }

  setLine(id: number, change: Partial<LineDoc>, key: string): void {
    this.edit((m) => Object.assign(m.lines!.find((l) => l.id === id)!, change), `${key}${id}`, key !== "line name");
  }

  /** A line as it is running, with the people waiting for it. */
  lineOf(id: number): Line | null {
    return this.sim.transit.lines.find((l) => l.doc.id === id) ?? null;
  }

  // --- Why is it stuck? -----------------------------------------------------

  /** Points out what holds up this car, or the worst jam on the map. */
  askWhy(car = -1): void {
    this.setTool("select");
    this.chosen = null;
    this.follow = false;
    if (!this.findBlame(car)) return this.say(car < 0 ? "Nothing is badly stuck just now." : "It is only slow going. Nothing is in the way.");
    const { at } = this.blame!.culprit;
    this.glide = { x: at.x, y: at.y + (this.renderer && this.renderer.width < 760 ? 120 / this.cam.zoom : 0), zoom: clamp(this.cam.zoom, 1.6, 3.5) };
    this.changed();
  }

  private findBlame(car: number, again = false): boolean {
    const { sim } = this;
    const all = jams(sim);
    let culprit: Culprit | null = null;
    let way: Pt[] = [];
    if (car >= 0) {
      const c = sim.cars.find((o) => o.id === car);
      if (c && c.v < SLOW + 1.5) {
        const found = why(sim, c);
        if (found.culprit.cause !== "busy") culprit = found.culprit;
        way = found.chain.map((u) => sim.poseOf(u, 0));
      }
    } else if (all.length && all[0].cars.length > 3) culprit = all[0];
    if (!culprit) {
      // It has sorted itself out. Leave the last answer up for a car that got going, and drop it for the whole map.
      if (again && car >= 0 && this.blame) this.blame.way = [];
      else if (again) this.set({ blame: null });
      return false;
    }
    const same = all.find((j) => (culprit.junction ? j.junction === culprit.junction : j.head === culprit.head));
    this.blame = { culprit, ...advice(culprit), cars: same?.cars.length ?? way.length, way, car };
    this.changed();
    return true;
  }

  private get blameMark() {
    const b = this.blame;
    if (!b) return null;
    const { junction } = b.culprit;
    return { way: b.way, at: b.culprit.at, r: junction ? reachOf(this.net, junction.node.id) + 2 : 5, text: b.cars > 1 ? `Holding up ${b.cars} cars` : "Here" };
  }

  // --- What is chosen -----------------------------------------------------

  get car(): Vehicle | null {
    return this.chosen?.kind === "car" ? (this.sim.cars.find((c) => c.id === this.chosen!.id) ?? null) : null;
  }

  choose(p: Pick): void {
    if (this.ride) return;
    this.chosen = p;
    this.blame = null;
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
    if (this.tool === "select" || this.tool === "bulldoze") {
      for (const l of this.map.lines ?? []) if (l.stops.slice(1, -1).some((s) => dist(s, p) < Math.max(3, slack))) return { kind: "line", id: l.id };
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
    if (this.ride || this.trial || this.tool === "stamp" || this.tool === "chaos" || this.tool === "line") {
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
    if (ok && (this.rules || this.boom)) {
      const path = new Path(curvePts(this.start, to, c));
      const each = ROAD_TYPES[this.roadType].cost;
      if (this.boom) {
        // Price it the way it will be built.
        const m = JSON.parse(JSON.stringify(this.map)) as MapDoc;
        addRoad(m, { from: this.start, to, c, type: this.roadType, bridge: this.bridge, banks: true });
        price = ` · ${pounds(Math.max(0, this.boom.money - this.boom.balance(m)))}`;
      } else price = ` · ${pounds(Math.round(path.length * each * (this.bridge || inWater(this.map, path) ? BRIDGE : 1)))}`;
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
      end = addRoad(m, { from, to: at, c, type: this.roadType, bridge: this.bridge, banks: !!this.boom });
    });
    this.sound.place();
    // Carry on from the end, unless it has just joined something.
    const next = end as NodeDoc | null;
    this.start = next && !joined ? { x: next.x, y: next.y } : null;
    this.bend = null;
    this.changed();
  }

  cancelDraft(): void {
    this.stops = [];
    this.start = null;
    this.bend = null;
    this.changed();
  }

  setTool(tool: Tool): void {
    if (tool !== "select") this.stopRide();
    this.cancelDraft();
    this.blame = null;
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
    // Pressing without moving is only a click, so nothing starts until the first move.
    let undo: Undo | null = null;
    const begin = () => {
      undo ??= this.remember("");
      this.dragging = true;
    };
    if (h && road && dist(h, p) < slack) {
      return {
        move: (q) => {
          begin();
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
          if (!undo) return;
          resettle(this.map, road.id);
          this.finishDrag(undo);
        },
      };
    }
    const node = this.pickAt(p, touch);
    if (node?.kind !== "node") return null;
    const id = node.id;
    // Only the middle of a big junction drags, and only once it has been chosen.
    if (this.chosen?.kind !== "node" || this.chosen.id !== id) return null;
    if (this.boom?.places.some((o) => o.id === id)) return null;
    const from = nodeOf(this.map, id);
    const off = { x: from.x - p.x, y: from.y - p.y };
    return {
      move: (q) => {
        begin();
        const to = { x: q.x + off.x, y: q.y + off.y };
        moveNode(this.map, id, to);
        this.rebuildDue = true;
      },
      drop: () => {
        if (!undo) return;
        settle(this.map, id);
        this.finishDrag(undo);
      },
    };
  }

  private finishDrag(undo: Undo): void {
    this.dragging = false;
    if (this.refused(undo)) return;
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
    this.glide = null;
    this.cam.x -= dx / this.cam.zoom;
    this.cam.y -= dy / this.cam.zoom;
  }

  zoomAt(x: number, y: number, by: number): void {
    this.glide = null;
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
    this.follow = false;
    this.glide = null;
    this.cam = this.whole() ?? this.cam;
  }

  private whole(): Camera | null {
    const r = this.renderer;
    if (!r) return null;
    // Leave room for whatever stands at the end of a road, but not for the ends of railways, which run off the map.
    const rails = new Set(this.map.roads.filter((o) => o.type === "rail").flatMap((o) => [o.a, o.b]));
    const nodes = this.map.nodes.filter((n) => !this.boom || !rails.has(n.id)).flatMap((n) => (n.mark ? [{ x: n.x - 45, y: n.y - 45 }, { x: n.x + 45, y: n.y + 45 }] : [n]));
    if (!nodes.length) return { x: 0, y: 0, zoom: 1.8 };
    const xs = nodes.map((n) => n.x);
    const ys = nodes.map((n) => n.y);
    const [x0, x1, y0, y1] = [Math.min(...xs), Math.max(...xs), Math.min(...ys), Math.max(...ys)];
    const small = r.width < 700;
    // Leave room for the panels: numbers down the left, tools along the bottom, and road types above those in Boom Town.
    const roads = this.boom && this.tool === "road";
    const [top, foot, side] = small ? [130, roads ? 250 : 170, 40] : [84, roads ? 285 : 110, 50];
    const left = small ? side : side + 190;
    const zoom = clamp(Math.min((r.width - side - left) / Math.max(120, x1 - x0), (r.height - top - foot) / Math.max(120, y1 - y0)), 0.3, 4);
    return { x: (x0 + x1) / 2 - (left - side) / 2 / zoom, y: (y0 + y1) / 2 + (foot - top) / 2 / zoom, zoom };
  }

  // --- Rush hour test -----------------------------------------------------

  /** Turns the traffic up bit by bit until the roads cannot cope. */
  startTest(): void {
    this.stopRide();
    if (this.test?.running) return this.stopTest(false);
    this.result = null;
    this.test = { running: true, level: 0.6, best: 0, bad: 0, since: 0, before: this.sim.demand };
    // The same traffic every time, so that only the roads make a difference.
    this.sim.reset(TRIAL.seed);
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
type Settings = globalThis.Pick<Game, "tool" | "roadType" | "curved" | "bridge" | "speed" | "paused" | "heat" | "night" | "chosen" | "follow" | "message" | "result" | "unsaved" | "stamp" | "verdict" | "rideOver" | "arm" | "trouble" | "taxiOver" | "boomOver" | "blame" | "lineKind">;
