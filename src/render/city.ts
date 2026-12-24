/** Buildings with height. They lean away from the middle of the screen, as tall things do when seen from above. */
import type { Pt } from "../model/geometry";
import type { Mark, NodeDoc } from "../model/types";
import type { Camera } from "./renderer";

type Ctx = CanvasRenderingContext2D;

export interface Building extends Pt {
  /** Direction, width along it, depth, and height in metres. */
  h: number;
  w: number;
  d: number;
  tall: number;
  roof: "flat" | "pitch" | "round";
  wall: string;
  top: string;
  /** A repeatable number from 0 to 1, for windows and so on. */
  roll: number;
}

export interface Sight extends Pt {
  id: number;
  mark: Mark;
  /** Direction from the road end to it. */
  h: number;
  parts: Building[];
}

const WALLS = ["#d8c9ae", "#c9b299", "#e3dccb", "#b98f76", "#cfc4b4"];
const BLOCKS = [["#9fb4c4", "#d5dde2"], ["#c4bcae", "#a9a294"], ["#8c9aa8", "#c3cbd1"], ["#b7a08c", "#8f8478"], ["#a3b2ab", "#cdd6d0"]];
const ROOFS = ["#b4614a", "#a5563f", "#8d5f4d", "#6d7178", "#7d6a58", "#94503d", "#5f666f"];

export function house(p: Pt & { h: number }, w: number, d: number, roll: number): Building {
  return { x: p.x, y: p.y, h: p.h, w, d, tall: 4.6 + roll * 1.6, roof: "pitch", wall: WALLS[Math.floor(roll * 53) % WALLS.length], top: ROOFS[Math.floor(roll * 97) % ROOFS.length], roll };
}
export function block(p: Pt & { h: number }, w: number, d: number, tall: number, roll: number): Building {
  const [wall, top] = BLOCKS[Math.floor(roll * 71) % BLOCKS.length];
  return { x: p.x, y: p.y, h: p.h, w, d, tall, roof: "flat", wall, top, roll };
}

/** How far beyond the end of its road a sight stands. */
export const YARD = 34;

/** What stands at the end of a road. */
export function sightAt(n: NodeDoc, h: number): Sight | null {
  if (!n.mark) return null;
  const c = { x: n.x + Math.cos(h) * YARD, y: n.y + Math.sin(h) * YARD };
  const put = (along: number, across: number, w: number, d: number, tall: number, wall: string, top: string, roof: Building["roof"] = "flat", turn = 0): Building => ({
    x: c.x + Math.cos(h) * along - Math.sin(h) * across, y: c.y + Math.sin(h) * along + Math.cos(h) * across,
    h: h + turn, w, d, tall, roof, wall, top, roll: Math.abs(Math.sin(along * 12.9 + across * 78.2 + n.id)),
  });
  const parts: Building[] = [];
  switch (n.mark) {
    case "homes":
      for (const [a, b, t] of [[-12, -14, 0.2], [-13, 13, -0.2], [3, -19, 0.5], [3, 18, -0.4], [15, -8, 1.3], [15, 8, 1.8]]) parts.push({ ...house({ ...put(a, b, 0, 0, 0, "", ""), h: h + t }, 11, 8.5, Math.abs(Math.sin(a * 3 + b + n.id))) });
      break;
    case "offices":
      parts.push(put(-9, -12, 14, 13, 14, "#9fb4c4", "#d5dde2"), put(-7, 12, 15, 12, 19, "#8c9aa8", "#c3cbd1"), put(12, -3, 14, 16, 26, "#7f97ab", "#cbd6de"));
      break;
    case "factory":
      parts.push(put(-3, -9, 26, 14, 8, "#a8705a", "#7d8087"), put(-3, 7, 26, 14, 8, "#a8705a", "#8b8e95"), put(15, 13, 4, 4, 23, "#b5796a", "#3a3434", "round"), put(15, 4, 3.6, 3.6, 19, "#b5796a", "#3a3434", "round"));
      break;
    case "castle":
      for (const [a, b] of [[-14, -14], [-14, 14], [14, -14], [14, 14]]) parts.push(put(a, b, 7.5, 7.5, 13, "#a9a596", "#8f8b7d", "round"));
      parts.push(put(-14, -8.5, 3, 7, 7.5, "#b5b1a1", "#9d998b"), put(-14, 8.5, 3, 7, 7.5, "#b5b1a1", "#9d998b"), put(14, 0, 3, 21, 7.5, "#b5b1a1", "#9d998b"), put(0, -14, 21, 3, 7.5, "#b5b1a1", "#9d998b"), put(0, 14, 21, 3, 7.5, "#b5b1a1", "#9d998b"));
      parts.push(put(3, 0, 10, 10, 17, "#aeaa9a", "#8f8b7d"));
      break;
    case "hospital":
      parts.push(put(0, 0, 14, 30, 13, "#eceae2", "#f7f6f1"), put(12, -9, 12, 9, 10, "#e2e0d8", "#f1f0ea"), put(12, 9, 12, 9, 10, "#e2e0d8", "#f1f0ea"));
      break;
    case "farm":
      parts.push(put(-9, -11, 16, 10, 7, "#a63f34", "#6d5a50", "pitch"), put(-11, 8, 10, 8, 5, "#d8c9ae", "#8d5f4d", "pitch"), put(3, -13, 4.5, 4.5, 10, "#c9ccd0", "#e4e6e8", "round"));
      break;
    case "stadium":
    case "funfair":
      break;
  }
  return { id: n.id, mark: n.mark, x: c.x, y: c.y, h, parts };
}

