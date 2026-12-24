/** Draws the vehicles, traffic lights and lights at night. */
import { toLeft } from "../model/geometry";
import { LANE } from "../model/types";
import type { Network } from "../net/network";
import type { Simulation } from "../sim/simulation";
import type { Kind, Vehicle } from "../sim/vehicle";

type Ctx = CanvasRenderingContext2D;

const PAINT = ["#e9e8e4", "#d9dbdd", "#2c3036", "#8b9298", "#b3262e", "#2458a6", "#1f3f66", "#5d6b5c", "#d9a21b", "#a8b7c4", "#7b1f2a", "#3f7f86"];
const VAN = ["#f2f1ec", "#f2f1ec", "#dfe2e4", "#3b4a5c", "#c9a227"];
const TRAILER = ["#ece9df", "#3d6b4f", "#24508c", "#b9402f", "#d8d3c4"];

/** Pixels per metre in the ready-drawn pictures. */
const DETAIL = 12;
const sprites = new Map<string, HTMLCanvasElement>();

function sprite(key: string, w: number, h: number, draw: (g: Ctx) => void): HTMLCanvasElement {
  let c = sprites.get(key);
  if (c) return c;
  c = document.createElement("canvas");
  c.width = Math.ceil((w + 0.6) * DETAIL);
  c.height = Math.ceil((h + 0.6) * DETAIL);
  const g = c.getContext("2d")!;
  g.scale(DETAIL, DETAIL);
  g.translate(0.3 + w / 2, 0.3 + h / 2);
  draw(g);
  sprites.set(key, c);
  return c;
}

function box(g: Ctx, x: number, y: number, w: number, h: number, r: number, fill: string): void {
  g.fillStyle = fill;
  g.beginPath();
  g.roundRect(x, y, w, h, r);
  g.fill();
}

const GLASS = "#1c2733";

function carSprite(kind: Kind, colour: number, l: number, w: number): HTMLCanvasElement {
  const list = kind === "van" ? VAN : PAINT;
  const paint = list[colour % list.length];
  return sprite(`${kind}${colour % list.length}`, l, w, (g) => {
    box(g, -l / 2, -w / 2, l, w, kind === "van" ? 0.35 : 0.65, paint);
    g.lineWidth = 0.08;
    g.strokeStyle = "rgba(0,0,0,.35)";
    g.stroke();
    if (kind === "van") {
      box(g, l / 2 - 1.75, -w / 2 + 0.2, 0.75, w - 0.4, 0.2, GLASS);
      box(g, -l / 2 + 0.3, -w / 2 + 0.25, l - 2.5, w - 0.5, 0.15, "rgba(255,255,255,.18)");
    } else {
      box(g, -l * 0.33, -w / 2 + 0.17, l * 0.6, w - 0.34, 0.4, GLASS);
      box(g, -l * 0.2, -w / 2 + 0.24, l * 0.3, w - 0.48, 0.25, paint);
      box(g, -l * 0.2, -w / 2 + 0.24, l * 0.3, w - 0.48, 0.25, "rgba(255,255,255,.14)");
    }
  });
}

const busSprite = (l: number, w: number) =>
  sprite("bus", l, w, (g) => {
    box(g, -l / 2, -w / 2, l, w, 0.4, "#b5232b");
    box(g, l / 2 - 0.75, -w / 2 + 0.2, 0.5, w - 0.4, 0.15, GLASS);
    box(g, -l / 2 + 0.5, -w / 2 + 0.35, l - 1.9, w - 0.7, 0.2, "#c8434a");
    box(g, -1.5, -0.55, 1.6, 1.1, 0.15, "#d9d4c8");
    box(g, -4.2, -0.5, 1.2, 1, 0.15, "#a11d25");
  });

