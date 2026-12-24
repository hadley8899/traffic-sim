/** Cows, a UFO, a tornado, a meteor and something with very big feet. */
import type { Act, Cargo } from "../sim/mischief";
import type { Simulation } from "../sim/simulation";
import { drawFlying } from "./cars";
import { lift, type Lens } from "./city";

type Ctx = CanvasRenderingContext2D;

const oval = (g: Ctx, x: number, y: number, a: number, b: number, fill: string, turn = 0): void => {
  g.fillStyle = fill;
  g.beginPath();
  g.ellipse(x, y, a, b, turn, 0, Math.PI * 2);
  g.fill();
};

/** What stays on the ground, under the cars. */
export function drawCraters(g: Ctx, sim: Simulation): void {
  for (const a of sim.mischief.acts) {
    if (a.kind === "meteor" && a.half) {
      const fade = Math.min(1, (27.6 - a.t) / 2);
      if (fade <= 0) continue;
      g.globalAlpha = fade;
      oval(g, a.x, a.y, 9.5, 8.8, "rgba(40,30,22,.5)");
      oval(g, a.x, a.y, 7, 6.5, "#3b2f28");
      oval(g, a.x + 0.8, a.y + 0.8, 5, 4.6, "#241c18");
      for (let i = 0; i < 11; i++) {
        const t = i * 2.4;
        oval(g, a.x + Math.cos(t) * (8 + (i % 4) * 1.7), a.y + Math.sin(t) * (8 + (i % 3) * 2), 0.5 + (i % 3) * 0.3, 0.5 + (i % 2) * 0.3, "#4a3d35");
      }
      // Cones round the edge while it is being mended.
      if (a.t > 6) {
        for (let i = 0; i < 9; i++) {
          const x = a.x + Math.cos((i * Math.PI * 2) / 9) * 10;
          const y = a.y + Math.sin((i * Math.PI * 2) / 9) * 10;
          g.fillStyle = "#ef5a1a";
          g.fillRect(x - 0.6, y - 0.6, 1.2, 1.2);
          oval(g, x, y, 0.35, 0.35, "#fff");
        }
      }
      g.globalAlpha = 1;
    }
    if (a.kind === "rex") {
      // Footprints behind it.
      for (let i = 1; i < 9; i++) {
        const back = i * 5 + ((a.t * 9) % 5);
        const side = (Math.floor((a.t * 9) / 5) - i) % 2 ? 3.6 : -3.6;
        oval(g, a.x - Math.cos(a.h) * back - Math.sin(a.h) * side, a.y - Math.sin(a.h) * back + Math.cos(a.h) * side, 2.6, 1.9, `rgba(40,35,25,${0.32 * (1 - i / 9)})`, a.h);
      }
    }
  }
}

/** Animals on the road, level with the cars. */
export function drawHerds(g: Ctx, sim: Simulation, time: number): void {
  for (const a of sim.mischief.acts) {
    if (a.kind !== "cows") continue;
    const c = Math.cos(a.h);
    const s = Math.sin(a.h);
    a.herd.forEach((cow, i) => {
      // Come and go by fading in at the verge.
      const fade = Math.min(1, Math.max(0, Math.min((cow.across + a.half + 19) / 3, (a.half + 16 - cow.across) / 3)));
      if (fade <= 0) return;
      g.save();
      g.globalAlpha = fade;
      g.translate(a.x + c * cow.along - s * cow.across, a.y + s * cow.along + c * cow.across);
      g.rotate(a.h + Math.PI / 2 + Math.sin(time * 2 + i) * 0.08);
      g.scale(1.45, 1.45);
      const step = Math.sin(time * 6 + i * 2) * 0.25;
      oval(g, 0.2, 0.25, 1.4, 0.8, "rgba(10,14,10,.28)");
      g.fillStyle = "#2b2320";
      for (const [x, y] of [[0.8, -0.55], [0.8, 0.4], [-0.9, -0.55], [-0.9, 0.4]]) g.fillRect(x + (y > 0 ? step : -step) - 0.12, y, 0.25, 0.18);
      oval(g, 0, 0, 1.35, 0.68, i % 3 ? "#f7f3ea" : "#8a5a3a");
      oval(g, -0.45, -0.2, 0.42, 0.28, i % 3 ? "#2b2320" : "#f7f3ea");
      oval(g, 0.45, 0.28, 0.34, 0.22, i % 3 ? "#2b2320" : "#f7f3ea");
      oval(g, 1.55, Math.sin(time * 3 + i) * 0.08, 0.48, 0.33, i % 3 ? "#f7f3ea" : "#8a5a3a");
      oval(g, 1.9, Math.sin(time * 3 + i) * 0.08, 0.2, 0.25, "#e6a7a0");
      g.restore();
    });
  }
}

