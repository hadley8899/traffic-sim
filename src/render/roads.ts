/** Draws the ground and roads. This only runs when the map or the view changes, not on every frame. */
import { offsetPts, Path, toLeft, turnPts, type Pt } from "../model/geometry";
import { LANE } from "../model/types";
import type { Arm, Junction, Network, RoadShape } from "../net/network";
import type { Scenery } from "./scenery";

export const COLOURS = {
  grass: "#7fa35c",
  fields: ["#83a75e", "#7b9f5a"],
  verge: "#93b06c",
  kerb: "#c9c7bd",
  path: "#b9b6aa",
  road: "#4b4f57",
  fast: "#454950",
  paint: "#f1efe6",
  island: "#87aa62",
};

type Ctx = CanvasRenderingContext2D;

/** What the ground looks like where a road runs off the map. */
let edge = "127,163,92";
export const setSnow = (snow: boolean): void => {
  edge = snow ? "200,216,191" : "127,163,92";
};

function trace(g: Ctx, pts: Pt[], move = true): void {
  pts.forEach((p, i) => (i === 0 && move ? g.moveTo(p.x, p.y) : g.lineTo(p.x, p.y)));
}

function ribbon(g: Ctx, centre: Pt[], half: number): void {
  g.beginPath();
  trace(g, offsetPts(centre, half));
  trace(g, offsetPts(centre, -half).reverse(), false);
  g.closePath();
}

function outline(g: Ctx, j: Junction): void {
  g.beginPath();
  j.outline.forEach((o, i) => {
    if (i === 0) g.moveTo(o.p.x, o.p.y);
    else if (o.c) g.quadraticCurveTo(o.c.x, o.c.y, o.p.x, o.p.y);
    else g.lineTo(o.p.x, o.p.y);
  });
  g.closePath();
}

const paved = (s: { type: { mph: number } }): boolean => s.type.mph < 50;

/** Ground, fields, houses and trees. */
export function drawGround(g: Ctx, scene: Scenery, view: { x0: number; y0: number; x1: number; y1: number }): void {
  g.fillStyle = COLOURS.grass;
  g.fillRect(view.x0, view.y0, view.x1 - view.x0, view.y1 - view.y0);
  for (const f of scene.fields) {
    g.fillStyle = COLOURS.fields[f.tone];
    g.beginPath();
    g.ellipse(f.x, f.y, f.r, f.r * 0.7, f.r, 0, Math.PI * 2);
    g.fill();
  }
}

const ROOFS = ["#b4614a", "#a5563f", "#8d5f4d", "#6d7178", "#7d6a58", "#94503d", "#5f666f"];
const LEAVES = ["#4f7f3c", "#5b8b42", "#46743a", "#699748"];

export function drawScenery(g: Ctx, scene: Scenery, view: { x0: number; y0: number; x1: number; y1: number }, zoom: number): void {
  const seen = (p: Pt, r: number) => p.x + r > view.x0 && p.x - r < view.x1 && p.y + r > view.y0 && p.y - r < view.y1;
  for (const h of scene.houses) {
    if (!seen(h, 14)) continue;
    g.save();
    g.translate(h.x, h.y);
    g.rotate(h.h);
    g.fillStyle = "rgba(20,30,15,.28)";
    g.fillRect(-h.w / 2 + 1.4, -h.d / 2 + 1.6, h.w, h.d);
    const roof = ROOFS[h.roof % ROOFS.length];
    g.fillStyle = roof;
    g.fillRect(-h.w / 2, -h.d / 2, h.w, h.d);
    g.fillStyle = "rgba(255,255,255,.13)";
    g.fillRect(-h.w / 2, -h.d / 2, h.w, h.d / 2);
    g.fillStyle = "rgba(0,0,0,.2)";
    g.fillRect(-h.w / 2, -0.15, h.w, 0.3);
    if (zoom > 1.5) {
      g.fillStyle = "#d9d3c5";
      g.fillRect(h.w * 0.22, -h.d * 0.3, 1.2, 1.2);
    }
    g.restore();
  }
  // Shadows first, so no tree's shadow falls on another's leaves.
  g.fillStyle = "rgba(20,35,15,.25)";
  g.beginPath();
  for (const t of scene.trees) {
    if (!seen(t, 7)) continue;
    g.moveTo(t.x + t.r * 1.45, t.y + t.r * 0.5);
    g.arc(t.x + t.r * 0.45, t.y + t.r * 0.5, t.r, 0, Math.PI * 2);
  }
  g.fill();
  for (let tone = 0; tone < 4; tone++) {
    g.fillStyle = LEAVES[tone];
    g.beginPath();
    for (const t of scene.trees) {
      if (t.tone !== tone || !seen(t, 7)) continue;
      g.moveTo(t.x + t.r, t.y);
      g.arc(t.x, t.y, t.r, 0, Math.PI * 2);
    }
    g.fill();
  }
  if (zoom > 1.2) {
    g.fillStyle = "rgba(255,255,220,.13)";
    g.beginPath();
    for (const t of scene.trees) {
      if (!seen(t, 7)) continue;
      g.moveTo(t.x - t.r * 0.25 + t.r * 0.5, t.y - t.r * 0.25);
      g.arc(t.x - t.r * 0.25, t.y - t.r * 0.25, t.r * 0.5, 0, Math.PI * 2);
    }
    g.fill();
  }
}

