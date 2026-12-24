import { describe, expect, it } from "vitest";
import { addRoad, nodeOf, roadPath, roadsAt } from "../model/edit";
import { GOALS, has, opened, STARTS, TOWNS, upNext, type HeadStart, type TownKind } from "../model/town";
import type { MapDoc } from "../model/types";
import { buildNetwork } from "../net/network";
import { Boom, PERKS, seedOf } from "./boom";
import { DT, Simulation } from "./simulation";

/** Joins every place that is cut off to the nearest road, as a lazy player would. */
function join(b: Boom, m: MapDoc): boolean {
  let done = false;
  for (const p of b.places) {
    const stub = roadsAt(m, p.id)[0];
    const end = nodeOf(m, stub.a === p.id ? stub.b : stub.a);
    if (roadsAt(m, end.id).length > 1) continue;
    let best = { x: 0, y: 0, d: Infinity };
    for (const r of m.roads) {
      if (r === stub || r.type === "rail" || r.bridge) continue;
      const path = roadPath(m, r);
      for (let s = 0; s <= path.length; s += 4) {
        const q = path.at(s);
        const d = Math.hypot(q.x - end.x, q.y - end.y);
        if (d < best.d && b.places.every((o) => Math.hypot(nodeOf(m, o.id).x - q.x, nodeOf(m, o.id).y - q.y) > 24)) best = { x: q.x, y: q.y, d };
      }
    }
    addRoad(m, { from: { x: end.x, y: end.y }, to: best, type: "street", banks: true });
    done = true;
  }
  return done;
}

function play(seed: number, build: boolean, weeks: number, kind?: TownKind, start?: HeadStart): { b: Boom; m: MapDoc; arrived: number } {
  const b = new Boom(seed, "", kind, start);
  const m = b.begin();
  if (b.offer.length) b.take(b.offer[0], new Simulation(buildNetwork(m), seed), m);
  if (build) join(b, m);
  const sim = new Simulation(buildNetwork(m), seed);
  b.dress(sim);
  let next = 0;
  while (!b.over && b.week < weeks && b.time < 1000) {
    if (build && b.time > next) {
      next = b.time + 5;
      if (join(b, m)) {
        b.settleUp(m);
        b.tidy(m);
        sim.setNetwork(buildNetwork(m));
      }
    }
    sim.step();
    if (b.step(sim, m)) sim.setNetwork(buildNetwork(m));
    if (b.offer.length) b.take(b.offer[0], sim, m);
  }
  return { b, m, arrived: sim.arrived };
}

