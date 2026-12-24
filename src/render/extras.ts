/** Rivers, railways, crossings, people and weather. */
import { offsetPts, toLeft, type Pt } from "../model/geometry";
import { LANE, type River } from "../model/types";
import type { Junction, Network, RoadShape } from "../net/network";
import type { Simulation, Weather } from "../sim/simulation";
import { CARRIAGE, trackPose } from "../sim/trains";

type Ctx = CanvasRenderingContext2D;

// --- Drawn once --------------------------------------------------------------

function bends(g: Ctx, pts: Pt[]): void {
  g.beginPath();
  const [a, b] = pts;
  const back = 4000 / Math.max(1, Math.hypot(b.x - a.x, b.y - a.y));
  g.moveTo(a.x - (b.x - a.x) * back, a.y - (b.y - a.y) * back);
  g.lineTo(a.x, a.y);
  for (let i = 1; i < pts.length - 1; i++) g.quadraticCurveTo(pts[i].x, pts[i].y, (pts[i].x + pts[i + 1].x) / 2, (pts[i].y + pts[i + 1].y) / 2);
  // Rivers have no ends, so carry on well past the last point.
  const [p, q] = pts.slice(-2);
  const far = 4000 / Math.max(1, Math.hypot(q.x - p.x, q.y - p.y));
  g.lineTo(q.x, q.y);
  g.lineTo(q.x + (q.x - p.x) * far, q.y + (q.y - p.y) * far);
}

export function drawRivers(g: Ctx, rivers: River[]): void {
  g.lineJoin = g.lineCap = "round";
  for (const [grow, colour] of [[9, "#a9b36d"], [4, "#c9bd8b"], [0, "#4f8fb0"], [-9, "#5a9bbb"], [-22, "#66a6c4"]] as const) {
    for (const r of rivers) {
      if (r.width + grow <= 2) continue;
      g.strokeStyle = colour;
      g.lineWidth = r.width + grow;
      bends(g, r.pts);
      g.stroke();
    }
  }
  g.lineCap = "butt";
}

function stroke(g: Ctx, pts: Pt[], width: number, colour: string, dash: number[] = []): void {
  g.strokeStyle = colour;
  g.lineWidth = width;
  g.setLineDash(dash);
  g.beginPath();
  pts.forEach((p, i) => (i ? g.lineTo(p.x, p.y) : g.moveTo(p.x, p.y)));
  g.stroke();
  g.setLineDash([]);
}

/** A railway bridge that comes down to a level crossing is partly on the ground. */
const onLevel = (r: RoadShape, bridge: boolean): boolean => (bridge ? !!r.road.bridge : !r.road.bridge || r.t0 + r.t1 > 0);

/** The stones and sleepers, which go under any road. */
export function drawBallast(g: Ctx, rails: RoadShape[], bridge: boolean): void {
  g.lineJoin = "round";
  for (const r of rails) {
    if (!onLevel(r, bridge)) continue;
    const pts = bridge ? r.centre : r.full.pts;
    if (bridge) {
      g.save();
      g.translate(2.5, 3);
      stroke(g, pts, 7.6, "rgba(15,20,15,.3)");
      g.restore();
      stroke(g, pts, 7.4, "#7d8288");
      stroke(g, pts, 6.2, "#a9adb0");
    }
    stroke(g, pts, 5, "#a39c90");
    stroke(g, pts, 4.2, "#8f887c");
    stroke(g, pts, 2.6, "#5d4c3e", [0.55, 1.05]);
  }
}

/** The rails, which go on top of the road at a crossing. */
export function drawSteel(g: Ctx, net: Network, bridge: boolean): void {
  if (!bridge) {
    for (const j of net.junctions.values()) {
      if (!j.rail) continue;
      const track = net.tracks.find((t) => t.crossings.some((x) => x.junction === j));
      const at = track?.crossings.find((x) => x.junction === j)?.s;
      if (!track || at === undefined) continue;
      const wide = Math.max(...j.arms.map((a) => a.half)) + 0.5;
      const deck = [];
      for (let s = at - wide; s <= at + wide; s += 1) deck.push(track.path.at(s));
      stroke(g, deck, 4, "#6b625a");
      for (const a of j.arms) {
        const n = a.type.back ? a.type.median / 2 : (-a.type.fwd * LANE) / 2;
        if (!a.in) continue;
        const back = { x: a.mouth.x - Math.cos(a.mouth.h) * 0.4, y: a.mouth.y - Math.sin(a.mouth.h) * 0.4 };
        stroke(g, [toLeft(back, a.mouth.h, n + 0.2), toLeft(back, a.mouth.h, n + a.in.lanes.length * LANE - 0.1)], 0.45, "#f1efe6");
      }
    }
  }
  for (const r of net.rails) {
    if (!onLevel(r, bridge)) continue;
    for (const d of [0.72, -0.72]) {
      const pts = offsetPts(bridge ? r.centre : r.full.pts, d);
      stroke(g, pts, 0.26, "#5a5f64");
      stroke(g, pts, 0.12, "#cfd4d8");
    }
  }
}