/** The ground under a sight: pitches, fields and car parks. */
export function drawYards(g: Ctx, sights: Sight[]): void {
  for (const s of sights) {
    g.save();
    g.translate(s.x, s.y);
    g.rotate(s.h);
    const pad = (w: number, d: number, fill: string, r = 5) => {
      g.fillStyle = fill;
      g.beginPath();
      g.roundRect(-w / 2, -d / 2, w, d, r);
      g.fill();
    };
    if (s.mark === "stadium") {
      pad(52, 60, "#b9b6ab", 20);
      for (let i = 0; i < 7; i++) {
        g.fillStyle = i % 2 ? "#4d9a43" : "#57a84c";
        g.fillRect(-12, -21 + i * 6, 24, 6);
      }
      g.strokeStyle = "rgba(255,255,255,.85)";
      g.lineWidth = 0.4;
      g.strokeRect(-10.5, -19.5, 21, 39);
      g.beginPath();
      g.moveTo(-10.5, 0);
      g.lineTo(10.5, 0);
      g.moveTo(4.5, 0);
      g.arc(0, 0, 4.5, 0, Math.PI * 2);
      g.rect(-5.5, -19.5, 11, 5);
      g.rect(-5.5, 14.5, 11, 5);
      g.stroke();
    } else if (s.mark === "farm") {
      for (const [x, y, a] of [[10, 9, "#c9ab4e"], [10, 27, "#8a6d45"], [-16, 26, "#a8b84f"]] as const) {
        g.fillStyle = a;
        g.fillRect(x - 13, y - 8, 26, 16);
        g.strokeStyle = "rgba(60,40,20,.22)";
        g.lineWidth = 0.6;
        g.beginPath();
        for (let i = -11; i < 13; i += 2.2) {
          g.moveTo(x + i, y - 8);
          g.lineTo(x + i, y + 8);
        }
        g.stroke();
      }
    } else if (s.mark === "funfair") {
      pad(50, 52, "#cdbf92", 14);
      for (const [x, y, c] of [[-14, -15, "#d8453b"], [-15, 14, "#3b7fc4"], [12, 17, "#e2a92f"], [-3, 20, "#7a4f9a"], [-1, -20, "#3f9b72"]] as const) tent(g, x, y, 5, c);
    } else if (s.mark === "homes") pad(40, 48, "rgba(150,180,110,.45)", 14);
    else if (s.mark === "castle") {
      g.strokeStyle = "#5a9bbb";
      g.lineWidth = 5;
      g.strokeRect(-22, -22, 44, 44);
      pad(34, 34, "#a3a688", 2);
      g.fillStyle = "#8d6f4d";
      g.fillRect(-26, -2.2, 10, 4.4);
    } else pad(44, 46, s.mark === "hospital" ? "#aeb3b0" : "#a3a59f", 4);
    g.restore();
  }
}

function tent(g: Ctx, x: number, y: number, r: number, colour: string): void {
  for (let i = 0; i < 8; i++) {
    g.fillStyle = i % 2 ? "#f6f1e4" : colour;
    g.beginPath();
    g.moveTo(x, y);
    g.arc(x, y, r, (i * Math.PI) / 4, ((i + 1) * Math.PI) / 4);
    g.fill();
  }
}

export interface Lens {
  cam: Camera;
  /** Height of the eye, metres. */
  eye: number;
}
export const lensOf = (cam: Camera, width: number, height: number): Lens => ({ cam, eye: Math.max(130, (Math.max(width, height) / cam.zoom) * 0.8) });

