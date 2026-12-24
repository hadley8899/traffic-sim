/** Puts the picture together. Roads and scenery are drawn once and kept; only the cars are drawn every frame. */
import { curvePts, offsetPts, Path, type Pt } from "../model/geometry";
import { ROAD_TYPES, roadHalfWidth, type RoadTypeId } from "../model/types";
import type { Link, Network } from "../net/network";
import type { Simulation } from "../sim/simulation";
import { lineColour, lineName, type Line } from "../sim/transit";
import type { Fare } from "../sim/taxi";
import { drawBallast, drawGuards, drawPeople, drawRivers, drawSteel, drawTrains, drawWeather, drawZebras } from "./extras";
import { drawCarLights, drawCars, drawLamps, drawSignals, type CarView } from "./cars";
import { drawCraters, drawHerds, drawSkies, drawSleigh, festive } from "./chaos";
import { drawBuildings, drawSights, drawWindows, lensOf } from "./city";
import { drawGround, drawRoads, drawScenery, setSnow } from "./roads";
import { makeScenery, type Scenery } from "./scenery";

export interface Camera {
  x: number;
  y: number;
  zoom: number;
}

export type Pick = { kind: "node" | "road" | "car" | "line"; id: number } | null;

export interface Draft {
  type: RoadTypeId;
  from: Pt;
  to: Pt;
  c: Pt | null;
  bridge: boolean;
  ok: boolean;
  note: string;
}

/** A ready-made junction about to be put down. */
export interface Ghost {
  ok: boolean;
  lines: { type: RoadTypeId; bridge: boolean; pts: Pt[] }[];
}

/** Something that floats up and fades: `since` is when it began. */
export interface Popup extends Pt {
  text: string;
  since: number;
}

/** A place in Boom Town, and how it feels. */
export interface Beacon extends Pt {
  id: number;
  anger: number;
  cut: boolean;
  crowd: boolean;
}

export interface Overlay {
  popups: Popup[];
  beacons: Beacon[];
  /** Milliseconds since the confetti went up. */
  party: number;
  /** The taxi's passenger, and the way to go. */
  fare: Fare | null;
  way: Link[] | null;
  /** Keep buildings low, so the roads behind them can be seen. */
  low: boolean;
  /** Where trouble is about to strike. */
  aim: Pt | null;
  chosen: Pick;
  hover: Pick;
  removing: boolean;
  drawing: boolean;
  draft: Draft | null;
  snap: Pt | null;
  handle: Pt | null;
  heat: boolean;
  /** 0 by day, 1 at night. */
  dark: number;
  ghost: Ghost | null;
  /** A road to point out while its lanes are being set. */
  arm: number | null;
  /** What is holding up a queue: the way there, and the place itself. */
  blame: { way: Pt[]; at: Pt; r: number; text: string } | null;
  /** A bus or tram line being drawn. */
  newLine: { stops: Pt[]; to: Pt | null; ok: boolean; note: string; tram: boolean } | null;
  /** Show every line, and not only the chosen one. */
  lines: boolean;
  /** The car the player is driving, or -1. */
  driving: number;
  /** Seconds since the last step of the simulation. */
  since: number;
  labels: boolean;
}

type Ctx = CanvasRenderingContext2D;
type View = CarView["view"];

/** How much is drawn beyond the edges of the screen, so moving about is smooth. */
const SPARE = 0.25;

export class Renderer {
  private g: Ctx;
  private ground = document.createElement("canvas");
  private above = document.createElement("canvas");
  private drawn: (Camera & { net: Network; w: number; h: number; snow: boolean }) | null = null;
  private settled = 0;
  private scene: Scenery | null = null;
  private sceneFor: Network | null = null;
  private lamps: Pt[] = [];
  width = 0;
  height = 0;
  private ratio = 1;
  private rise = 1;
  private shake = 0;

  constructor(private canvas: HTMLCanvasElement) {
    this.g = canvas.getContext("2d", { alpha: false })!;
  }

  resize(): void {
    const box = this.canvas.getBoundingClientRect();
    this.ratio = Math.min(window.devicePixelRatio || 1, 2);
    this.width = Math.max(1, box.width);
    this.height = Math.max(1, box.height);
    this.canvas.width = Math.round(this.width * this.ratio);
    this.canvas.height = Math.round(this.height * this.ratio);
    this.drawn = null;
  }