/** Everything above the rooftops. */
export function drawSkies(g: Ctx, sim: Simulation, l: Lens, time: number): void {
  for (const a of sim.mischief.acts) {
    for (const c of a.cargo) oval(g, c.x, c.y, 2.4, 1.6, "rgba(10,14,20,.25)", c.h);
    if (a.kind === "ufo") ufo(g, a, l, time);
    else if (a.kind === "tornado") tornado(g, a, l, time);
    else {
      if (a.kind === "meteor") meteor(g, a, l);
      if (a.kind === "rex") rex(g, a, l);
      for (const c of a.cargo) airborne(g, c, l);
    }
  }
}

function airborne(g: Ctx, c: Cargo, l: Lens): void {
  const p = lift(l, c, c.high);
  drawFlying(g, c.car, p.x, p.y, c.h, 1 + c.high / 26);
}

function ufo(g: Ctx, a: Act, l: Lens, time: number): void {
  const come = Math.min(1, a.t / 2);
  const go = a.t > 11 && !a.cargo.length ? Math.min(1, (a.t - 11) / 3) : 0;
  const high = 26 + (1 - come) * 90 + go * go * 160;
  const p = lift(l, a, Math.min(high, l.eye * 0.8));
  const fade = Math.min(come * 1.5, 1) * (1 - go);
  if (fade <= 0) return;
  g.save();
  g.globalAlpha = fade;
  oval(g, a.x + 3, a.y + 4, 9, 7, "rgba(10,20,14,.25)");
  if (a.t > 1.8 && (a.t < 5 || a.cargo.length)) {
    const wide = 5.5 + Math.sin(time * 9) * 0.4;
    g.fillStyle = "rgba(170,255,190,.32)";
    g.beginPath();
    g.moveTo(p.x - 2.5, p.y);
    g.lineTo(a.x - wide, a.y);
    g.arc(a.x, a.y, wide, Math.PI, 0, true);
    g.lineTo(p.x + 2.5, p.y);
    g.fill();
    oval(g, a.x, a.y, wide, wide, "rgba(190,255,205,.4)");
  }
  for (const c of a.cargo) airborne(g, c, l);
  g.translate(p.x, p.y);
  g.rotate(Math.sin(time * 2) * 0.12);
  oval(g, 0, 0, 9.5, 9.5, "#7c8894");
  oval(g, -0.8, -0.8, 8.2, 8.2, "#aab6c0");
  oval(g, 0, 0, 4.4, 4.4, "#47606b");
  oval(g, -0.7, -0.8, 3.4, 3.3, "#86d7c4");
  oval(g, -1.5, -1.8, 1.1, 0.8, "rgba(255,255,255,.75)", -0.6);
  for (let i = 0; i < 10; i++) {
    const t = (i * Math.PI) / 5 + time * 1.5;
    oval(g, Math.cos(t) * 6.9, Math.sin(t) * 6.9, 0.7, 0.7, (i + Math.floor(time * 6)) % 3 ? "#ffe27a" : "#ff5a7a");
  }
  g.restore();
}

