import { describe, expect, it } from "vitest";
import { addRoad, nodeAt } from "../model/edit";
import { PRESETS, surprise } from "../model/presets";
import { emptyMap, type MapDoc } from "../model/types";
import { buildNetwork } from "../net/network";
import { DT, Simulation } from "./simulation";
import { advice, jams, why } from "./why";

const P = (x: number, y: number) => ({ x, y });
const start = (m: MapDoc, seconds: number, seed = 3, demand = 1) => {
  const sim = new Simulation(buildNetwork(m), seed);
  sim.demand = demand;
  for (let i = 0; i < seconds / DT; i++) sim.step();
  return sim;
};

describe("Why is it stuck?", () => {
  it("blames the junction two streets away, not the one the car is at", () => {
    const m = emptyMap();
    addRoad(m, { from: P(-400, 0), to: P(300, 0), type: "street" });
    addRoad(m, { from: P(-60, -200), to: P(-60, 200), type: "street" });
    addRoad(m, { from: P(60, -200), to: P(60, 200), type: "avenue" });
    const lights = nodeAt(m, P(60, 0));
    Object.assign(lights, { control: "signals", green: 5, solo: true, smart: false });
    const far = m.nodes.find((n) => n.x === -400)!;
    far.inflow = 30;
    for (const n of m.nodes) if (n.x === -60 && n.y) n.inflow = 0;
    const sim = start(m, 200);
    const waiting = sim.cars.filter((c) => c.link.from === far.id && c.v < 1);
    expect(waiting.length).toBeGreaterThan(3);
    const blamed = waiting.map((c) => why(sim, c).culprit.junction?.node.id);
    expect(blamed.filter((id) => id === lights.id).length).toBeGreaterThan(waiting.length / 2);
    const [worst] = jams(sim);
    expect(worst.junction?.node.id).toBe(lights.id);
    expect(advice(worst).tip).toContain("One road at a time");
  });

  it("finds a breakdown at the front of a queue", () => {
    const m = emptyMap();
    addRoad(m, { from: P(-300, 0), to: P(300, 0), type: "street" });
    const sim = start(m, 30);
    const c = sim.cars.find((o) => o.s > 150 && o.s < 400)!;
    c.broken = sim.time + 500;
    for (let i = 0; i < 60 / DT; i++) sim.step();
    const [jam] = jams(sim);
    expect(jam.cause).toBe("broken");
    expect(jam.head).toBe(c);
    expect(jam.cars.length).toBeGreaterThan(3);
  });

  it("always comes to an end, and explains most of the queues on busy maps", () => {
    for (const m of [...PRESETS.filter((p) => p.id !== "blank").map((p) => p.make()), ...[1, 2, 3, 4].map(surprise)]) {
      const sim = start(m, 150, 5, 1.6);
      const slow = sim.cars.filter((c) => c.v < 1.5);
      const all = jams(sim);
      const told = all.reduce((n, j) => n + j.cars.length, 0);
      expect(told).toBeLessThanOrEqual(slow.length);
      if (slow.length > 20) expect(told / slow.length, m.name).toBeGreaterThan(0.75);
      for (const j of all) expect(advice(j).what.length).toBeGreaterThan(5);
    }
  });
});