  private viewOf(cam: Camera, spare = 0): View {
    const w = (this.width / cam.zoom) * (0.5 + spare);
    const h = (this.height / cam.zoom) * (0.5 + spare);
    return { x0: cam.x - w, y0: cam.y - h, x1: cam.x + w, y1: cam.y + h };
  }

  /** Redraws the still layers if the roads changed, or the view has moved too far from what was drawn. */
  private refresh(net: Network, cam: Camera, now: number, snow: boolean): void {
    if (this.sceneFor !== net) {
      this.scene = makeScenery(net);
      this.lamps = placeLamps(net);
      this.sceneFor = net;
    }
    const d = this.drawn;
    if (d && d.net === net && d.snow === snow) {
      const same = d.zoom === cam.zoom;
      const need = this.viewOf(cam);
      const have = this.viewOf(d, SPARE);
      const inside = need.x0 >= have.x0 && need.y0 >= have.y0 && need.x1 <= have.x1 && need.y1 <= have.y1;
      if (same && inside) return;
      const stretch = cam.zoom / d.zoom;
      if (!same) {
        if (this.settled === 0 || this.lastZoom !== cam.zoom) this.settled = now;
        this.lastZoom = cam.zoom;
        // Mid-zoom, stretch the old picture until things settle down.
        if (inside && stretch > 0.6 && stretch < 1.8 && now - this.settled < 110) return;
      }
    }
    this.settled = 0;
    const scale = cam.zoom * this.ratio;
    const w = Math.round(this.canvas.width * (1 + SPARE * 2));
    const h = Math.round(this.canvas.height * (1 + SPARE * 2));
    const view = this.viewOf(cam, SPARE);
    for (const layer of [this.ground, this.above]) {
      if (layer.width !== w || layer.height !== h) {
        layer.width = w;
        layer.height = h;
      }
      const g = layer.getContext("2d")!;
      g.setTransform(1, 0, 0, 1, 0, 0);
      g.clearRect(0, 0, w, h);
      g.setTransform(scale, 0, 0, scale, w / 2 - cam.x * scale, h / 2 - cam.y * scale);
      if (layer === this.ground) {
        drawGround(g, this.scene!, view);
        setSnow(snow);
        if (net.doc.rivers) drawRivers(g, net.doc.rivers);
        drawScenery(g, this.scene!, view, cam.zoom);
        if (snow) {
          g.fillStyle = "rgba(245,248,252,.62)";
          g.fillRect(view.x0, view.y0, view.x1 - view.x0, view.y1 - view.y0);
        }
        drawBallast(g, net.rails, false);
        drawRoads(g, net, false);
        drawZebras(g, net);
        drawSteel(g, net, false);
      } else if (high(net)) {
        drawBallast(g, net.rails, true);
        drawSteel(g, net, true);
        drawRoads(g, net, true);
      }
    }
    this.drawn = { ...cam, net, w, h, snow };
  }
  private lastZoom = 0;

  private lay(layer: HTMLCanvasElement, cam: Camera): void {
    const d = this.drawn!;
    const k = cam.zoom / d.zoom;
    const w = d.w * k;
    const h = d.h * k;
    const scale = cam.zoom * this.ratio;
    this.g.setTransform(1, 0, 0, 1, 0, 0);
    this.g.drawImage(layer, this.canvas.width / 2 + (d.x - cam.x) * scale - w / 2, this.canvas.height / 2 + (d.y - cam.y) * scale - h / 2, w, h);
  }