/** Half a tram. The front half has the driver's window. */
const tramSprite = (front: boolean, l: number, w: number) =>
  sprite(`tram${front}`, l, w, (g) => {
    box(g, -l / 2, -w / 2, l, w, front ? 0.9 : 0.5, "#e9ece6");
    box(g, -l / 2 + 0.1, -w / 2, l - (front ? 1.4 : 0.6), 0.42, 0, "#00805a");
    box(g, -l / 2 + 0.1, w / 2 - 0.42, l - (front ? 1.4 : 0.6), 0.42, 0, "#00805a");
    box(g, front ? l / 2 - 1 : -l / 2 + 0.3, -w / 2 + 0.3, 0.6, w - 0.6, 0.25, GLASS);
    box(g, -l / 2 + 1.6, -0.55, 2.2, 1.1, 0.2, "#c9cdc6");
    box(g, 0.6, -0.55, 1.8, 1.1, 0.2, "#c9cdc6");
  });

const ambulanceSprite = (l: number, w: number) =>
  sprite("ambulance", l, w, (g) => {
    box(g, -l / 2, -w / 2, l, w, 0.35, "#f7f7f0");
    for (let x = -l / 2 + 0.1; x < l / 2 - 1.8; x += 1) {
      box(g, x, -w / 2 + 0.05, 0.5, 0.35, 0, "#d3e02a");
      box(g, x + 0.5, -w / 2 + 0.05, 0.5, 0.35, 0, "#1d7a46");
      box(g, x, w / 2 - 0.4, 0.5, 0.35, 0, "#1d7a46");
      box(g, x + 0.5, w / 2 - 0.4, 0.5, 0.35, 0, "#d3e02a");
    }
    box(g, l / 2 - 1.7, -w / 2 + 0.2, 0.7, w - 0.4, 0.2, GLASS);
    box(g, -1.6, -0.18, 1.3, 0.36, 0, "#d8322a");
    box(g, -1.13, -0.65, 0.36, 1.3, 0, "#d8322a");
  });

const taxiSprite = (l: number, w: number) =>
  sprite("taxi", l, w, (g) => {
    box(g, -l / 2, -w / 2, l, w, 0.6, "#ffc91f");
    g.lineWidth = 0.1;
    g.strokeStyle = "rgba(0,0,0,.5)";
    g.stroke();
    box(g, -l * 0.33, -w / 2 + 0.17, l * 0.6, w - 0.34, 0.4, GLASS);
    box(g, -l * 0.2, -w / 2 + 0.24, l * 0.3, w - 0.48, 0.25, "#ffc91f");
    for (let i = 0; i < 8; i++) box(g, -l / 2 + 0.3 + i * 0.5, i % 2 ? -w / 2 + 0.02 : w / 2 - 0.2, 0.3, 0.18, 0, "#1c1c1c");
    box(g, -0.55, -0.42, 0.42, 0.84, 0.1, "#fff");
  });

const cabSprite = (colour: number) => {
  const paint = PAINT[(colour + 4) % PAINT.length];
  return sprite(`cab${(colour + 4) % PAINT.length}`, 2.7, 2.5, (g) => {
    box(g, -1.35, -1.25, 2.7, 2.5, 0.35, paint);
    box(g, 0.55, -1.1, 0.5, 2.2, 0.15, GLASS);
  });
};

const trailerSprite = (colour: number, l: number) => {
  const paint = TRAILER[colour % TRAILER.length];
  return sprite(`trailer${colour % TRAILER.length}`, l, 2.55, (g) => {
    box(g, -l / 2, -1.27, l, 2.55, 0.12, paint);
    g.strokeStyle = "rgba(0,0,0,.22)";
    g.lineWidth = 0.09;
    g.stroke();
    for (let x = -l / 2 + 1.4; x < l / 2; x += 1.6) {
      g.beginPath();
      g.moveTo(x, -1.2);
      g.lineTo(x, 1.2);
      g.stroke();
    }
  });
};

const glow = (key: string, r: number, stops: [number, string][]) =>
  sprite(`glow${key}`, r * 2, r * 2, (g) => {
    const grad = g.createRadialGradient(0, 0, 0, 0, 0, r);
    for (const [at, c] of stops) grad.addColorStop(at, c);
    g.fillStyle = grad;
    g.fillRect(-r, -r, r * 2, r * 2);
  });

