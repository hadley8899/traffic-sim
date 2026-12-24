/** Puts the picture together. Roads and scenery are drawn once and kept; only the cars are drawn every frame. */
import { curvePts, offsetPts, Path, type Pt } from "../model/geometry";
import { ROAD_TYPES, roadHalfWidth, type RoadTypeId } from "../model/types";
import type { Link, Network } from "../net/network";
import type { Simulation } from "../sim/simulation";
import { drawBallast, drawGuards, drawPeople, drawRivers, drawSteel, drawTrains, drawWeather, drawZebras } from "./extras";
import { drawCarLights, drawCars, drawLamps, drawSignals, type CarView } from "./cars";
import { drawGround, drawRoads, drawScenery, setSnow } from "./roads";
import { makeScenery, type Scenery } from "./scenery";

export interface Camera {
  x: number;
  y: number;
  zoom: number;
}

export type Pick = { kind: "node" | "road" | "car"; id: number } | null;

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

export interface Overlay {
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
    this.refresh(net, cam, now, sim.weather === "snow");
    const scale = cam.zoom * this.ratio;
    const world = () => g.setTransform(scale, 0, 0, scale, this.canvas.width / 2 - cam.x * scale, this.canvas.height / 2 - cam.y * scale);
    const view = this.viewOf(cam);
    const cars: CarView = { zoom: cam.zoom, since: o.since, time: now / 1000, view, chosen: o.driving >= 0 ? o.driving : o.chosen?.kind === "car" ? o.chosen.id : -1 };
    const flash = (now / 1000) % 0.9 < 0.45;

    this.lay(this.ground, cam);
    world();
    if (o.heat) this.heat(net, false, cam.zoom);
    this.marks(net, o, cam.zoom, sim);
    drawCars(g, sim, false, cars);
    drawTrains(g, sim, false, o.since, cam.zoom, o.dark);
    drawPeople(g, net, now / 1000);
    drawGuards(g, net, cam.zoom, flash);
    drawSignals(g, sim, net, false, cam.zoom);
    const bridges = high(net);
    if (bridges) {
      this.lay(this.above, cam);
      world();
      if (o.heat) this.heat(net, true, cam.zoom);
      drawTrains(g, sim, true, o.since, cam.zoom, o.dark);
      drawCars(g, sim, true, cars);
      drawSignals(g, sim, net, true, cam.zoom);
    }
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
      g.globalAlpha = 1;
      if (cam.zoom > 0.7 && o.dark > 0.4) {
        drawCarLights(g, sim, false, cars);
        if (bridges) drawCarLights(g, sim, true, cars);
      }
      g.globalCompositeOperation = "source-over";
      drawSignals(g, sim, net, false, cam.zoom);
      drawSignals(g, sim, net, true, cam.zoom);
    }
    if (o.driving >= 0 && sim.wheel?.car.next) this.route([sim.wheel.car.next], cam.zoom);
    if (o.ghost) for (const l of o.ghost.lines) this.band(l.pts, l.type, l.bridge, o.ghost.ok, cam.zoom);
    if (o.labels) this.labels(sim, cam);
    this.draft(o, cam.zoom);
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

  private route(links: Link[], zoom: number): void {
    const { g } = this;
    g.strokeStyle = "rgba(255,210,63,.75)";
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
  private labels(sim: Simulation, cam: Camera): void {
    const { g } = this;
    if (cam.zoom < 0.35) return;
    const edge = this.viewOf(cam);
    for (const [i, s] of sim.gates.entries()) {
      const { node, type, enter } = s.gate;
      if (node.x < edge.x0 || node.x > edge.x1 || node.y < edge.y0 || node.y > edge.y1) continue;
      const blue = type.mph === 70;
      const name = node.name || `Road end ${i + 1}`;
      const jammed = s.queue > 2;
      const sub = s.cutOff ? "No route from here" : jammed ? `${s.queue} waiting to get in` : enter ? `${Math.round((node.inflow ?? type.inflow) * sim.demand)} cars a min` : "";
      g.save();
      g.translate(node.x, node.y);
      g.scale(1 / cam.zoom, 1 / cam.zoom);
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
        g.fillStyle = s.cutOff || jammed ? "#ffd84d" : "rgba(255,255,255,.88)";
        g.font = "500 11px system-ui, sans-serif";
        g.fillText(sub, 0, 9);
      }
      g.restore();
    }
  }
}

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