  draw(sim: Simulation, cam: Camera, o: Overlay, now: number): void {
    const { g } = this;
    const net = sim.net;
    // The ground shakes for a moment when something lands.
    const hit = sim.mischief.acts.reduce((m, a) => (a.kind === "meteor" && a.t > 1.6 && a.t < 2.4 ? Math.max(m, 2.4 - a.t) : a.kind === "rex" ? Math.max(m, 0.07) : m), 0);
    if (hit && !still) {
      this.shake++;
      cam = { ...cam, x: cam.x + Math.sin(this.shake * 2.1) * hit * (9 / cam.zoom), y: cam.y + Math.cos(this.shake * 2.7) * hit * (9 / cam.zoom) };
    }
    this.rise += ((o.low ? 0.2 : 1) - this.rise) * 0.14;
    if (Math.abs(this.rise - (o.low ? 0.2 : 1)) < 0.01) this.rise = o.low ? 0.2 : 1;
    this.refresh(net, cam, now, sim.weather === "snow");
    const scale = cam.zoom * this.ratio;
    const world = () => g.setTransform(scale, 0, 0, scale, this.canvas.width / 2 - cam.x * scale, this.canvas.height / 2 - cam.y * scale);
    const view = this.viewOf(cam);
    const cars: CarView = { zoom: cam.zoom, since: o.since, time: now / 1000, view, chosen: o.driving >= 0 ? o.driving : o.chosen?.kind === "car" ? o.chosen.id : -1 };
    const flash = (now / 1000) % 0.9 < 0.45;

    this.lay(this.ground, cam);
    world();
    if (o.heat) this.heat(net, false, cam.zoom);
    drawCraters(g, sim);
    this.rails(sim, false, cam.zoom);
    this.marks(net, o, cam.zoom, sim);
    if (o.way) this.route(o.way, cam.zoom, 0.55);
    drawCars(g, sim, false, cars);
    drawTrains(g, sim, false, o.since, cam.zoom, o.dark);
    drawPeople(g, net, now / 1000);
    drawHerds(g, sim, now / 1000);
    drawGuards(g, net, cam.zoom, flash);
    drawSignals(g, sim, net, false, cam.zoom);
    const bridges = high(net);
    if (bridges) {
      this.lay(this.above, cam);
      world();
      if (o.heat) this.heat(net, true, cam.zoom);
      this.rails(sim, true, cam.zoom);
      drawTrains(g, sim, true, o.since, cam.zoom, o.dark);
      drawCars(g, sim, true, cars);
      drawSignals(g, sim, net, true, cam.zoom);
    }
    const lens = lensOf(cam, this.width, this.height);
    const scene = this.scene!;
    drawBuildings(g, scene.buildings, lens, view, sim.weather === "snow", this.rise);
    drawSights(g, scene.sights, lens, now / 1000);
    drawSkies(g, sim, lens, now / 1000);
    if (sim.weather !== "dry") {
      g.setTransform(this.ratio, 0, 0, this.ratio, 0, 0);
      drawWeather(g, sim.weather, this.width, this.height, now / 1000);
      world();
    }
    if (o.dark > 0.02) {
      g.setTransform(1, 0, 0, 1, 0, 0);
      g.globalCompositeOperation = "multiply";
      const shade = (night: number) => Math.round(255 + (night - 255) * o.dark);
      g.fillStyle = `rgb(${shade(57)},${shade(70)},${shade(107)})`;
      g.fillRect(0, 0, this.canvas.width, this.canvas.height);
      world();
      g.globalCompositeOperation = "lighter";
      g.globalAlpha = o.dark;
      drawLamps(g, this.lamps, view);
      if (this.rise === 1 && cam.zoom > 0.6) drawWindows(g, scene.buildings, lens, view);
      g.globalAlpha = 1;
      if (cam.zoom > 0.7 && o.dark > 0.4) {
        drawCarLights(g, sim, false, cars);
        if (bridges) drawCarLights(g, sim, true, cars);
      }
      g.globalCompositeOperation = "source-over";
      drawSignals(g, sim, net, false, cam.zoom);
      drawSignals(g, sim, net, true, cam.zoom);
    }
    if (!o.way && o.driving >= 0 && sim.wheel?.car.next) this.route([sim.wheel.car.next], cam.zoom);
    if (o.ghost) for (const l of o.ghost.lines) this.band(l.pts, l.type, l.bridge, o.ghost.ok, cam.zoom);
    if (o.fare) this.passenger(o.fare, cam.zoom, now / 1000);
    if (o.lines) {
      // Lines start and finish at road ends, so point those out.
      g.strokeStyle = "#ffd23f";
      g.lineWidth = 3 / cam.zoom;
      for (const { node } of net.gates) {
        g.beginPath();
        g.arc(node.x, node.y, 24 / cam.zoom, 0, Math.PI * 2);
        g.stroke();
      }
    }
    if (sim.transit.lines.length) this.lines(sim, o, cam.zoom);
    if (o.newLine) this.newLine(o.newLine, cam.zoom);
    if (o.blame) this.culprit(o.blame, cam.zoom, now / 1000);
    if (o.aim) this.target(o.aim, cam.zoom, now / 1000);
    if (o.labels) this.labels(sim, cam, o.beacons, now / 1000);
    this.draft(o, cam.zoom);
    for (const p of o.popups) this.popup(p, now, cam.zoom);
    g.setTransform(this.ratio, 0, 0, this.ratio, 0, 0);
    if (o.beacons.length) this.pointers(o.beacons, cam, now / 1000);
    if (festive && !still && o.driving < 0) drawSleigh(g, this.width, this.height, now / 1000);
    if (o.party < 4200 && !still) this.confetti(o.party / 1000);
  }

