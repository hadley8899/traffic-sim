/** Things that once went wrong. */
import { expect, it } from "vitest";
import { addRoad, nodeAt } from "../model/edit";
import { PRESETS } from "../model/presets";
import { readMap } from "../model/storage";
import { emptyMap, type RoadTypeId } from "../model/types";
import { buildNetwork } from "../net/network";
import { Boom, today } from "./boom";
import { DT, Simulation } from "./simulation";

const P = (x: number, y: number) => ({ x, y });
const run = (sim: Simulation, seconds: number) => {
  for (let i = 0; i < seconds / DT; i++) sim.step();
};
const preset = (id: string) => PRESETS.find((p) => p.id === id)!.make();

it("keeps a level crossing shut for the train, even where people cross too", () => {
  const m = emptyMap();
  addRoad(m, { from: P(-200, 0), to: P(200, 0), type: "avenue" });
  nodeAt(m, P(0, 0)).crossing = true;
  addRoad(m, { from: P(0, -300), to: P(0, 300), type: "rail" });
  for (const n of m.nodes) if (Math.abs(n.y) > 200) n.trains = 120;
  const sim = new Simulation(buildNetwork(m), 3);
  let seen = 0;
  for (let i = 0; i < 300 / DT; i++) {
    sim.step();
    for (const t of sim.trains.list) {
      const [x] = t.track.crossings;
      const at = t.back ? t.track.path.length - x.s : x.s;
      if (t.s < at || t.s - t.carriages * 20 > at) continue;
      seen++;
      expect(x.junction.shut).toBe(true);
    }
  }
  expect(seen).toBeGreaterThan(100);
});

it.each([["street", 30], ["motorway", 70], ["motorway", 30]] as [RoadTypeId, number][])("counts next to no delay on an empty %s at %i", (type, mph) => {
  const m = emptyMap();
  addRoad(m, { from: P(-1000, 0), to: P(1000, 0), type });
  m.roads[0].mph = mph;
  for (const n of m.nodes) n.inflow = 1.5;
  const sim = new Simulation(buildNetwork(m), 2);
  run(sim, 900);
  expect(sim.stats().delay).toBeLessThan(5);
});

it("remembers an 80 mph limit", () => {
  const m = emptyMap();
  addRoad(m, { from: P(0, 0), to: P(200, 0), type: "motorway" });
  m.roads[0].mph = 80;
  expect(readMap(JSON.parse(JSON.stringify(m)))!.roads[0].mph).toBe(80);
});

it("keeps the weather when a town is picked up again", () => {
  const b = new Boom(5);
  const m = b.begin();
  b.sky = "snow";
  const sim = new Simulation(buildNetwork(m), 1);
  Boom.load(JSON.parse(JSON.stringify(b.save())), m)!.dress(sim);
  expect(sim.weather).toBe("snow");
});

it("starts again from nothing, the same way every time", () => {
  const sim = new Simulation(buildNetwork(preset("crossroads")), 1);
  const go = () => {
    sim.reset(4);
    run(sim, 60);
    return [sim.arrived, sim.cars.length, sim.cars[0].s];
  };
  run(sim, 60);
  sim.mischief.add("tornado", P(0, 0), sim);
  run(sim, 8);
  const first = go();
  expect(sim.mischief.acts).toEqual([]);
  expect(go()).toEqual(first);
});

it("lifts every car in a crater", () => {
  for (let seed = 1; seed <= 12; seed++) {
    const sim = new Simulation(buildNetwork(preset("crossroads")), seed);
    sim.demand = 2;
    run(sim, 90);
    sim.mischief.add("meteor", P(-25, 0), sim);
    const [a] = sim.mischief.acts;
    while (!a.half) sim.step();
    for (const c of sim.cars) {
      const p = sim.poseOf(c, c.spec.length / 2);
      expect(Math.hypot(p.x - a.x, p.y - a.y)).toBeGreaterThan(6.5);
    }
  }
});

it("sends everybody the same people in the town of the day, whatever they build", () => {
  const turnUp = (more: boolean) => {
    const m = preset("crossroads");
    if (more) addRoad(m, { from: P(60, 60), to: P(-60, 60), type: "street" });
    const sim = new Simulation(buildNetwork(m), 9, true);
    const ends = sim.gates.slice(0, 4).map((g) => g.gate.node.id);
    const came: number[] = ends.map(() => 0);
    let last = sim.gates.map((g) => g.due);
    for (let i = 0; i < 60 / DT; i++) {
      sim.step();
      ends.forEach((id, k) => {
        const g = sim.gates.find((o) => o.gate.node.id === id)!;
        if (g.due > last[k]) came[k]++;
        last[k] = g.due;
      });
    }
    return came;
  };
  expect(turnUp(true)).toEqual(turnUp(false));
});

it("changes the town of the day at midnight in London", () => {
  expect(today(new Date("2026-07-01T22:59:00Z"))).toBe("2026-07-01");
  expect(today(new Date("2026-07-01T23:01:00Z"))).toBe("2026-07-02");
});
