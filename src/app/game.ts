/** Holds everything together: the map, the traffic, the tools and the camera. No React in here. */
import { addRoad, flipRoad, moveNode, nodeOf, removeNode, removeRoad, resettle, roadOf, roadPath, roadsAt, settle, JOIN, MIN_ROAD } from "../model/edit";
import { clamp, dist, wrap, type Pt } from "../model/geometry";
import { PRESETS } from "../model/presets";
import { bestScore, loadCurrent, saveCurrent, setBestScore } from "../model/storage";
import { type MapDoc, type NodeDoc, type RoadDoc, type RoadTypeId } from "../model/types";
import { buildNetwork, type Network } from "../net/network";
import { reachOf, Renderer, type Camera, type Draft, type Pick } from "../render/renderer";
import { carPose } from "../render/cars";
import { DT, Simulation } from "../sim/simulation";
import type { Vehicle } from "../sim/vehicle";

export type Tool = "select" | "road" | "bulldoze";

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
    if (!this.paused) {
      this.owed += passed * this.speed;
      const began = performance.now();
      while (this.owed >= DT) {
        this.sim.step();
        this.owed -= DT;
        // On a slow machine, run slower instead of freezing.
        if (performance.now() - began > 24) this.owed = 0;
      }
      this.runTest(passed * this.speed);
    }
    const car = this.car;
    if (this.chosen?.kind === "car" && !car) this.set({ chosen: null, follow: false });
    if (car && this.follow) {
      const p = carPose(this.sim, car, this.since);
      this.cam.x += (p.x - this.cam.x) * 0.12;
      this.cam.y += (p.y - this.cam.y) * 0.12;
    }
    this.renderer?.draw(this.sim, this.cam, {
      chosen: this.chosen, hover: this.hover, removing: this.tool === "bulldoze", drawing: this.tool === "road",
      draft: this.draft, snap: this.tool === "road" ? this.snap : null, handle: this.handle,
      heat: this.heat, night: this.night, since: this.since, labels: true,
    }, now);
  }

  private get since(): number {
    return this.paused ? 0 : this.owed;
  }

  /** Starts with traffic already on the roads. */
  private warm(map: MapDoc): Simulation {
    const sim = new Simulation(buildNetwork(map), (Math.random() * 1e9) | 0);
    const until = performance.now() + 700;
    for (let i = 0; i < WARM_UP / DT && performance.now() < until; i++) sim.step();
    return sim;
  }

  private rebuild(): void {
    this.rebuildDue = false;
    this.sim.setNetwork(buildNetwork(this.map));
  }

  // --- Changing the map ---------------------------------------------------

  /** Makes a change that can be undone. Changes with the same key close together count as one. */
  edit(fn: (m: MapDoc) => void, key = "", roads = true): void {
    this.remember(key);
    fn(this.map);
    if (roads) this.rebuild();
    this.store();
    this.checkChosen();
    this.changed();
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
    const doc = from.pop();
    if (!doc) return;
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
    this.saveTimer = window.setTimeout(() => {
      const failed = !saveCurrent(this.map);
      if (failed !== this.unsaved) this.set({ unsaved: failed });
    }, 300);
  }

  private checkChosen(): void {
    const has = (p: Pick) => !p || p.kind === "car" || (p.kind === "road" ? this.map.roads : this.map.nodes).some((o) => o.id === p.id);
    if (!has(this.chosen)) this.chosen = null;
    this.hover = null;
  }

  open(map: MapDoc): void {
    this.stopTest(false);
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
    this.chosen = p;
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
    for (const r of net.roads) {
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
    return { type: this.roadType, from: this.start, to, c, bridge: this.bridge, ok, note: ok ? `${len} m · ${angle}°` : "Too short" };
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
    if (this.tool !== "select") return null;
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
    this.follow = false;
    this.cam.x -= dx / this.cam.zoom;
    this.cam.y -= dy / this.cam.zoom;
  }

  zoomAt(x: number, y: number, by: number): void {
    const before = this.toWorld(x, y);
    this.cam.zoom = clamp(this.cam.zoom * by, 0.18, 14);
    const after = this.toWorld(x, y);
    if (this.follow) return;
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
type Settings = globalThis.Pick<Game, "tool" | "roadType" | "curved" | "bridge" | "speed" | "paused" | "heat" | "night" | "chosen" | "follow" | "message" | "result" | "unsaved">;