  private heat(net: Network, bridge: boolean, zoom: number): void {
    const { g } = this;
    g.lineCap = "round";
    g.globalAlpha = 0.72;
    for (const l of net.links) {
      if (!!l.road.bridge !== bridge) continue;
      const mid = l.lanes[Math.floor((l.lanes.length - 1) / 2)].path;
      const pts = l.lanes.length % 2 ? mid.pts : offsetPts(mid.pts, -1.8);
      g.strokeStyle = l.road.closed ? "#777" : flowColour(l.flow);
      g.lineWidth = Math.max(l.lanes.length * 3.3, 3 / zoom);
      this.path(pts);
      g.stroke();
    }
    g.globalAlpha = 1;
    g.lineCap = "butt";
  }

  private path(pts: Pt[]): void {
    this.g.beginPath();
    pts.forEach((p, i) => (i ? this.g.lineTo(p.x, p.y) : this.g.moveTo(p.x, p.y)));
  }

  /** Highlights what is chosen or under the pointer. */
  private marks(net: Network, o: Overlay, zoom: number, sim: Simulation): void {
    const { g } = this;
    const thin = 2.5 / zoom;
    const mark = (p: Pick, colour: string, fill: string) => {
      if (!p) return;
      if (p.kind === "road") {
        const r = [...net.roads, ...net.rails].find((s) => s.road.id === p.id);
        const line = r && (r.type.id === "rail" ? r.full.pts : r.centre);
        if (!r || !line || line.length < 2) return;
        const left = offsetPts(line, r.half + 1);
        const right = offsetPts(line, -r.half - 1).reverse();
        this.path([...left, ...right]);
        g.closePath();
      } else if (p.kind === "node") {
        const n = net.doc.nodes.find((m) => m.id === p.id);
        if (!n) return;
        g.beginPath();
        g.arc(n.x, n.y, reachOf(net, p.id), 0, Math.PI * 2);
      } else return;
      g.fillStyle = fill;
      g.fill();
      g.strokeStyle = colour;
      g.lineWidth = thin;
      g.stroke();
    };
    if (o.hover && (o.hover.kind !== o.chosen?.kind || o.hover.id !== o.chosen.id))
      mark(o.hover, o.removing ? "#ff4438" : "rgba(255,255,255,.9)", o.removing ? "rgba(255,68,56,.35)" : "rgba(255,255,255,.12)");
    if (o.arm !== null) mark({ kind: "road", id: o.arm }, "#ffd23f", "rgba(255,210,63,.3)");
    mark(o.chosen, "#ffd23f", "rgba(255,210,63,.16)");
    if (o.chosen?.kind === "car") {
      const c = sim.cars.find((v) => v.id === o.chosen!.id);
      if (c) this.route(sim.routeOf(c), zoom);
    }
    if (o.handle && !o.drawing) {
      const h = o.handle;
      g.fillStyle = "#ffd23f";
      g.strokeStyle = "#1f2a24";
      g.lineWidth = 1.5 / zoom;
      g.beginPath();
      g.arc(h.x, h.y, 7 / zoom, 0, Math.PI * 2);
      g.fill();
      g.stroke();
    }
  }

  private route(links: Link[], zoom: number, strong = 0.75): void {
    const { g } = this;
    g.strokeStyle = `rgba(255,210,63,${strong})`;
    g.lineWidth = Math.max(1.6, 3 / zoom);
    g.setLineDash([6, 4]);
    let last: Pt | null = null;
    g.beginPath();
    for (const l of links) {
      const pts = l.lanes[0].path.pts;
      if (last) g.lineTo(pts[0].x, pts[0].y);
      else g.moveTo(pts[0].x, pts[0].y);
      for (const p of pts) g.lineTo(p.x, p.y);
      last = pts[pts.length - 1];
    }
    g.stroke();
    g.setLineDash([]);
  }