const beam = () =>
  sprite("beam", 26, 14, (g) => {
    g.translate(-13, 0);
    const grad = g.createRadialGradient(0, 0, 0.5, 0, 0, 25);
    grad.addColorStop(0, "rgba(255,240,200,.5)");
    grad.addColorStop(0.4, "rgba(255,236,190,.16)");
    grad.addColorStop(1, "rgba(255,236,190,0)");
    g.fillStyle = grad;
    g.beginPath();
    g.moveTo(0, -0.7);
    g.lineTo(25, -6.5);
    g.lineTo(25, 6.5);
    g.lineTo(0, 0.7);
    g.fill();
  });

function stamp(g: Ctx, pic: HTMLCanvasElement, x: number, y: number, h: number): void {
  const w = pic.width / DETAIL;
  const l = pic.height / DETAIL;
  g.translate(x, y);
  g.rotate(h);
  g.drawImage(pic, -w / 2, -l / 2, w, l);
  g.rotate(-h);
  g.translate(-x, -y);
}

/** Which way it is signalling: -1 left, 1 right. */
function indicating(sim: Simulation, c: Vehicle): number {
  if (sim.wheel?.car === c && sim.wheel.turn) return sim.wheel.turn;
  if (Math.abs(c.slide) > 0.6) return c.slide > 0 ? 1 : -1;
  const turn = c.seg.kind === "turn" ? c.seg : c.plan[0];
  if (turn && turn.kind === "turn" && Math.abs(turn.bend) > 0.5 && (c.seg === turn || c.seg.len - c.s < 45) && turn.from!.outs.length > 1) return turn.bend < 0 ? -1 : 1;
  if (c.wants && c.seg.link) return c.wants.lane < c.seg.lane ? -1 : 1;
  return 0;
}

export interface CarView {
  zoom: number;
  /** Seconds since the last step of the simulation, to keep movement smooth. */
  since: number;
  time: number;
  view: { x0: number; y0: number; x1: number; y1: number };
  chosen: number;
}

/** Where to draw a car: its middle and which way it points. */
export function carPose(sim: Simulation, c: Vehicle, since: number, front = 0, back = c.spec.length): { x: number; y: number; h: number } {
  const ahead = c.v * since;
  const f = sim.poseOf(c, front + 0.7, ahead);
  const r = sim.poseOf(c, back - 0.9, ahead);
  const h = Math.hypot(f.x - r.x, f.y - r.y) > 0.3 ? Math.atan2(f.y - r.y, f.x - r.x) : f.h;
  const mid = (back - front) / 2 - 0.7;
  return { x: f.x - Math.cos(h) * mid, y: f.y - Math.sin(h) * mid, h };
}

/** Cars fade in and out where the road leaves the map. */
function fading(sim: Simulation, c: Vehicle): number {
  const l = c.seg.link;
  if (!l) return 1;
  const near = 16;
  let a = 1;
  if (c.s < near && sim.net.junctions.get(l.from)?.arms.length === 1) a = c.s / near;
  if (c.seg.len - c.s < near && sim.net.junctions.get(l.to)?.arms.length === 1) a = Math.min(a, (c.seg.len - c.s) / near);
  return Math.max(0, a);
}

function bodySprite(c: Vehicle): HTMLCanvasElement {
  const { kind, length: l, width: w } = c.spec;
  return kind === "taxi" ? taxiSprite(l, w) : kind === "ambulance" ? ambulanceSprite(l, w) : kind === "bus" ? busSprite(l, w) : carSprite(kind, c.colour, l, w);
}

/** A car that has left the ground. */
export function drawFlying(g: Ctx, c: Vehicle, x: number, y: number, h: number, size: number): void {
  g.save();
  g.translate(x, y);
  g.rotate(h);
  g.scale(size, size);
  if (c.spec.kind === "lorry") {
    stamp(g, trailerSprite(c.colour, c.spec.length - 3.1), -1.6, 0, 0);
    stamp(g, cabSprite(c.colour), c.spec.length / 2 - 1.4, 0, 0);
  } else stamp(g, bodySprite(c), 0, 0, 0);
  g.restore();
}

