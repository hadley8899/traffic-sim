import { describe, expect, it } from "vitest";
import { price } from "../model/cost";
import { addRoad, moveNode, nodeAt, removeRoad, splitRoad } from "../model/edit";
import { makeRandom } from "../model/geometry";
import { PRESETS, surprise } from "../model/presets";
import { fromLink, readMap, toLink } from "../model/storage";
import { emptyMap, type LineKind, type MapDoc } from "../model/types";
import { buildNetwork } from "../net/network";
import { DT, Simulation } from "./simulation";
import { checkLine } from "./transit";

const P = (x: number, y: number) => ({ x, y });
const run = (sim: Simulation, seconds: number) => {
  for (let i = 0; i < seconds / DT; i++) sim.step();
};
/** A long street with a crossroads in the middle. */
function town(): MapDoc {
  const m = emptyMap();
  addRoad(m, { from: P(-300, 0), to: P(300, 0), type: "street" });
  addRoad(m, { from: P(0, -200), to: P(0, 200), type: "street" });
  return m;
}
const end = (m: MapDoc, x: number, y: number) => m.nodes.find((n) => Math.hypot(n.x - x, n.y - y) < 1)!;
function line(m: MapDoc, from: [number, number], to: [number, number], stops: [number, number][] = [], kind: LineKind = "bus", every = 45) {
  const e = (p: [number, number]) => ({ x: p[0], y: p[1], at: end(m, ...p).id });
  const doc = { id: m.next++, kind, every, stops: [e(from), ...stops.map(([x, y]) => P(x, y)), e(to)] };
  (m.lines ??= []).push(doc);
  return doc;
}