/** All the roads on one level: 0 for the ground, 1 for bridges. */
export function drawRoads(g: Ctx, net: Network, bridge: boolean): void {
  const roads = net.roads.filter((r) => !!r.road.bridge === bridge && r.centre.length > 1);
  const junctions = [...net.junctions.values()].filter((j) => j.bridge === bridge && j.arms.length > 1);
  g.lineJoin = "round";
  g.lineCap = "butt";

  if (bridge) {
    g.save();
    g.translate(2.5, 3);
    g.fillStyle = "rgba(15,20,15,.3)";
    for (const r of roads) {
      ribbon(g, r.centre, r.half + 1.2);
      g.fill();
    }
    g.restore();
  }
  // Verges and pavements underneath, then all the tarmac, so joins never show.
  for (const pass of [0, 1] as const) {
    for (const r of roads) {
      const edge = bridge ? 1.2 : paved(r) ? 2.6 : 2.2;
      g.fillStyle = bridge ? "#d3d1c8" : paved(r) ? (pass ? COLOURS.kerb : COLOURS.path) : COLOURS.verge;
      ribbon(g, r.centre, r.half + (pass ? (paved(r) ? 0.35 : 0) : edge));
      g.fill();
    }
    for (const j of junctions) {
      const pave = j.arms.some((a) => paved(a));
      g.fillStyle = g.strokeStyle = bridge ? "#d3d1c8" : pave ? (pass ? COLOURS.kerb : COLOURS.path) : COLOURS.verge;
      const wide = pass ? (pave ? 0.35 : 0) : bridge ? 1.2 : pave ? 2.6 : 2.2;
      if (j.ring) {
        g.beginPath();
        g.arc(j.node.x, j.node.y, j.ring.outer + wide, 0, Math.PI * 2);
        g.fill();
      }
      shape(g, j);
      g.fill();
      if (wide) {
        g.lineWidth = wide * 2;
        g.stroke();
      }
    }
  }
  for (const r of roads) {
    g.fillStyle = r.type.mph >= 60 ? COLOURS.fast : COLOURS.road;
    ribbon(g, r.centre, r.half);
    g.fill();
  }
  for (const j of junctions) {
    g.fillStyle = g.strokeStyle = j.arms.every((a) => a.type.mph >= 50) ? COLOURS.fast : COLOURS.road;
    shape(g, j);
    g.fill();
    g.lineWidth = 0.4;
    g.stroke();
    if (j.ring) {
      g.beginPath();
      g.arc(j.node.x, j.node.y, j.ring.outer, 0, Math.PI * 2);
      g.fill();
    }
  }
  for (const r of roads) roadPaint(g, r);
  for (const j of junctions) {
    if (j.ring) ringPaint(g, j);
    else junctionPaint(g, j);
    for (const a of j.arms) armPaint(g, j, a);
  }
  for (const j of net.junctions.values()) {
    if (j.arms.length === 1 && !!j.arms[0].road.bridge === bridge) fade(g, j.arms[0]);
  }
}