  /** Someone on the pavement waving, or the place they want to be. */
  private passenger(f: Fare, zoom: number, time: number): void {
    const { g } = this;
    const pulse = (time * 0.8) % 1;
    g.strokeStyle = `rgba(255,210,63,${1 - pulse})`;
    g.lineWidth = 3 / zoom;
    g.beginPath();
    g.arc(f.p.x, f.p.y, 3 + pulse * 11, 0, Math.PI * 2);
    g.stroke();
    if (!f.aboard) {
      g.save();
      g.translate(f.p.x, f.p.y);
      g.scale(1.7, 1.7);
      const wave = Math.sin(time * 9) * 0.5;
      g.fillStyle = "#c2473d";
      g.beginPath();
      g.ellipse(0, 0, 0.9, 0.6, 0, 0, Math.PI * 2);
      g.fill();
      g.strokeStyle = "#c2473d";
      g.lineWidth = 0.4;
      g.beginPath();
      g.moveTo(0.7, 0);
      g.lineTo(1.5, -1 + wave);
      g.stroke();
      g.fillStyle = "#3a2a20";
      g.beginPath();
      g.arc(0, 0, 0.45, 0, Math.PI * 2);
      g.fill();
      g.restore();
    }
    this.tag(f.p, f.aboard ? `Drop ${f.name} here` : f.name, "#1f2a24", zoom, 16 + Math.abs(Math.sin(time * 3)) * 5);
  }

  private target(p: Pt, zoom: number, time: number): void {
    const { g } = this;
    const r = Math.max(8, 16 / zoom);
    g.strokeStyle = "#ff4438";
    g.lineWidth = 3 / zoom;
    g.beginPath();
    for (let i = 0; i < 4; i++) {
      const t = time + (i * Math.PI) / 2;
      g.moveTo(p.x + Math.cos(t) * r, p.y + Math.sin(t) * r);
      g.arc(p.x, p.y, r, t, t + 1);
    }
    g.moveTo(p.x - r / 3, p.y);
    g.lineTo(p.x + r / 3, p.y);
    g.moveTo(p.x, p.y - r / 3);
    g.lineTo(p.x, p.y + r / 3);
    g.stroke();
  }

  /** Tram rails, set into the road. */
  private rails(sim: Simulation, bridge: boolean, zoom: number): void {
    const { g } = this;
    if (zoom < 0.5) return;
    for (const l of sim.transit.lines) {
      if (l.doc.kind !== "tram") continue;
      g.strokeStyle = "#a9adb3";
      g.lineWidth = Math.max(0.16, 0.7 / zoom);
      for (const t of l.trace) if (t.bridge === bridge) for (const side of [-0.72, 0.72]) {
        this.path(offsetPts(t.pts, side));
        g.stroke();
      }
    }
  }

  /** Where the lines run, and their stops. */
  private lines(sim: Simulation, o: Overlay, zoom: number): void {
    const { g } = this;
    const docs = sim.net.doc.lines ?? [];
    const chosen = o.chosen?.kind === "line" ? o.chosen.id : -1;
    const shown = (l: Line) => o.lines || l.doc.id === chosen;
    for (const l of sim.transit.lines) {
      if (!shown(l)) continue;
      const quiet = chosen >= 0 && l.doc.id !== chosen;
      g.globalAlpha = quiet ? 0.25 : 0.8;
      g.strokeStyle = lineColour(l.doc, docs);
      g.lineWidth = Math.max(1.6, 4 / zoom);
      g.lineJoin = "round";
      g.lineCap = "round";
      for (const t of l.trace) {
        this.path(t.pts);
        g.stroke();
      }
      g.lineJoin = "miter";
      g.lineCap = "butt";
    }
    g.globalAlpha = 1;
    for (const l of sim.transit.lines) {
      const colour = lineColour(l.doc, docs);
      const big = shown(l);
      if (!big && zoom < 0.8) continue;
      l.stops.forEach((s, i) => {
        const end = i === 0 || i === l.stops.length - 1;
        // The signs at the road ends say enough.
        if (end && !big) return;
        const r = Math.max(big ? 3 : 2, (big ? 7 : 5) / zoom);
        g.beginPath();
        g.arc(s.x, s.y, r, 0, Math.PI * 2);
        g.fillStyle = "#fff";
        g.fill();
        g.lineWidth = r * 0.5;
        g.strokeStyle = colour;
        g.stroke();
        const people = s.waiting[0].length + s.waiting[1].length;
        if (l.doc.id === chosen && people) this.tag(s, `${people} waiting`, colour, zoom, end ? 24 : r * zoom + 5);
      });
      if (o.lines && chosen < 0 && l.stops[0]) this.tag(l.stops[0], lineName(l.doc, docs), colour, zoom, 24);
    }
  }