function tornado(g: Ctx, a: Act, l: Lens, time: number): void {
  const fade = Math.min(1, a.t / 1.5, Math.max(0, (24 - a.t) / 2.5));
  for (let i = 0; i < 16; i++) {
    const t = time * 5 + i * 1.9;
    const r = 5 + (i % 5) * 1.5;
    oval(g, a.x + Math.cos(t) * r, a.y + Math.sin(t) * r, 1.5 + (i % 3), 1.2 + (i % 3), `rgba(140,122,98,${0.24 * fade})`);
  }
  let k = 0;
  const cars = [...a.cargo].sort((p, q) => p.high - q.high);
  // Narrow and dark at the ground, wide and pale at the top, and leaning so it reads as a funnel from above.
  for (let i = 0; i < 22; i++) {
    const high = i * 1.8;
    while (cars[k] && cars[k].high < high) airborne(g, cars[k++], l);
    const sway = Math.sin(time * 2.4 + i * 0.3) * i * 0.16;
    const p = lift(l, { x: a.x + sway + i * 0.35, y: a.y - i * 1.25 }, high);
    const r = 1.1 + (i / 21) ** 1.5 * 11;
    oval(g, p.x, p.y, r, r * 0.55, `rgba(${70 + i * 5},${72 + i * 5},${82 + i * 5},${0.55 * fade})`);
    g.strokeStyle = `rgba(235,235,230,${0.38 * fade})`;
    g.lineWidth = 0.7;
    g.beginPath();
    g.ellipse(p.x, p.y, r, r * 0.55, 0, time * 7 + i, time * 7 + i + 2.4);
    g.stroke();
  }
  for (; k < cars.length; k++) airborne(g, cars[k], l);
}

function meteor(g: Ctx, a: Act, l: Lens): void {
  if (a.t < 1.6) {
    const t = a.t / 1.6;
    const high = (1 - t) * 120;
    const p = lift(l, { x: a.x + (1 - t) * 130, y: a.y - (1 - t) * 90 }, Math.min(high, l.eye * 0.7));
    oval(g, a.x, a.y, 3 + t * 5, 3 + t * 5, `rgba(20,10,10,${0.15 + t * 0.35})`);
    const trail = g.createLinearGradient(p.x, p.y, p.x + 60, p.y - 42);
    trail.addColorStop(0, "rgba(255,190,70,.95)");
    trail.addColorStop(1, "rgba(255,90,30,0)");
    g.fillStyle = trail;
    g.beginPath();
    g.moveTo(p.x - 2.6, p.y - 3.4);
    g.lineTo(p.x + 60, p.y - 42);
    g.lineTo(p.x + 3, p.y + 3.4);
    g.fill();
    oval(g, p.x, p.y, 4.4, 4.4, "#ff9a2e");
    oval(g, p.x, p.y, 3.1, 3.1, "#5a3a2c");
    return;
  }
  const since = a.t - 1.6;
  if (since < 1.1) {
    const t = since / 1.1;
    g.strokeStyle = `rgba(255,240,210,${0.8 * (1 - t)})`;
    g.lineWidth = 5 * (1 - t) + 0.3;
    g.beginPath();
    g.arc(a.x, a.y, 6 + t * 42, 0, Math.PI * 2);
    g.stroke();
    oval(g, a.x, a.y, 9 + t * 8, 9 + t * 8, `rgba(255,170,60,${0.7 * (1 - t)})`);
  }
  if (since < 9) {
    for (let i = 0; i < 9; i++) {
      const t = (since * 0.35 + i / 9) % 1;
      const p = lift(l, { x: a.x + Math.sin(i * 4 + t * 3) * 3 + t * 6, y: a.y - t * 4 }, t * 26);
      oval(g, p.x, p.y, 2 + t * 5, 2 + t * 5, `rgba(70,62,58,${0.3 * (1 - t) * Math.min(1, 9 - since)})`);
    }
  }
}

const BIG = 2;

