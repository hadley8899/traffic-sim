/** Plays each challenge with an answer that is known to work, so that three stars are always possible. */
import { expect, it } from "vitest";
import { Rules } from "../app/play";
import { buildNetwork } from "../net/network";
import { DT, Simulation } from "../sim/simulation";
import { CHALLENGES, TRIAL } from "./challenges";
import { addRoad, nodeAt } from "./edit";
import { STAMPS } from "./stamps";
import type { MapDoc, NodeDoc, RoadTypeId } from "./types";

const P = (x: number, y: number) => ({ x, y });
const road = (m: MapDoc, type: RoadTypeId, x0: number, y0: number, x1: number, y1: number, more: { bridge?: boolean; c?: { x: number; y: number } } = {}) => addRoad(m, { type, from: P(x0, y0), to: P(x1, y1), ...more });
const at = (m: MapDoc, x: number, y: number, change: Partial<NodeDoc> = {}) => Object.assign(nodeAt(m, P(x, y)), change);

const ANSWERS: Record<string, (m: MapDoc) => void> = {
  four: (m) => at(m, 0, 0, { control: "roundabout" }),
  squeeze: (m) => road(m, "carriageway", -60, 0, 480, 0),
  school: (m) => road(m, "street", -280, 0, 280, 0, { c: P(0, -150) }),
  level: (m) => {
    at(m, -150, 0);
    at(m, 150, 0);
    road(m, "avenue", -150, 0, 150, 0, { bridge: true });
  },
  bridge: (m) => {
    road(m, "street", -160, -150, 160, -150);
    road(m, "street", -160, 150, 160, 150);
  },
  match: (m) => {
    road(m, "street", -150, 140, 0, 140);
    road(m, "street", 0, 140, 150, 140);
    for (const x of [-150, 150]) at(m, x, 0, { control: "roundabout" });
  },
  monday: (m) => {
    road(m, "avenue", -190, -160, 110, -170);
    road(m, "avenue", -190, -160, -190, -20);
    at(m, 110, -170, { control: "roundabout" });
    at(m, -190, -160, { control: "roundabout" });
  },
  flyover: (m) => {
    const s = STAMPS.find((o) => o.id === "interchange")!;
    road(m, "dual", 0, -105, 0, 105, { bridge: true });
    for (const r of s.roads) if (r.type === "slip") addRoad(m, r);
    for (const n of s.nodes) at(m, n.p.x, n.p.y, n.change);
  },
};

it.concurrent.each(CHALLENGES.map((c) => [c.name, c] as const))("%s can be won, and not by doing nothing", (_, c) => {
  const rules = new Rules(c);
  const stars = (m: MapDoc) => {
    expect(rules.broken(m)).toBe("");
    expect(rules.notReady(m)).toBe("");
    const sim = new Simulation(buildNetwork(m), TRIAL.seed);
    for (let i = 0; i < TRIAL.warm / DT; i++) sim.step();
    let sum = 0;
    let n = 0;
    for (let i = Math.round(TRIAL.length / DT) - 1; i >= 0; i--) {
      sim.step();
      if (i % 30 === 0) {
        sum += sim.stats().flow;
        n++;
      }
    }
    return rules.stars(Math.round(sum / n));
  };
  expect(stars(c.make())).toBe(0);
  const m = c.make();
  ANSWERS[c.id](m);
  rules.tidy(m);
  expect(stars(m)).toBe(3);
});