  private newLine(n: NonNullable<Overlay["newLine"]>, zoom: number): void {
    const { g } = this;
    const pts = n.to ? [...n.stops, n.to] : n.stops;
    if (!pts.length) return;
    g.strokeStyle = "#ffd23f";
    g.lineWidth = Math.max(1.4, 3.5 / zoom);
    g.setLineDash([10 / zoom, 7 / zoom]);
    this.path(pts);
    g.stroke();
    g.setLineDash([]);
    for (const p of pts) {
      const r = Math.max(3, 7 / zoom);
      g.beginPath();
      g.arc(p.x, p.y, r, 0, Math.PI * 2);
      g.fillStyle = "#fff";
      g.fill();
      g.lineWidth = r * 0.5;
      g.strokeStyle = "#1f2a24";
      g.stroke();
    }
    if (n.to) this.tag(n.to, n.note, n.ok ? "#1f2a24" : "#b3261e", zoom, 26);
  }

  /** Follows a queue to whatever started it. */
  private culprit(b: NonNullable<Overlay["blame"]>, zoom: number, time: number): void {
    const { g } = this;
    const red = "#ff4438";
    if (b.way.length > 1) {
      g.lineJoin = "round";
      g.lineCap = "round";
      for (const [colour, wide] of [["rgba(255,255,255,.85)", 7], [red, 4]] as const) {
        g.strokeStyle = colour;
        g.lineWidth = Math.max(wide / zoom, wide / 6);
        this.path(b.way);
        g.stroke();
      }
      g.lineCap = "butt";
      g.lineJoin = "miter";
    }
    const pulse = still ? 0.4 : (time * 0.7) % 1;
    const r = Math.max(b.r, 14 / zoom);
    g.strokeStyle = red;
    g.lineWidth = 3.5 / zoom;
    g.beginPath();
    g.arc(b.at.x, b.at.y, r, 0, Math.PI * 2);
    g.stroke();
    g.globalAlpha = 1 - pulse;
    g.beginPath();
    g.arc(b.at.x, b.at.y, r + (pulse * 22) / zoom, 0, Math.PI * 2);
    g.stroke();
    g.globalAlpha = 1;
    this.tag(b.at, b.text, "#b3261e", zoom, r * zoom + 14);
  }

  private popup(p: Popup, now: number, zoom: number): void {
    const { g } = this;
    const t = (now - p.since) / 1600;
    if (t < 0 || t > 1) return;
    g.save();
    g.translate(p.x, p.y);
    g.scale(1 / zoom, 1 / zoom);
    g.globalAlpha = Math.min(1, (1 - t) * 2);
    g.font = "800 15px system-ui, sans-serif";
    g.textAlign = "center";
    g.lineWidth = 4;
    g.lineJoin = "round";
    g.strokeStyle = "#14351f";
    g.strokeText(p.text, 0, -28 - t * 36);
    g.fillStyle = "#ffe27a";
    g.fillText(p.text, 0, -28 - t * 36);
    g.restore();
  }

  /** Arrows round the edge of the screen towards places in trouble. */
  private pointers(list: Beacon[], cam: Camera, time: number): void {
    const { g, width: w, height: h } = this;
    for (const b of list) {
      if (b.anger < 0.25 && !b.cut) continue;
      const x = (b.x - cam.x) * cam.zoom;
      const y = (b.y - cam.y) * cam.zoom;
      if (Math.abs(x) < w / 2 && Math.abs(y) < h / 2) continue;
      const k = Math.min((w / 2 - 26) / Math.abs(x || 1), (h / 2 - 96) / Math.abs(y || 1));
      g.save();
      g.translate(w / 2 + x * k, h / 2 + y * k);
      const size = 1 + Math.sin(time * 6) * 0.08;
      g.scale(size, size);
      g.fillStyle = b.anger > 0.5 ? "#d8322a" : "#d98200";
      g.beginPath();
      g.arc(0, 0, 15, 0, Math.PI * 2);
      g.fill();
      g.rotate(Math.atan2(y, x));
      g.fillStyle = "#fff";
      g.beginPath();
      g.moveTo(9, 0);
      g.lineTo(-5, -7);
      g.lineTo(-5, 7);
      g.fill();
      g.restore();
    }
  }