describe("Boom Town", () => {
  it("starts with two places joined and one waiting, on any seed", () => {
    for (let seed = 0; seed < 60; seed++) {
      const m = new Boom(seed).begin();
      const net = buildNetwork(m);
      expect(net.gates.length).toBeGreaterThanOrEqual(3);
      expect(m.nodes.filter((n) => n.mark).length).toBe(3);
    }
  });

  it("gives everyone the same town on the same day", () => {
    const seed = seedOf("2026-12-24");
    expect(new Boom(seed).begin()).toEqual(new Boom(seed).begin());
    expect(new Boom(seedOf("2026-12-25")).begin()).not.toEqual(new Boom(seed).begin());
  });

  it("ends if nobody builds anything, and names who gave up", () => {
    const { b } = play(3, false, 10);
    expect(b.over).toBe(b.places[2].name);
    expect(b.week).toBeLessThan(4);
  });

  it("goes on for longer when the roads are joined up, and pays for every trip", () => {
    const { b } = play(3, true, 6);
    expect(b.over).toBe("");
    expect(b.places.length).toBeGreaterThan(5);
    expect(b.trips).toBeGreaterThan(20);
  });

  it("charges for roads, gives the money back, and refuses what cannot be paid for", () => {
    const b = new Boom(1);
    const m = b.begin();
    const before = structuredClone(m);
    addRoad(m, { from: { x: -400, y: 300 }, to: { x: -300, y: 300 }, type: "street" });
    expect(b.broken(m, before.nodes)).toBe("");
    b.settleUp(m);
    expect(b.money).toBeLessThan(500);
    b.settleUp(before);
    expect(b.money).toBe(500);
    addRoad(before, { from: { x: -1400, y: 400 }, to: { x: 1400, y: 400 }, type: "motorway" });
    expect(b.broken(before, m.nodes)).toMatch(/short/);
  });

  it("keeps every place on the map and where it was", () => {
    const b = new Boom(1);
    const m = b.begin();
    const moved = structuredClone(m);
    nodeOf(moved, b.places[0].id).x += 30;
    expect(b.broken(moved, m.nodes)).toMatch(/stay where/);
    const gone = structuredClone(m);
    gone.roads = gone.roads.filter((r) => r.a !== b.places[0].id && r.b !== b.places[0].id);
    expect(b.broken(gone, m.nodes)).toMatch(/keep its road/);
  });

  it("can be saved and picked up again, and turns down nonsense", () => {
    const { b, m } = play(3, true, 3);
    const back = Boom.load(JSON.parse(JSON.stringify(b.save())), m)!;
    expect(back.save()).toEqual(b.save());
    expect(back.balance(m)).toBe(Math.round(b.money));
    for (const bad of [null, {}, "x", { ...b.save(), places: [{}] }, { ...b.save(), perks: ["nope"] }, { ...b.save(), week: "2" }]) expect(Boom.load(bad, m)).toBeNull();
  });

  it("can be played in every kind of town, with every head start", () => {
    for (const [i, { id }] of TOWNS.entries()) {
      const { b, m } = play(i + 3, true, 5, id, STARTS[i].id);
      expect(b.over, id).toBe("");
      expect(b.trips, id).toBeGreaterThan(15);
      const back = Boom.load(JSON.parse(JSON.stringify(b.save())), m)!;
      expect([back.kind, back.start, back.goals]).toEqual([id, STARTS[i].id, b.goals]);
    }
    for (let seed = 0; seed < 40; seed++) {
      const b = new Boom(seed, "", "river");
      const m = b.begin();
      expect(m.rivers!.length).toBe(2);
      // The first job has to be one that can be paid for.
      join(b, m);
      expect(b.balance(m), `seed ${seed}`).toBeGreaterThan(0);
    }
  });

  it("sets one goal of each worth, and gives each out once", () => {
    const { b, m } = play(3, true, 3);
    expect(b.goals.map((id) => GOALS.find((g) => g.id === id)!.worth)).toEqual([1, 2, 3]);
    b.goals = GOALS.map((g) => g.id);
    b.done = [];
    b.met = [];
    Object.assign(b, { trips: 1200, week: 12, money: 2000, rides: 300, diary: Array(12).fill(0.1) });
    const sim = new Simulation(buildNetwork(m), 1);
    b.dress(sim);
    for (let i = 0; i < 40; i++) b.step(sim, m);
    const all = GOALS.map((g) => g.id).filter((id) => id !== "rounds2");
    expect(b.met.map((g) => g.id).sort()).toEqual([...all].sort());
    expect(b.done.length).toBe(all.length);
  });

  it("keeps the town of the day plain", () => {
    const b = new Boom(1, "2026-12-24", "river", "savings");
    expect([b.kind, b.start, b.goals]).toEqual(["market", "", []]);
  });

  it("opens things up as points come in", () => {
    expect(opened(0, 3)).toEqual(["Two rivers", "Savings"]);
    expect(opened(3, 3)).toEqual([]);
    expect(upNext(3)!.name).toBe("A friend on the council");
    expect(upNext(99)).toBeNull();
    expect(has(TOWNS, "winter", 8)).toBe(false);
    expect(has(TOWNS, "winter", 9)).toBe(true);
  });

  it("offers three different perks and applies them", () => {
    const { b, m } = play(3, true, 2);
    const sim = new Simulation(buildNetwork(m), 1);
    b.offer = ["buses", "grant", "tolls"];
    const { money, fare } = b;
    b.take("grant", sim, m);
    expect(b.money).toBe(money + 600);
    b.offer = ["tolls"];
    b.take("tolls", sim, m);
    expect(b.fare).toBeGreaterThan(fare);
    b.offer = ["buses"];
    b.take("buses", sim, m);
    expect(sim.demand).toBeLessThan(1);
    b.take("tea", sim, m);
    expect(b.has("tea")).toBe(0);
    expect(new Set(PERKS.map((p) => p.id)).size).toBe(PERKS.length);
    expect(DT).toBeCloseTo(1 / 30);
  });
});