/** The tarmac of a junction. For a roundabout this is the flared mouths; the circle is drawn on top. */
function shape(g: Ctx, j: Junction): void {
  if (!j.ring) return outline(g, j);
  g.beginPath();
  for (const a of j.arms) {
    const m = a.mouth;
    const l = toLeft(m, m.h, a.half);
    const r = toLeft(m, m.h, -a.half);
    const inward = { x: Math.cos(m.h), y: Math.sin(m.h) };
    const flare = Math.min(a.half + 5, j.ring.outer * 0.8);
    const depth = j.ring.outer + 7 - Math.sqrt(Math.max(0, j.ring.outer ** 2 - flare ** 2)) + 0.6;
    const fl = toLeft({ x: m.x + inward.x * depth, y: m.y + inward.y * depth }, m.h, flare);
    const fr = toLeft({ x: m.x + inward.x * depth, y: m.y + inward.y * depth }, m.h, -flare);
    g.moveTo(r.x, r.y);
    g.lineTo(l.x, l.y);
    g.quadraticCurveTo(l.x + inward.x * depth * 0.75, l.y + inward.y * depth * 0.75, fl.x, fl.y);
    g.lineTo(fr.x, fr.y);
    g.quadraticCurveTo(r.x + inward.x * depth * 0.75, r.y + inward.y * depth * 0.75, r.x, r.y);
    g.closePath();
  }
}

function line(g: Ctx, pts: Pt[], width: number, dash: number[] = [], colour = COLOURS.paint): void {
  g.strokeStyle = colour;
  g.lineWidth = width;
  g.setLineDash(dash);
  g.beginPath();
  trace(g, pts);
  g.stroke();
  g.setLineDash([]);
}

function roadPaint(g: Ctx, r: RoadShape): void {
  const { type, centre, half } = r;
  const fast = type.mph >= 50;
  const dash = fast ? [3, 9] : [3, 5];
  const at = (d: number) => offsetPts(centre, d);
  if (type.median) {
    const w = type.median / 2;
    ribbon(g, centre, w);
    g.fillStyle = COLOURS.kerb;
    g.fill();
    ribbon(g, centre, w - 0.35);
    g.fillStyle = COLOURS.island;
    g.fill();
    if (type.id === "motorway") line(g, centre, 0.35, [], "#b8bcc0");
    line(g, at(w + 0.35), 0.18);
    line(g, at(-w - 0.35), 0.18);
  } else if (type.back) {
    line(g, centre, 0.16, type.fwd > 1 ? [6, 3] : [4, 4]);
  }
  if (fast) {
    line(g, at(half - 0.8), 0.18);
    line(g, at(-half + 0.8), 0.18);
  }
  const lanes = (base: number, n: number, sign: number) => {
    for (let i = 1; i < n; i++) line(g, at(sign * (base + i * LANE)), 0.13, dash);
  };
  if (type.back) {
    lanes(type.median / 2, type.fwd, 1);
    lanes(type.median / 2, type.back, -1);
  } else {
    lanes((-type.fwd * LANE) / 2, type.fwd, 1);
  }
  // Arrows on one-way roads, so you can see which way they run.
  if (!type.back) {
    const path = new Path(centre);
    for (let d = 26; d < path.length - 12; d += 70)
      for (let i = 0; i < type.fwd; i++) {
        const p = path.at(d);
        arrow(g, toLeft(p, p.h, ((type.fwd - 1) / 2 - i) * LANE), p.h, ["ahead"]);
      }
  }
  if (r.road.closed) {
    const path = new Path(centre);
    for (const d of [Math.min(8, path.length / 2), Math.max(path.length - 8, path.length / 2)]) {
      const p = path.at(d);
      const l = toLeft(p, p.h, half - 0.4);
      const q = toLeft(p, p.h, -half + 0.4);
      line(g, [l, q], 1.1, [], "#f4f1ea");
      line(g, [l, q], 1.1, [1.4, 1.4], "#d8432f");
    }
  }
}

type Way = "left" | "ahead" | "right";

function arrow(g: Ctx, p: Pt, h: number, ways: Way[]): void {
  g.save();
  g.translate(p.x, p.y);
  g.rotate(h);
  g.fillStyle = g.strokeStyle = "rgba(241,239,230,.85)";
  g.lineWidth = 0.22;
  g.beginPath();
  g.moveTo(-2.2, 0);
  g.lineTo(ways.includes("ahead") ? 1.2 : 0.3, 0);
  g.stroke();
  if (ways.includes("ahead")) {
    g.beginPath();
    g.moveTo(2.4, 0);
    g.lineTo(1, -0.5);
    g.lineTo(1, 0.5);
    g.fill();
  }
  for (const side of [ways.includes("left") ? -1 : 0, ways.includes("right") ? 1 : 0]) {
    if (!side) continue;
    g.beginPath();
    g.moveTo(-0.9, 0);
    g.quadraticCurveTo(0.3, 0, 0.3, side * 0.7);
    g.stroke();
    g.beginPath();
    g.moveTo(0.3, side * 1.5);
    g.lineTo(-0.2, side * 0.6);
    g.lineTo(0.8, side * 0.6);
    g.fill();
  }
  g.restore();
}