/** Where something this high up appears. */
export function lift(l: Lens, p: Pt, high: number): Pt {
  const k = l.eye / (l.eye - high);
  return { x: l.cam.x + (p.x - l.cam.x) * k, y: l.cam.y + (p.y - l.cam.y) * k };
}

function poly(g: Ctx, pts: Pt[], fill: string): void {
  g.fillStyle = fill;
  g.beginPath();
  pts.forEach((p, i) => (i ? g.lineTo(p.x, p.y) : g.moveTo(p.x, p.y)));
  g.closePath();
  g.fill();
}

const corners = (b: Building): Pt[] => {
  const c = Math.cos(b.h);
  const s = Math.sin(b.h);
  return [[-1, -1], [1, -1], [1, 1], [-1, 1]].map(([i, k]) => ({ x: b.x + (c * i * b.w - s * k * b.d) / 2, y: b.y + (s * i * b.w + c * k * b.d) / 2 }));
};

/** Draws buildings from the edges of the screen inwards, so nearer ones cover those behind. */
export function drawBuildings(g: Ctx, list: Building[], l: Lens, view: { x0: number; y0: number; x1: number; y1: number }, snow: boolean, rise: number): void {
  const { cam } = l;
  const seen = list.filter((b) => b.x > view.x0 - 30 && b.x < view.x1 + 30 && b.y > view.y0 - 30 && b.y < view.y1 + 30).map((b) => (rise < 1 ? { ...b, tall: b.tall * rise } : b));
  const far = new Map(seen.map((b) => [b, (b.x - cam.x) ** 2 + (b.y - cam.y) ** 2]));
  seen.sort((a, b) => far.get(b)! - far.get(a)!);
  for (const b of seen) {
    if (b.roof === "round") {
      drum(g, b, l, snow);
      continue;
    }
    const base = corners(b);
    const up = base.map((p) => lift(l, p, b.tall));
    for (let i = 0; i < 4; i++) {
      const [p, q] = [base[i], base[(i + 1) % 4]];
      // Only walls that face the middle of the screen can be seen.
      const out = { x: q.y - p.y, y: p.x - q.x };
      if (out.x * (cam.x - p.x) + out.y * (cam.y - p.y) <= 0) continue;
      const sun = (out.x * -0.5 + out.y * -0.8) / Math.hypot(out.x, out.y);
      poly(g, [p, q, up[(i + 1) % 4], up[i]], b.wall);
      poly(g, [p, q, up[(i + 1) % 4], up[i]], sun > 0 ? `rgba(255,250,230,${0.12 * sun})` : `rgba(20,24,40,${0.1 - sun * 0.24})`);
      if (cam.zoom > 1.3 && b.tall > 7.5) windows(g, b, p, q, up[i], up[(i + 1) % 4], "rgba(35,50,68,.55)", 1);
    }
    const roof = snow ? "#eef1f4" : b.top;
    if (b.roof === "flat") {
      poly(g, up, roof);
      if (cam.zoom > 1.3) {
        g.strokeStyle = "rgba(0,0,0,.18)";
        g.lineWidth = 0.5;
        g.stroke();
        const v = lift(l, { x: b.x, y: b.y }, b.tall);
        g.fillStyle = "rgba(40,45,50,.3)";
        g.fillRect(v.x - 1.6, v.y - 1.2, 2.6, 2);
      }
      continue;
    }
    // A ridge along the longer side, a little higher than the eaves.
    const along = b.w >= b.d;
    const ends = along ? [mid(base[3], base[0]), mid(base[1], base[2])] : [mid(base[0], base[1]), mid(base[2], base[3])];
    const [r0, r1] = ends.map((p) => lift(l, p, b.tall + 2.6));
    const sides = along ? [[up[0], up[1], r1, r0], [up[3], up[2], r1, r0]] : [[up[1], up[2], r1, r0], [up[0], up[3], r1, r0]];
    poly(g, along ? [up[3], up[0], r0] : [up[0], up[1], r0], b.wall);
    poly(g, along ? [up[1], up[2], r1] : [up[2], up[3], r1], b.wall);
    for (const [i, side] of sides.entries()) {
      poly(g, side, roof);
      poly(g, side, i ? "rgba(0,0,0,.16)" : "rgba(255,255,255,.12)");
    }
  }
}

const mid = (a: Pt, b: Pt): Pt => ({ x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 });
const at = (a: Pt, b: Pt, t: number): Pt => ({ x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t });

