/** Towns that used to lock solid. Queues are fine, but nobody should ever wait for good. */
import { expect, it } from "vitest";
import { surprise } from "../model/presets";
import { buildNetwork } from "../net/network";
import { DT, Simulation } from "./simulation";

const MINUTES = 14;
/** Seconds. The longest fair wait on a side road that nobody has fixed is about four minutes. */
const TOO_LONG = 330;

it.each([18, 29, 31, 33, 36, 45, 49, 57])("made-up town %i keeps moving", (id) => {
  const sim = new Simulation(buildNetwork(surprise(id)), 7);
  sim.emergencies = true;
  const still = new Map<number, number>();
  let worst = 0;
  for (let i = 0; i < (MINUTES * 60) / DT; i++) {
    sim.step();
    if (i % 30) continue;
    for (const c of sim.cars) {
      still.set(c.id, c.v < 0.2 ? (still.get(c.id) ?? 0) + 1 : 0);
      worst = Math.max(worst, still.get(c.id)!);
    }
  }
  expect(worst).toBeLessThan(TOO_LONG);
  expect(sim.stats().perMinute).toBeGreaterThan(15);
  expect(sim.lost).toBe(0);
});