/** Stop lines, give-way lines and lane arrows where a road meets a junction. */
function armPaint(g: Ctx, j: Junction, a: Arm): void {
  if (!a.in || j.control === "none") return;
  const n = a.in.lanes.length;
  const m = a.mouth;
  const inner = a.type.back ? a.type.median / 2 : (-n * LANE) / 2;
  const l = (d: number, back: number) => toLeft({ x: m.x - Math.cos(m.h) * back, y: m.y - Math.sin(m.h) * back }, m.h, d);
  const from = inner + 0.2;
  const to = inner + n * LANE - 0.1;
  if (j.control === "signals") line(g, [l(from, 0.3), l(to, 0.3)], 0.45);
  else if (j.ring || !a.major) {
    // A slip road that has its own lane, or joins at speed, has no line to stop at.
    if (a.peel) return;
    line(g, [l(from, 0.2), l(to, 0.2)], 0.22, [0.7, 0.4]);
    if (!j.ring) {
      line(g, [l(from, 0.65), l(to, 0.65)], 0.22, [0.7, 0.4]);
      const p = l((from + to) / 2, 5.5);
      g.save();
      g.translate(p.x, p.y);
      g.rotate(m.h);
      g.strokeStyle = COLOURS.paint;
      g.lineWidth = 0.22;
      g.beginPath();
      g.moveTo(-1.8, 0);
      g.lineTo(1.4, -0.75);
      g.lineTo(1.4, 0.75);
      g.closePath();
      g.stroke();
      g.restore();
    }
  }
  if (n < 2 || a.in.len < 30) return;
  for (const lane of a.in.lanes) {
    const ways = new Set<Way>();
    for (const t of lane.outs) {
      if (j.ring) ways.add("ahead");
      else ways.add(t.bend < -0.45 ? "left" : t.bend > 0.45 ? "right" : "ahead");
    }
    if (!ways.size) continue;
    for (const back of a.in.len > 70 ? [9, 34] : [9]) arrow(g, lane.path.at(lane.len - back), lane.path.at(lane.len - back).h, [...ways]);
  }
}

function junctionPaint(g: Ctx, j: Junction): void {
  // Through lanes keep their lines where nothing crosses them.
  if (j.control === "signals") return;
  const wide = j.arms.filter((a) => a.type.id === "motorway");
  if (wide.length === 2) {
    // Nobody crosses a motorway, so its central strip carries on.
    const [a, b] = wide;
    const pts = turnPts(a.mouth, { ...b.mouth, h: b.mouth.h + Math.PI });
    const w = a.type.median / 2;
    ribbon(g, pts, w);
    g.fillStyle = COLOURS.kerb;
    g.fill();
    ribbon(g, pts, w - 0.35);
    g.fillStyle = COLOURS.island;
    g.fill();
    line(g, pts, 0.35, [], "#b8bcc0");
    line(g, offsetPts(pts, w + 0.35), 0.18);
    line(g, offsetPts(pts, -w - 0.35), 0.18);
  }
  for (const t of j.turns) {
    if (Math.abs(t.bend) > 0.5) continue;
    const two = j.arms.length === 2;
    const link = t.from!.link;
    if (!link || t.lane) continue;
    const next = j.turns.find((o) => o !== t && o.from!.link === link && o.from!.lane === t.from!.lane + 1 && o.to!.link === t.to!.link && o.to!.lane === t.to!.lane + 1);
    if (next) line(g, offsetPts(t.path.pts, -LANE / 2), 0.13, link.type.mph >= 50 ? [3, 9] : [3, 5]);
    if (two && t.from!.lane === link.lanes.length - 1 && link.type.back) {
      if (link.dir === 0 && !link.type.median) line(g, offsetPts(t.path.pts, -LANE / 2), 0.16, [4, 4]);
      if (link.type.median) line(g, offsetPts(t.path.pts, -LANE / 2 - 0.35), 0.18);
    }
    if (t.from!.lane === 0 && link.type.mph >= 50 && t.to!.link!.type.mph >= 50 && (two || !j.arms.some((a) => a.peel && wrapSide(t.path, a) > 0))) line(g, offsetPts(t.path.pts, LANE / 2 + 0.4), 0.18);
  }
}