/** Rows of windows on a wall. `share` is how many are lit. */
function windows(g: Ctx, b: Building, p: Pt, q: Pt, up: Pt, uq: Pt, fill: string, share: number): void {
  const wide = Math.max(2, Math.round(Math.hypot(q.x - p.x, q.y - p.y) / 3.4));
  const rows = Math.max(1, Math.round(b.tall / 3.6));
  g.fillStyle = fill;
  g.beginPath();
  for (let i = 0; i < rows; i++) {
    const [lo, hi] = [(i + 0.32) / rows, (i + 0.78) / rows];
    for (let k = 0; k < wide; k++) {
      if (share < 1 && Math.abs(Math.sin(b.roll * 931 + i * 37.7 + k * 91.3)) > share) continue;
      const [l, r] = [(k + 0.25) / wide, (k + 0.75) / wide];
      const pts = [at(at(p, q, l), at(up, uq, l), lo), at(at(p, q, r), at(up, uq, r), lo), at(at(p, q, r), at(up, uq, r), hi), at(at(p, q, l), at(up, uq, l), hi)];
      pts.forEach((o, n) => (n ? g.lineTo(o.x, o.y) : g.moveTo(o.x, o.y)));
      g.closePath();
    }
  }
  g.fill();
}

/** A round tower or a chimney. */
function drum(g: Ctx, b: Building, l: Lens, snow: boolean): void {
  const r = b.w / 2;
  const up = lift(l, b, b.tall);
  const k = l.eye / (l.eye - b.tall);
  const a = Math.atan2(up.y - b.y, up.x - b.x);
  g.fillStyle = b.wall;
  g.beginPath();
  g.arc(b.x, b.y, r, a + Math.PI / 2, a - Math.PI / 2);
  g.arc(up.x, up.y, r * k, a - Math.PI / 2, a + Math.PI / 2);
  g.closePath();
  g.fill();
  g.fillStyle = "rgba(20,24,40,.16)";
  g.fill();
  g.fillStyle = snow ? "#eef1f4" : b.top;
  g.beginPath();
  g.arc(up.x, up.y, r * k, 0, Math.PI * 2);
  g.fill();
  g.strokeStyle = b.wall;
  g.lineWidth = Math.min(0.9, r * 0.35);
  g.stroke();
}

/** Lit windows, drawn after dark. */
export function drawWindows(g: Ctx, list: Building[], l: Lens, view: { x0: number; y0: number; x1: number; y1: number }): void {
  for (const b of list) {
    if (b.roof === "round" || b.x < view.x0 - 20 || b.x > view.x1 + 20 || b.y < view.y0 - 20 || b.y > view.y1 + 20) continue;
    const base = corners(b);
    for (let i = 0; i < 4; i++) {
      const [p, q] = [base[i], base[(i + 1) % 4]];
      if ((q.y - p.y) * (l.cam.x - p.x) + (p.x - q.x) * (l.cam.y - p.y) <= 0) continue;
      windows(g, b, p, q, lift(l, p, b.tall), lift(l, q, b.tall), "rgba(255,206,120,.85)", 0.55);
    }
  }
}

/** The parts of sights that move, or that boxes cannot make. */
export function drawSights(g: Ctx, sights: Sight[], l: Lens, time: number): void {
  for (const s of sights) {
    if (s.mark === "stadium") stands(g, s, l);
    else if (s.mark === "funfair") wheel(g, s, l, time);
    else if (s.mark === "factory") {
      for (const p of s.parts.filter((o) => o.roof === "round")) {
        for (let i = 0; i < 7; i++) {
          const t = (time * 0.22 + i / 7 + p.roll) % 1;
          const v = lift(l, { x: p.x + t * 16, y: p.y - t * 7 }, p.tall + t * 9);
          g.fillStyle = `rgba(225,225,222,${0.34 * (1 - t)})`;
          g.beginPath();
          g.arc(v.x, v.y, 1.5 + t * 4.5, 0, Math.PI * 2);
          g.fill();
        }
      }
    } else if (s.mark === "hospital") {
      const v = lift(l, s, 13);
      g.save();
      g.translate(v.x, v.y);
      g.rotate(s.h);
      g.fillStyle = "#d8322a";
      g.fillRect(-1.3, -4.5, 2.6, 9);
      g.fillRect(-4.5, -1.3, 9, 2.6);
      g.restore();
    } else if (s.mark === "castle") {
      const v = lift(l, { x: s.x + Math.cos(s.h) * 3, y: s.y + Math.sin(s.h) * 3 }, 24);
      const foot = lift(l, { x: s.x + Math.cos(s.h) * 3, y: s.y + Math.sin(s.h) * 3 }, 17);
      g.strokeStyle = "#4a4236";
      g.lineWidth = 0.4;
      g.beginPath();
      g.moveTo(foot.x, foot.y);
      g.lineTo(v.x, v.y);
      g.stroke();
      const wave = Math.sin(time * 5) * 0.7;
      poly(g, [v, { x: v.x + 6, y: v.y + 1.2 + wave }, { x: v.x, y: v.y + 2.8 }], "#c2362c");
    }
  }
}