function rex(g: Ctx, a: Act, l: Lens): void {
  const fade = Math.min(1, a.t, 80 - a.t);
  const walk = a.t * 3.6;
  const at = (ahead: number, side: number, high: number) => lift(l, big(ahead, side), high * BIG);
  const big = (ahead: number, side: number) => ({ x: a.x + (Math.cos(a.h) * ahead - Math.sin(a.h) * side) * BIG, y: a.y + (Math.sin(a.h) * ahead + Math.cos(a.h) * side) * BIG });
  const blob = (ahead: number, side: number, high: number, long: number, wide: number, fill: string) => {
    const p = at(ahead, side, high);
    const k = (l.eye * BIG) / (l.eye - high * BIG);
    oval(g, p.x, p.y, long * k, wide * k, fill, a.h);
  };
  g.save();
  g.globalAlpha = fade;
  oval(g, a.x + 5, a.y + 6, 22, 8, "rgba(10,20,10,.3)", a.h);
  const sway = Math.sin(walk) * 0.9;
  for (const s of [-1, 1]) {
    const step = Math.sin(walk + (s > 0 ? Math.PI : 0)) * 3;
    blob(step, s * 2.1, 0.5, 2, 1.2, "#3f6b34");
    blob(step * 0.5, s * 2, 4, 2.1, 1.3, "#4b7d3d");
  }
  for (let i = 7; i > 0; i--) blob(-2.5 - i * 1.6, -sway * i * 0.28, 7 - i * 0.35, 1.7, 2.1 - i * 0.24, "#548a43");
  blob(0, 0, 8, 4.6, 3, "#5f9a4c");
  blob(0.4, 0, 9.6, 3.4, 1.9, "#74b05d");
  for (let i = -3; i < 4; i++) blob(i * 1.05, 0, 10.4, 0.4, 0.75, "#3f6b34");
  for (const s of [-1, 1]) blob(3.6, s * 2, 7.5, 1, 0.35, "#4b7d3d");
  blob(4.6, sway * 0.5, 10.5, 2.2, 1.7, "#5f9a4c");
  const jaw = a.t % 5 < 1.2 ? 0.7 : 0;
  blob(8.4, sway, 11, 2.7, 1.45 + jaw * 0.3, jaw ? "#a3303a" : "#4b7d3d");
  blob(7.7 - jaw, sway, 12, 2.6, 1.7, "#6aa655");
  for (const s of [-1, 1]) {
    blob(7.1 - jaw, sway + s * 1.15, 12.6, 0.42, 0.42, "#ffe27a");
    blob(7.3 - jaw, sway + s * 1.2, 12.8, 0.18, 0.2, "#1a1a14");
  }
  g.restore();
}

const month = new Date();
/** For a few days in December, somebody flies over now and then. */
export const festive = month.getMonth() === 11 && month.getDate() <= 26;

export function drawSleigh(g: Ctx, w: number, h: number, time: number): void {
  const t = (time % 75) / 9;
  if (t > 1) return;
  const lead = -200 + t * (w + 500);
  const y = (x: number) => h * 0.3 - Math.sin((x / w) * Math.PI) * h * 0.12 + Math.sin(x * 0.03) * 6;
  g.fillStyle = "rgba(255,236,170,.9)";
  for (let i = 0; i < 26; i++) {
    const x = lead - 170 - i * 11;
    oval(g, x, y(x) + ((i * 37) % 17) - 6, 1.6, 1.6, `rgba(255,236,170,${0.9 * (1 - i / 26)})`);
  }
  g.strokeStyle = "#5a3a22";
  g.lineWidth = 1.5;
  g.beginPath();
  g.moveTo(lead - 128, y(lead - 128) - 2);
  g.lineTo(lead + 6, y(lead) - 2);
  g.stroke();
  for (let i = 0; i < 4; i++) {
    const x = lead - i * 30;
    const v = y(x);
    const kick = Math.sin(time * 12 + i) * 4;
    g.beginPath();
    g.moveTo(x - 7, v);
    g.lineTo(x - 11 + kick, v + 10);
    g.moveTo(x + 6, v);
    g.lineTo(x + 10 - kick, v + 10);
    g.moveTo(x + 11, v - 9);
    g.lineTo(x + 9, v - 17);
    g.moveTo(x + 12, v - 9);
    g.lineTo(x + 16, v - 16);
    g.stroke();
    oval(g, x, v - 1, 9, 4, "#8a5a36");
    oval(g, x + 11, v - 7, 4, 3, "#8a5a36");
    if (!i) oval(g, x + 15, v - 6.5, 1.8, 1.8, "#ff3b30");
  }
  const x = lead - 142;
  const v = y(x);
  g.fillStyle = "#b3262e";
  g.beginPath();
  g.moveTo(x - 20, v - 12);
  g.quadraticCurveTo(x - 20, v + 8, x, v + 8);
  g.quadraticCurveTo(x + 17, v + 8, x + 18, v - 4);
  g.lineTo(x - 8, v - 2);
  g.fill();
  oval(g, x - 11, v - 9, 9, 8, "#6b4a2c");
  oval(g, x + 4, v - 7, 6, 7, "#d8322a");
  oval(g, x + 5, v - 16, 4, 4, "#f3cfae");
  oval(g, x + 7, v - 13, 3.5, 3, "#fff");
  oval(g, x + 3, v - 20, 4, 2.6, "#d8322a");
}