export function drawCars(g: Ctx, sim: Simulation, bridge: boolean, o: CarView): void {
  const { zoom, view } = o;
  const blink = o.time % 0.8 < 0.45;
  for (const c of sim.cars) {
    if (c.seg.bridge !== bridge) continue;
    const l = c.spec.length;
    const w = c.spec.width;
    const p = carPose(sim, c, o.since);
    if (p.x < view.x0 - 12 || p.x > view.x1 + 12 || p.y < view.y0 - 12 || p.y > view.y1 + 12) continue;
    const alpha = fading(sim, c);
    if (alpha < 1) g.globalAlpha = alpha;
    if (c.id === o.chosen) {
      g.strokeStyle = "#ffd23f";
      g.lineWidth = Math.max(0.5, 2.5 / zoom);
      g.beginPath();
      g.arc(p.x, p.y, l / 2 + 2, 0, Math.PI * 2);
      g.stroke();
    }
    if (zoom < 1.6) {
      // Too small to see any detail.
      g.fillStyle = c.spec.kind === "taxi" ? "#ffc91f" : c.spec.kind === "ambulance" ? (o.time % 0.4 < 0.2 ? "#3b8bff" : "#ffffff") : c.spec.kind === "bus" ? "#b5232b" : c.spec.kind === "tram" ? "#e9ece6" : c.spec.kind === "lorry" ? TRAILER[c.colour % TRAILER.length] : c.spec.kind === "van" ? VAN[c.colour % VAN.length] : PAINT[c.colour % PAINT.length];
      const grow = zoom < 0.8 ? 1.35 : 1.1;
      g.translate(p.x, p.y);
      g.rotate(p.h);
      g.fillRect((-l * grow) / 2, (-w * grow) / 2, l * grow, w * grow);
      g.rotate(-p.h);
      g.translate(-p.x, -p.y);
      g.globalAlpha = 1;
      continue;
    }
    g.fillStyle = "rgba(10,14,20,.28)";
    g.translate(p.x + 0.35, p.y + 0.45);
    g.rotate(p.h);
    g.fillRect(-l / 2, -w / 2, l, w);
    g.rotate(-p.h);
    g.translate(-p.x - 0.35, -p.y - 0.45);
    let tail = p;
    let rear = l;
    if (c.spec.kind === "lorry") {
      tail = carPose(sim, c, o.since, 3, l);
      rear = l - 3;
      stamp(g, trailerSprite(c.colour, l - 3.1), tail.x, tail.y, tail.h);
      const cab = carPose(sim, c, o.since, 0, 2.8);
      stamp(g, cabSprite(c.colour), cab.x, cab.y, cab.h);
    } else if (c.spec.kind === "tram") {
      const half = l / 2;
      tail = carPose(sim, c, o.since, half, half);
      rear = half;
      stamp(g, tramSprite(false, half - 0.15, w), tail.x, tail.y, tail.h);
      const nose = carPose(sim, c, o.since, 0, half);
      stamp(g, tramSprite(true, half - 0.15, w), nose.x, nose.y, nose.h);
    } else stamp(g, bodySprite(c), p.x, p.y, p.h);

    if (c.spec.kind === "ambulance") {
      const pic = glow("blue", 5, [[0, "rgba(70,150,255,.95)"], [0.25, "rgba(50,130,255,.45)"], [1, "rgba(40,120,255,0)"]]);
      const on = o.time % 0.4 < 0.2 ? -0.7 : 0.7;
      const at = { x: p.x + Math.cos(p.h) * 0.9 - Math.sin(p.h) * on, y: p.y + Math.sin(p.h) * 0.9 + Math.cos(p.h) * on };
      g.drawImage(pic, at.x - 5, at.y - 5, 10, 10);
    }
    const broken = c.broken > sim.time;
    const side = broken ? 0 : indicating(sim, c);
    if (c.a < -0.9 || c.v < 0.3) {
      g.translate(tail.x, tail.y);
      g.rotate(tail.h);
      g.fillStyle = "#ff3b30";
      g.fillRect(-rear / 2 - 0.05, -w / 2 + 0.12, 0.28, 0.5);
      g.fillRect(-rear / 2 - 0.05, w / 2 - 0.62, 0.28, 0.5);
      g.rotate(-tail.h);
      g.translate(-tail.x, -tail.y);
    }
    if (blink && (side || broken)) {
      g.translate(p.x, p.y);
      g.rotate(p.h);
      g.fillStyle = "#ffae1a";
      for (const s of broken ? [-1, 1] : [side]) {
        g.fillRect(l / 2 - 0.45, (s * w) / 2 - 0.25, 0.45, 0.5);
        g.fillRect(-l / 2, (s * w) / 2 - 0.25, 0.4, 0.5);
      }
      g.rotate(-p.h);
      g.translate(-p.x, -p.y);
    }
    g.globalAlpha = 1;
  }
}