/** Four banks of seats and a crowd. */
function stands(g: Ctx, s: Sight, l: Lens): void {
  const spot = (a: number, b: number, high: number) => lift(l, { x: s.x + Math.cos(s.h) * a - Math.sin(s.h) * b, y: s.y + Math.sin(s.h) * a + Math.cos(s.h) * b }, high);
  const rim = (r: number, high: number) => Array.from({ length: 28 }, (_, i) => {
    const t = (i / 28) * Math.PI * 2;
    const squash = (v: number) => Math.sign(v) * Math.abs(v) ** 0.55;
    return spot(squash(Math.cos(t)) * (13 + r), squash(Math.sin(t)) * (22 + r), high);
  });
  const rings = [rim(1, 1), rim(5.5, 5), rim(10, 10), rim(11, 10)];
  const outer = rim(11, 0);
  const band = (a: Pt[], b: Pt[], fill: string) => {
    g.fillStyle = fill;
    g.beginPath();
    a.forEach((p, i) => (i ? g.lineTo(p.x, p.y) : g.moveTo(p.x, p.y)));
    g.closePath();
    [...b].reverse().forEach((p, i) => (i ? g.lineTo(p.x, p.y) : g.moveTo(p.x, p.y)));
    g.closePath();
    g.fill();
  };
  for (let i = 0; i < 28; i++) {
    const n = (i + 1) % 28;
    const out = { x: outer[i].x + outer[n].x - 2 * s.x, y: outer[i].y + outer[n].y - 2 * s.y };
    if (out.x * (l.cam.x - outer[i].x) + out.y * (l.cam.y - outer[i].y) > 0) poly(g, [outer[i], outer[n], rings[3][n], rings[3][i]], i % 4 ? "#dfe1e2" : "#b9303a");
  }
  band(rings[1], rings[0], "#b9303a");
  band(rings[2], rings[1], "#9d2530");
  band(rings[3], rings[2], "#eceef0");
  if (l.cam.zoom < 1.8) return;
  for (let i = 0; i < 28; i++) {
    for (let k = 0; k < 3; k++) {
      const p = at(rings[0][i], rings[2][i], 0.2 + k * 0.27);
      g.fillStyle = ["#f4d9b8", "#ffffff", "#f3c31b", "#2f3a4a"][(i * 7 + k * 5) % 4];
      g.fillRect(p.x - 0.45, p.y - 0.45, 0.9, 0.9);
    }
  }
}

function wheel(g: Ctx, s: Sight, l: Lens, time: number): void {
  // Standing on its edge, so from above it is a line of cars that comes and goes.
  const c = Math.cos(s.h + 0.5);
  const n = Math.sin(s.h + 0.5);
  const spot = (a: number, high: number, side = 0) => lift(l, { x: s.x + 8 * Math.cos(s.h) + c * a - n * side, y: s.y + 8 * Math.sin(s.h) + n * a + c * side }, high);
  const hub = spot(0, 14);
  g.strokeStyle = "#e9e6dc";
  g.lineWidth = 0.7;
  g.beginPath();
  for (const [a, side] of [[-6, -3], [6, -3], [-6, 3], [6, 3]]) {
    const f = spot(a, 0, side);
    g.moveTo(f.x, f.y);
    g.lineTo(hub.x, hub.y);
  }
  const cars = Array.from({ length: 10 }, (_, i) => {
    const t = time * 0.35 + (i * Math.PI) / 5;
    return spot(Math.cos(t) * 12, 14 + Math.sin(t) * 12);
  });
  cars.forEach((p, i) => {
    g.moveTo(hub.x, hub.y);
    g.lineTo(p.x, p.y);
    const q = cars[(i + 1) % 10];
    g.lineTo(q.x, q.y);
  });
  g.stroke();
  cars.forEach((p, i) => {
    g.fillStyle = ["#d8453b", "#e2a92f", "#3b7fc4", "#3f9b72", "#7a4f9a"][i % 5];
    g.beginPath();
    g.arc(p.x, p.y, 1.5, 0, Math.PI * 2);
    g.fill();
  });
}