  private confetti(t: number): void {
    const { g, width: w, height: h } = this;
    const roll = (i: number, k: number) => {
      const v = Math.sin(i * 91.7 + k * 47.3) * 43758.5453;
      return v - Math.floor(v);
    };
    g.globalAlpha = Math.min(1, 4.2 - t);
    for (let i = 0; i < 130; i++) {
      const side = i % 2 ? 1 : -1;
      const x = w / 2 - side * w * 0.5 + side * (roll(i, 1) * 0.85 + 0.1) * w * (1 - Math.exp(-t * 2.4));
      const y = h * 0.75 - (roll(i, 2) * 0.75 + 0.35) * h * (1 - Math.exp(-t * 3.2)) + t * t * (45 + roll(i, 3) * 55);
      g.save();
      g.translate(x, y);
      g.rotate(t * (3 + roll(i, 4) * 6) + i);
      g.scale(1, Math.cos(t * 7 + i));
      g.fillStyle = ["#ffd23f", "#e2483d", "#2f8fd8", "#2fae66", "#f4f1e6", "#a45ac8"][i % 6];
      g.fillRect(-4, -3, 8, 6);
      g.restore();
    }
    g.globalAlpha = 1;
  }

  /** The road being drawn. */
  private draft(o: Overlay, zoom: number): void {
    const { g } = this;
    if (o.snap) {
      g.strokeStyle = "#fff";
      g.lineWidth = 2.5 / zoom;
      g.fillStyle = "rgba(255,255,255,.35)";
      g.beginPath();
      g.arc(o.snap.x, o.snap.y, 9 / zoom, 0, Math.PI * 2);
      g.fill();
      g.stroke();
    }
    const d = o.draft;
    if (!d) return;
    const pts = curvePts(d.from, d.to, d.c);
    if (pts.length < 2) return;
    const type = ROAD_TYPES[d.type];
    this.band(pts, d.type, d.bridge, d.ok, zoom);
    g.setLineDash([8 / zoom, 6 / zoom]);
    this.path(pts);
    g.stroke();
    g.setLineDash([]);
    if (!type.back) {
      const path = new Path(pts);
      g.fillStyle = "#fff";
      for (let s = 15; s < path.length; s += 30) {
        const p = path.at(s);
        g.save();
        g.translate(p.x, p.y);
        g.rotate(p.h);
        g.beginPath();
        g.moveTo(3, 0);
        g.lineTo(-1.5, -2);
        g.lineTo(-1.5, 2);
        g.fill();
        g.restore();
      }
    }
    if (d.c) {
      g.fillStyle = "#fff";
      g.beginPath();
      g.arc(d.c.x, d.c.y, 4 / zoom, 0, Math.PI * 2);
      g.fill();
    }
    this.tag(d.to, d.note, d.ok ? "#1f2a24" : "#b3261e", zoom, 26);
  }

  /** A see-through road, to show where one will go. */
  private band(pts: Pt[], id: RoadTypeId, bridge: boolean, ok: boolean, zoom: number): void {
    const { g } = this;
    const half = roadHalfWidth(ROAD_TYPES[id]);
    this.path([...offsetPts(pts, half), ...offsetPts(pts, -half).reverse()]);
    g.closePath();
    g.fillStyle = ok ? (bridge ? "rgba(90,150,235,.55)" : "rgba(70,78,90,.6)") : "rgba(220,60,50,.5)";
    g.fill();
    g.strokeStyle = ok ? "#fff" : "#ffb3ab";
    g.lineWidth = 2 / zoom;
    g.stroke();
  }

  private tag(p: Pt, text: string, fill: string, zoom: number, lift: number): void {
    const { g } = this;
    g.save();
    g.translate(p.x, p.y);
    g.scale(1 / zoom, 1 / zoom);
    g.font = "600 13px system-ui, sans-serif";
    const w = g.measureText(text).width + 16;
    g.fillStyle = fill;
    g.beginPath();
    g.roundRect(-w / 2, -lift - 24, w, 24, 6);
    g.fill();
    g.fillStyle = "#fff";
    g.textAlign = "center";
    g.textBaseline = "middle";
    g.fillText(text, 0, -lift - 11.5);
    g.restore();
  }