export function drawCarLights(g: Ctx, sim: Simulation, bridge: boolean, o: CarView): void {
  for (const c of sim.cars) {
    if (c.seg.bridge !== bridge) continue;
    const p = carPose(sim, c, o.since);
    if (p.x < o.view.x0 - 30 || p.x > o.view.x1 + 30 || p.y < o.view.y0 - 30 || p.y > o.view.y1 + 30) continue;
    const l = c.spec.length / 2;
    g.globalAlpha = fading(sim, c);
    const cos = Math.cos(p.h);
    const sin = Math.sin(p.h);
    stamp(g, beam(), p.x + cos * (l + 12.5), p.y + sin * (l + 12.5), p.h);
    const red = c.a < -0.9 || c.v < 0.3 ? 2.6 : 1.5;
    const pic = glow("tail", 3, [[0, "rgba(255,50,40,.75)"], [0.35, "rgba(255,40,30,.25)"], [1, "rgba(255,40,30,0)"]]);
    g.drawImage(pic, p.x - cos * l - red, p.y - sin * l - red, red * 2, red * 2);
  }
  g.globalAlpha = 1;
}

export function drawLamps(g: Ctx, lamps: { x: number; y: number }[], view: CarView["view"]): void {
  const pic = glow("lamp", 17, [[0, "rgba(255,206,130,.42)"], [0.4, "rgba(255,196,110,.16)"], [1, "rgba(255,190,100,0)"]]);
  for (const p of lamps) if (p.x > view.x0 - 17 && p.x < view.x1 + 17 && p.y > view.y0 - 17 && p.y < view.y1 + 17) g.drawImage(pic, p.x - 17, p.y - 17, 34, 34);
}

const LIGHT = { green: "#2fd16a", amber: "#ffb01f", red: "#ff4438" };

export function drawSignals(g: Ctx, sim: Simulation, net: Network, bridge: boolean, zoom: number): void {
  for (const j of net.junctions.values()) {
    if (!j.signal || j.bridge !== bridge) continue;
    j.arms.forEach((a, i) => {
      if (!a.in) return;
      const light = sim.lightFor(j, i);
      const n = a.in.lanes.length;
      const m = a.mouth;
      const back = { x: m.x - Math.cos(m.h) * 0.3, y: m.y - Math.sin(m.h) * 0.3 };
      const inner = a.type.back ? a.type.median / 2 : (-n * LANE) / 2;
      const p = toLeft(back, m.h, inner + 0.15);
      const q = toLeft(back, m.h, inner + n * LANE - 0.1);
      g.strokeStyle = LIGHT[light];
      g.lineWidth = Math.max(0.55, 2.4 / zoom);
      g.beginPath();
      g.moveTo(p.x, p.y);
      g.lineTo(q.x, q.y);
      g.stroke();
      if (zoom < 1.2) return;
      const post = toLeft(m, m.h, a.half + 1.3);
      g.translate(post.x, post.y);
      g.rotate(m.h);
      box(g, -0.55, -0.9, 3.1, 1.3, 0.35, "#15181c");
      (["red", "amber", "green"] as const).forEach((k, at) => {
        g.fillStyle = k === light ? LIGHT[k] : "#3a3f45";
        g.beginPath();
        g.arc(2 - at * 0.95, -0.25, 0.38, 0, Math.PI * 2);
        g.fill();
      });
      g.rotate(-m.h);
      g.translate(-post.x, -post.y);
    });
  }
}