/** Which side of a path a road joins from: positive for the left. */
function wrapSide(p: Path, a: Arm): number {
  const m = p.at(p.length / 2);
  return (a.mouth.x - m.x) * Math.sin(m.h) - (a.mouth.y - m.y) * Math.cos(m.h);
}

function ringPaint(g: Ctx, j: Junction): void {
  const { x, y } = j.node;
  const ring = j.ring!;
  if (ring.lanes > 1) {
    g.strokeStyle = COLOURS.paint;
    g.lineWidth = 0.13;
    g.setLineDash([2, 3]);
    g.beginPath();
    g.arc(x, y, ring.r - LANE / 2, 0, Math.PI * 2);
    g.stroke();
    g.setLineDash([]);
  }
  const inner = Math.max(1.5, ring.inner);
  const disc = (r: number, fill: string) => {
    g.fillStyle = fill;
    g.beginPath();
    g.arc(x, y, r, 0, Math.PI * 2);
    g.fill();
  };
  disc(inner, COLOURS.kerb);
  if (inner > 4) disc(inner - 0.5, "#a99c8b");
  disc(inner > 4 ? inner - 1.8 : inner - 0.4, COLOURS.island);
  if (inner > 6) {
    const n = Math.round(inner / 2.2);
    for (let i = 0; i < n; i++) {
      const a = (i * Math.PI * 2) / n;
      const r = inner * 0.5;
      g.fillStyle = "rgba(20,35,15,.25)";
      g.beginPath();
      g.arc(x + Math.cos(a) * r + 0.7, y + Math.sin(a) * r + 0.8, 1.7, 0, Math.PI * 2);
      g.fill();
      g.fillStyle = LEAVES[i % 4];
      g.beginPath();
      g.arc(x + Math.cos(a) * r, y + Math.sin(a) * r, 1.7, 0, Math.PI * 2);
      g.fill();
    }
  }
  // Splitter islands between the ways in and out.
  for (const a of j.arms) {
    if (!a.type.back) continue;
    const m = a.mouth;
    const w = Math.max(0.7, a.type.median / 2);
    const tip = { x: m.x + Math.cos(m.h) * 5.4, y: m.y + Math.sin(m.h) * 5.4 };
    const l = toLeft(tip, m.h, w + 0.9);
    const r = toLeft(tip, m.h, -w - 0.9);
    const back = { x: m.x - Math.cos(m.h) * 9, y: m.y - Math.sin(m.h) * 9 };
    g.fillStyle = COLOURS.kerb;
    g.beginPath();
    if (a.type.median) {
      const bl = toLeft(m, m.h, w);
      const br = toLeft(m, m.h, -w);
      g.moveTo(bl.x, bl.y);
      g.lineTo(l.x, l.y);
      g.lineTo(r.x, r.y);
      g.lineTo(br.x, br.y);
    } else {
      g.moveTo(back.x, back.y);
      g.lineTo(l.x, l.y);
      g.lineTo(r.x, r.y);
    }
    g.closePath();
    g.fill();
  }
}

/** Roads run off into the distance at the edge of the map. */
function fade(g: Ctx, a: Arm): void {
  const m = a.mouth;
  // The mouth points off the map, so step back onto the road first.
  const end = { x: m.x - Math.cos(m.h) * 16, y: m.y - Math.sin(m.h) * 16 };
  const back = { x: end.x + Math.cos(m.h) * 26, y: end.y + Math.sin(m.h) * 26 };
  const grad = g.createLinearGradient(end.x, end.y, back.x, back.y);
  grad.addColorStop(0, `rgba(${edge},0)`);
  grad.addColorStop(0.55, `rgb(${edge})`);
  grad.addColorStop(1, `rgb(${edge})`);
  const w = a.half + 4;
  g.fillStyle = grad;
  g.beginPath();
  const pts = [toLeft(end, m.h, w), toLeft(end, m.h, -w), toLeft(back, m.h, -w), toLeft(back, m.h, w)];
  trace(g, pts);
  g.closePath();
  g.fill();
}