  /** Road-sign labels where roads leave the map. */
  private labels(sim: Simulation, cam: Camera, beacons: Beacon[], time: number): void {
    const { g } = this;
    if (cam.zoom < 0.35 && !beacons.length) return;
    const moods = new Map(beacons.map((b) => [b.id, b]));
    const edge = this.viewOf(cam);
    for (const [i, s] of sim.gates.entries()) {
      const { node, type, enter } = s.gate;
      const mood = moods.get(node.id);
      // In Boom Town the player's own loose ends are only unfinished roads.
      if (beacons.length && !mood) continue;
      if (node.x < edge.x0 || node.x > edge.x1 || node.y < edge.y0 || node.y > edge.y1) continue;
      const blue = type.mph === 70;
      const upset = mood && (mood.anger > 0.02 || mood.cut);
      if (upset) {
        // A ring that fills up as they lose patience.
        const pulse = mood.anger > 0.6 || mood.cut ? 1 + Math.sin(time * 7) * 0.05 : 1;
        const r = (Math.max(30, Math.min(44, cam.zoom * 55)) / cam.zoom) * pulse;
        g.lineWidth = 7 / cam.zoom;
        g.strokeStyle = "rgba(255,255,255,.75)";
        g.beginPath();
        g.arc(node.x, node.y, r, 0, Math.PI * 2);
        g.stroke();
        g.strokeStyle = mood.anger > 0.5 ? "#d8322a" : "#e58a00";
        g.beginPath();
        g.arc(node.x, node.y, r, -Math.PI / 2, -Math.PI / 2 + Math.PI * 2 * Math.max(0.02, mood.anger));
        g.stroke();
      }
      const name = node.name || `Road end ${i + 1}`;
      const jammed = s.queue > 2;
      const sub = mood?.cut ? "Needs a road" : mood?.crowd ? "Match day!" : mood && !jammed ? "" : s.cutOff ? "No route from here" : jammed ? `${s.queue} waiting to get in` : enter ? `${Math.round((node.inflow ?? type.inflow) * sim.demand)} cars a min` : "";
      g.save();
      g.translate(node.x, node.y);
      // Signs shrink a little when there is a whole town to fit in.
      const size = Math.max(0.74, Math.min(1, cam.zoom / 0.8)) / cam.zoom;
      g.scale(size, size);
      g.font = "700 13px system-ui, sans-serif";
      const w1 = g.measureText(name).width;
      g.font = "500 11px system-ui, sans-serif";
      const w = Math.max(w1, g.measureText(sub).width) + 20;
      const h = sub ? 40 : 26;
      g.fillStyle = blue ? "#0b56a4" : "#00673a";
      g.beginPath();
      g.roundRect(-w / 2, -h / 2, w, h, 6);
      g.fill();
      g.strokeStyle = "#fff";
      g.lineWidth = 1.5;
      g.beginPath();
      g.roundRect(-w / 2 + 2.5, -h / 2 + 2.5, w - 5, h - 5, 4);
      g.stroke();
      g.textAlign = "center";
      g.textBaseline = "middle";
      g.fillStyle = "#fff";
      g.font = "700 13px system-ui, sans-serif";
      g.fillText(name, 0, sub ? -6.5 : 0.5);
      if (sub) {
        g.fillStyle = s.cutOff || jammed || mood ? "#ffd84d" : "rgba(255,255,255,.88)";
        g.font = "500 11px system-ui, sans-serif";
        g.fillText(sub, 0, 9);
      }
      g.restore();
    }
  }
}

const still = typeof matchMedia === "function" && matchMedia("(prefers-reduced-motion: reduce)").matches;

const high = (net: Network): boolean => net.roads.some((r) => r.road.bridge) || net.rails.some((r) => r.road.bridge);

/** Green when moving, through amber, to red when stopped. */
export function flowColour(flow: number): string {
  const t = Math.max(0, Math.min(1, (flow - 0.1) / 0.75));
  return `hsl(${Math.round(t * 130)} 78% ${Math.round(46 - t * 6)}%)`;
}

/** How big a junction is to click on. */
export function reachOf(net: Network, id: number): number {
  const j = net.junctions.get(id);
  if (!j) return 8;
  if (j.ring) return j.ring.outer + 3;
  return Math.max(7, ...j.arms.map((a) => (j.arms.length === 1 ? 9 : a.trim + 1)));
}

function placeLamps(net: Network): Pt[] {
  const lamps: Pt[] = [];
  for (const r of net.roads) {
    if (r.centre.length < 2) continue;
    const path = new Path(r.centre);
    let side = 1;
    for (let s = 12; s < path.length; s += 28) {
      const p = path.at(s);
      lamps.push({ x: p.x + Math.sin(p.h) * r.half * 0.7 * side, y: p.y - Math.cos(p.h) * r.half * 0.7 * side });
      side = -side;
    }
  }
  for (const j of net.junctions.values()) if (j.arms.length > 2) lamps.push({ x: j.node.x, y: j.node.y });
  return lamps;
}