describe("Buses and trams", () => {
  it.each(["bus", "tram"] as LineKind[])("a %s carries people there and back, and stops on the way", (kind) => {
    const m = town();
    for (const n of m.nodes) if (Math.abs(n.x) > 250) Object.assign(n, { inflow: 12, pull: 4 });
    line(m, [-300, 0], [300, 0], [[-120, 0], [150, 0]], kind);
    const sim = new Simulation(buildNetwork(m), 3);
    const [l] = sim.transit.lines;
    expect(l.problem).toBe("");
    expect(l.ways.map((w) => w!.calls.length)).toEqual([2, 2]);
    let stopped = 0;
    const seen = new Set<boolean>();
    for (let i = 0; i < 400 / DT; i++) {
      sim.step();
      for (const c of sim.cars) if (c.run) {
        seen.add(c.run.back);
        if (c.run.until) {
          stopped++;
          expect(c.v).toBeLessThan(0.5);
          expect(c.seg.lane).toBe(0);
        }
      }
    }
    expect(seen.size).toBe(2);
    expect(stopped).toBeGreaterThan(300);
    expect(l.carried).toBeGreaterThan(15);
    expect(sim.lost).toBe(0);
  });

  it("gets more people through a road that is full", () => {
    const trips = (bus: boolean) => {
      const m = town();
      for (const n of m.nodes) Object.assign(n, Math.abs(n.x) > 250 ? { inflow: 28, pull: 4 } : { inflow: 2 });
      if (bus) line(m, [-300, 0], [300, 0], [], "tram", 40);
      return [1, 2, 3].reduce((sum, seed) => {
        const sim = new Simulation(buildNetwork(m), seed);
        run(sim, 400);
        return sum + sim.arrived;
      }, 0);
    };
    expect(trips(true)).toBeGreaterThan(trips(false) * 1.15);
  });

  it("serves road ends within a walk of a stop", () => {
    const m = town();
    addRoad(m, { from: P(120, 0), to: P(120, 90), type: "street" });
    line(m, [-300, 0], [300, 0], [[150, 0]]);
    const { transit } = new Simulation(buildNetwork(m), 1);
    expect(transit.joins(end(m, -300, 0).id, end(m, 120, 90).id)).toBe(true);
    expect(transit.joins(end(m, -300, 0).id, end(m, 0, -200).id)).toBe(false);
  });

  it("only runs one way along a one-way street, and says when it cannot run at all", () => {
    const m = emptyMap();
    addRoad(m, { from: P(-200, 0), to: P(200, 0), type: "oneway" });
    line(m, [-200, 0], [200, 0], [[0, 0]]);
    const sim = new Simulation(buildNetwork(m), 1);
    expect(sim.transit.lines[0].ways.map(Boolean)).toEqual([true, false]);
    expect(checkLine(sim.net, [{ ...P(200, 0), at: end(m, 200, 0).id }, { ...P(-200, 0), at: end(m, -200, 0).id }])).toBe("");
    addRoad(m, { from: P(-200, 300), to: P(200, 300), type: "street" });
    const net = buildNetwork(m);
    expect(checkLine(net, [{ ...P(-200, 0), at: end(m, -200, 0).id }, { ...P(200, 300), at: end(m, 200, 300).id }])).toContain("no way");
  });

  it("keeps going while the map changes under it", () => {
    const m = surprise(12);
    const gates = new Simulation(buildNetwork(m), 1).net.gates.filter((g) => g.enter && g.exit);
    const far = gates.reduce((a, b) => (Math.hypot(b.node.x - gates[0].node.x, b.node.y - gates[0].node.y) > Math.hypot(a.node.x - gates[0].node.x, a.node.y - gates[0].node.y) ? b : a));
    line(m, [gates[0].node.x, gates[0].node.y], [far.node.x, far.node.y], [], "bus", 25);
    line(m, [far.node.x, far.node.y], [gates[1].node.x, gates[1].node.y], [], "tram", 40);
    const sim = new Simulation(buildNetwork(m), 1);
    const r = makeRandom(4);
    for (let k = 0; k < 25; k++) {
      run(sim, 12);
      const roads = m.roads.filter((o) => o.type !== "rail");
      const road = roads[Math.floor(r() * roads.length)];
      if (k % 5 === 4) removeRoad(m, road.id);
      else if (k % 2) splitRoad(m, road, 40);
      else {
        const n = m.nodes[Math.floor(r() * m.nodes.length)];
        moveNode(m, n.id, P(n.x + r() * 10, n.y + r() * 10));
      }
      sim.setNetwork(buildNetwork(m));
      for (const c of sim.cars) if (c.run) expect(c.run.way.path.every((l) => sim.net.links.includes(l))).toBe(true);
    }
    m.lines = [];
    sim.setNetwork(buildNetwork(m));
    run(sim, 60);
    expect(sim.cars.every((c) => !c.run)).toBe(true);
  });

  it("does not lock a busy town up", () => {
    for (const p of PRESETS.filter((o) => ["town", "millbrook", "grid"].includes(o.id))) {
      const m = p.make();
      const { net } = new Simulation(buildNetwork(m), 1);
      const ends = net.gates.filter((g) => g.enter && g.exit).map((g) => g.node);
      for (let i = 0; i + 1 < Math.min(ends.length, 6); i += 2) line(m, [ends[i].x, ends[i].y], [ends[i + 1].x, ends[i + 1].y], [], i % 4 ? "tram" : "bus", 40);
      const sim = new Simulation(buildNetwork(m), 2);
      for (const l of sim.transit.lines) expect(l.problem, p.name).toBe("");
      run(sim, 600);
      const before = sim.arrived;
      run(sim, 120);
      expect(sim.arrived - before, p.name).toBeGreaterThan(50);
      expect(sim.transit.lines.some((l) => l.carried > 10), p.name).toBe(true);
    }
  });

  it("is saved, shared and paid for", async () => {
    const m = town();
    const doc = line(m, [-300, 0], [300, 0], [[-120, 0]], "tram", 60);
    expect(readMap(JSON.parse(JSON.stringify(m)))!.lines).toEqual([doc]);
    expect((await fromLink(await toLink(m)))!.lines).toEqual([doc]);
    expect(readMap({ ...m, lines: [{ ...doc, stops: [] }, { ...doc, kind: "boat" }, 7] })!.lines).toBeUndefined();
    const at = { road: 1, bridge: 1, junction: 1, line: 1 };
    expect(price(m, at)).toBeGreaterThan(price({ ...m, lines: [] }, at) + 200);
    nodeAt(m, P(0, 0));
  });
});