export function drawZebras(g: Ctx, net: Network): void {
  for (const j of net.junctions.values()) {
    if (!j.walk || j.bridge) continue;
    const h = j.arms[0].mouth.h;
    const half = j.walk.width / 2;
    g.save();
    g.translate(j.node.x, j.node.y);
    g.rotate(h);
    // Paved landings either side, then the stripes.
    g.fillStyle = "#d9c79a";
    g.fillRect(-1.9, -half - 2.4, 3.8, 2.1);
    g.fillRect(-1.9, half + 0.3, 3.8, 2.1);
    g.fillStyle = "#f1efe6";
    for (let y = -half + 0.5; y < half - 0.4; y += 1.3) g.fillRect(-1.6, y, 3.2, 0.7);
    g.restore();
  }
}

// --- Drawn every frame -------------------------------------------------------

const barrier = new Map<number, number>();

/** Barriers at level crossings, and the lights at pedestrian crossings. */
export function drawGuards(g: Ctx, net: Network, zoom: number, flash: boolean): void {
  for (const j of net.junctions.values()) {
    if (j.rail) {
      const was = barrier.get(j.node.id) ?? 0;
      const now = was + ((j.shut ? 1 : 0) - was) * 0.06;
      barrier.set(j.node.id, now);
      for (const a of j.arms) if (a.in || !a.type.back) arm(g, a, now, zoom, j.shut && flash);
    } else if (j.walk && !j.bridge) {
      for (const a of j.arms) {
        if (!a.in) continue;
        const inner = a.type.back ? a.type.median / 2 : (-a.type.fwd * LANE) / 2;
        const p = toLeft(a.mouth, a.mouth.h, inner + 0.15);
        const q = toLeft(a.mouth, a.mouth.h, inner + a.in.lanes.length * LANE - 0.1);
        stroke(g, [p, q], Math.max(0.45, 2 / zoom), j.shut ? "#ff4438" : "#f1efe6");
      }
    }
  }
}

function arm(g: Ctx, a: Junction["arms"][number], down: number, zoom: number, flash: boolean): void {
  const post = toLeft(a.mouth, a.mouth.h, a.half + 0.9);
  const long = (a.type.back ? a.half : a.half * 2) + 0.6;
  // Up, it points at the sky, so from above it is nearly nothing.
  const reach = 1.2 + (long - 1.2) * down;
  const end = toLeft(post, a.mouth.h, -reach);
  const w = Math.max(0.34, 1.6 / zoom);
  stroke(g, [post, end], w, "#f7f5ee");
  stroke(g, [post, end], w, "#d8322a", [1.1, 1.1]);
  g.fillStyle = "#23272c";
  g.beginPath();
  g.arc(post.x, post.y, 0.65, 0, Math.PI * 2);
  g.fill();
  if (down > 0.05) {
    g.fillStyle = flash ? "#ff3b30" : "#7a1c17";
    g.beginPath();
    g.arc(post.x, post.y, Math.max(0.5, 2.4 / zoom), 0, Math.PI * 2);
    g.fill();
  }
}

const COATS = ["#c2473d", "#2f6fa8", "#e0a92e", "#4c7a4f", "#7b4f8f", "#e9e6dc"];
const HAIR = ["#3a2a20", "#1d1a19", "#8a5a2c", "#c9a15a", "#54433a", "#a8a39c"];

export function drawPeople(g: Ctx, net: Network, time: number): void {
  for (const j of net.junctions.values()) {
    if (!j.walk || j.bridge) continue;
    const h = j.arms[0].mouth.h;
    const waiting = new Map<number, number>();
    for (const p of j.walk.people) {
      // Those waiting line up behind the kerb.
      const n = p.go ? 0 : (waiting.get(p.way) ?? 0);
      if (!p.go) waiting.set(p.way, n + 1);
      const across = p.way * ((p.p - 0.5) * (j.walk.width + 1.4) - Math.floor(n / 4) * 0.9);
      const along = p.go ? p.off : (n % 4) * 0.8 - 1.2;
      const at = toLeft({ x: j.node.x + Math.cos(h) * along, y: j.node.y + Math.sin(h) * along }, h, across);
      const sway = p.go ? Math.sin(time * 9 + p.tone * 2) * 0.12 : 0;
      g.fillStyle = "rgba(10,14,20,.28)";
      g.beginPath();
      g.arc(at.x + 0.25, at.y + 0.3, 0.42, 0, Math.PI * 2);
      g.fill();
      g.save();
      g.translate(at.x, at.y);
      g.rotate(h);
      g.fillStyle = COATS[p.tone % COATS.length];
      g.beginPath();
      g.ellipse(sway, 0, 0.5, 0.3, 0, 0, Math.PI * 2);
      g.fill();
      g.fillStyle = HAIR[p.tone % HAIR.length];
      g.beginPath();
      g.arc(sway, 0, 0.23, 0, Math.PI * 2);
      g.fill();
      g.restore();
    }
  }
}

