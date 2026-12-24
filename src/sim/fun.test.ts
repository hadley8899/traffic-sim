import { describe, expect, it } from "vitest";
import { PRESETS } from "../model/presets";
import { buildNetwork } from "../net/network";
import type { Trouble } from "./mischief";
import { DT, Simulation } from "./simulation";
import { Taxi } from "./taxi";

const make = (name: string, seed = 1, warm = 60): Simulation => {
  const sim = new Simulation(buildNetwork(PRESETS.find((p) => p.name === name)!.make()), seed);
  run(sim, warm);
  return sim;
};
const run = (sim: Simulation, seconds: number): void => {
  for (let i = 0; i < seconds / DT; i++) sim.step();
};

describe("chaos", () => {
  it("holds traffic up with cows, then lets it go", () => {
    const sim = make("Crossroads");
    expect(sim.mischief.add("cows", { x: 120, y: 0 }, sim)).toBe(true);
    let held = 0;
    for (let i = 0; i < 60 / DT && sim.mischief.acts.length; i++) {
      sim.step();
      const [a] = sim.mischief.acts;
      const crossing = a?.herd.some((c) => Math.abs(c.across) < a.half - 1);
      if (!crossing) continue;
      if (sim.cars.some((c) => c.v < 0.5 && Math.abs(sim.poseOf(c, 0).x - 120) < 40)) held++;
      for (const c of sim.cars) {
        const p = sim.poseOf(c, c.spec.length / 2);
        for (const cow of a.herd) if (Math.abs(cow.across) < a.half - 1) expect(Math.hypot(p.x - (a.x + Math.cos(a.h) * cow.along - Math.sin(a.h) * cow.across), p.y - (a.y + Math.sin(a.h) * cow.along + Math.cos(a.h) * cow.across))).toBeGreaterThan(1);
      }
    }
    expect(held).toBeGreaterThan(30);
    expect(sim.mischief.acts.length).toBe(0);
    const before = sim.arrived;
    run(sim, 60);
    expect(sim.arrived - before).toBeGreaterThan(20);
  });

  for (const kind of ["ufo", "tornado", "meteor", "rex"] as Trouble[]) {
    it(`survives a ${kind}, and every car taken comes back`, () => {
      const sim = make("Riverside", 3);
      let taken = 0;
      const ids = new Set<number>();
      sim.mischief.add(kind, { x: 40, y: 0 }, sim);
      for (let i = 0; i < 110 / DT && sim.mischief.acts.length; i++) {
        sim.step();
        for (const c of sim.mischief.acts[0]?.cargo ?? []) if (!ids.has(c.car.id)) {
          ids.add(c.car.id);
          taken++;
        }
      }
      expect(sim.mischief.acts.length).toBe(0);
      if (kind !== "rex") expect(taken).toBeGreaterThan(0);
      expect(sim.lost).toBeLessThan(4);
      const before = sim.arrived;
      run(sim, 90);
      expect(sim.arrived - before).toBeGreaterThan(30);
    });
  }

  it("copes with the roads changing in the middle of it", () => {
    const sim = make("Riverside", 5);
    for (const kind of ["cows", "ufo", "tornado", "meteor", "rex"] as Trouble[]) sim.mischief.add(kind, { x: 0, y: 40 }, sim);
    for (let i = 0; i < 8; i++) {
      run(sim, 3);
      sim.setNetwork(buildNetwork(structuredClone(sim.net.doc)));
    }
    run(sim, 100);
    expect(sim.mischief.acts.length).toBe(0);
  });
});

describe("taxi", () => {
  it("finds passengers, takes them where they want to go and gets paid", () => {
    const sim = make("Cloverleaf");
    const car = Taxi.pick(sim)!;
    sim.drive(car);
    const w = sim.wheel!;
    w.again = true;
    const taxi = new Taxi(sim, car);
    let aboard = 0;
    for (let i = 0; i < 500 / DT; i++) {
      const way = taxi.way()!;
      w.go = car.v < 16 ? 1 : 0;
      if (taxi.there || (way.turn === "stop" && way.until < (car.v * car.v) / 6 + 4)) w.go = -1;
      sim.step();
      const what = taxi.step();
      if (what === "aboard") aboard++;
      if (what === "over") break;
    }
    expect(aboard).toBeGreaterThan(1);
    expect(taxi.fares).toBeGreaterThan(1);
    expect(taxi.money).toBeGreaterThan(20);
  });

  it("does not start where there is no way back", () => {
    const sim = make("Rush hour merge");
    const car = Taxi.pick(sim)!;
    sim.drive(car);
    expect(new Taxi(sim, car).fare).toBeNull();
  });
});
