/** People at pedestrian crossings. */
import type { Junction } from "../net/network";

const PACE = 1.4;

export function stepWalk(j: Junction, dt: number, busy: number, random: () => number): void {
  const w = j.walk!;
  w.timer += dt;
  w.due -= dt * busy;
  if (w.due <= 0) {
    w.due = 3 + random() * 9;
    const n = random() < 0.3 ? 2 : 1;
    for (let i = 0; i < n && w.people.length < 24; i++)
      w.people.push({ p: 0, way: random() < 0.5 ? 1 : -1, off: random() * 2.4 - 1.2, tone: Math.floor(random() * 6), go: w.stage === "walking" && w.timer < 3 });
  }
  if (w.stage === "open") {
    j.shut = false;
    if (w.timer > 14 && w.people.length) set(j, "stopping");
  } else if (w.stage === "stopping") {
    j.shut = true;
    if (w.timer > 2.5 && j.turns.every((t) => !t.cars.length && !t.tails.length)) {
      set(j, "walking");
      for (const p of w.people) p.go = true;
    }
  } else {
    for (const p of w.people) if (p.go) p.p += (PACE * (0.85 + (p.tone % 3) * 0.12) * dt) / w.width;
    w.people = w.people.filter((p) => p.p < 1);
    if (!w.people.some((p) => p.go)) set(j, "open");
  }
}

function set(j: Junction, stage: "open" | "stopping" | "walking"): void {
  j.walk!.stage = stage;
  j.walk!.timer = 0;
}