const LIVERY = [["#1f3f7a", "#f3c31b"], ["#8d1f2d", "#e9e6dc"], ["#1f6a55", "#e9e6dc"], ["#3b3f49", "#f08a24"]];

export function drawTrains(g: Ctx, sim: Simulation, bridge: boolean, since: number, zoom: number, dark: number): void {
  for (const t of sim.trains.list) {
    const len = t.track.path.length;
    const ahead = { s: t.s + t.v * since, back: t.back };
    for (let i = 0; i < t.carriages; i++) {
      const mid = i * CARRIAGE + CARRIAGE / 2;
      const s = t.back ? len - (ahead.s - mid) : ahead.s - mid;
      if (t.track.high.some(([a, b]) => s > a - 9 && s < b + 9) !== bridge) continue;
      if (s < -8 || s > len + 8) continue;
      const f = trackPose(t.track, ahead, i * CARRIAGE + 1);
      const r = trackPose(t.track, ahead, (i + 1) * CARRIAGE - 1);
      const h = Math.atan2(f.y - r.y, f.x - r.x);
      const [body, trim] = LIVERY[t.colour % LIVERY.length];
      const l = CARRIAGE - 0.8;
      const fade = Math.min(1, Math.max(0, Math.min(s + 8, len + 8 - s) / 14));
      g.save();
      g.globalAlpha = fade;
      g.translate((f.x + r.x) / 2, (f.y + r.y) / 2);
      g.rotate(h);
      g.fillStyle = "rgba(10,14,20,.3)";
      g.fillRect(-l / 2 + 0.6, -0.9, l, 2.9);
      g.fillStyle = body;
      g.beginPath();
      g.roundRect(-l / 2, -1.45, l, 2.9, i === 0 ? [0.3, 1.3, 1.3, 0.3] : 0.3);
      g.fill();
      g.fillStyle = trim;
      g.fillRect(-l / 2 + 0.4, -1.3, l - 1.6, 0.28);
      g.fillRect(-l / 2 + 0.4, 1.02, l - 1.6, 0.28);
      if (zoom > 1.4) {
        g.fillStyle = "rgba(255,255,255,.2)";
        g.fillRect(-l / 2 + 0.6, -0.6, l - 2.2, 1.2);
        g.fillStyle = "rgba(0,0,0,.28)";
        for (let x = -l / 2 + 2.5; x < l / 2 - 2; x += 4.2) g.fillRect(x, -0.45, 1.6, 0.9);
      }
      if (i === 0) {
        g.fillStyle = "#1c2733";
        g.fillRect(l / 2 - 1.5, -0.95, 0.6, 1.9);
        if (dark > 0.3) {
          g.fillStyle = `rgba(255,244,205,${0.35 * dark})`;
          g.beginPath();
          g.moveTo(l / 2, -0.8);
          g.lineTo(l / 2 + 40, -7);
          g.lineTo(l / 2 + 40, 7);
          g.lineTo(l / 2, 0.8);
          g.fill();
        }
      }
      g.restore();
    }
  }
}

const calm = typeof matchMedia === "function" && matchMedia("(prefers-reduced-motion: reduce)").matches;
const spread = (i: number, k: number) => {
  const v = Math.sin(i * 127.1 + k * 311.7) * 43758.5453;
  return v - Math.floor(v);
};

/** Falling rain or snow, in screen pixels. */
export function drawWeather(g: Ctx, weather: Weather, w: number, h: number, time: number): void {
  if (weather === "dry") return;
  g.fillStyle = weather === "rain" ? "rgba(38,54,76,.2)" : "rgba(210,222,236,.1)";
  g.fillRect(0, 0, w, h);
  if (calm) return;
  const n = Math.min(260, Math.round((w * h) / 5200));
  if (weather === "rain") {
    g.strokeStyle = "rgba(215,230,245,.38)";
    g.lineWidth = 1.1;
    g.beginPath();
    for (let i = 0; i < n; i++) {
      const fast = 760 + spread(i, 3) * 340;
      const y = ((spread(i, 1) * h + time * fast) % (h + 40)) - 20;
      const x = (((spread(i, 2) * w - time * fast * 0.16) % (w + 40)) + w + 40) % (w + 40);
      g.moveTo(x, y);
      g.lineTo(x - 3.2, y + 17);
    }
    g.stroke();
    return;
  }
  g.fillStyle = "rgba(255,255,255,.9)";
  g.beginPath();
  for (let i = 0; i < n; i++) {
    const y = ((spread(i, 1) * h + time * (38 + spread(i, 3) * 46)) % (h + 20)) - 10;
    const x = (((spread(i, 2) * w + Math.sin(time * 0.8 + i) * 22) % w) + w) % w;
    const r = 1.1 + spread(i, 4) * 1.6;
    g.moveTo(x + r, y);
    g.arc(x, y, r, 0, Math.PI * 2);
  }
  g.fill();
}
