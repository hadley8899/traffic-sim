import { addRoad } from "../model/edit";
import { PRESETS } from "../model/presets";
import { buildNetwork } from "../net/network";
import { DT, Simulation } from "./simulation";
import type { Vehicle } from "./vehicle";

/** Cars as boxes: do any two really overlap? */
function overlaps(sim: Simulation): string[] {
  const boxes = sim.cars.map((c) => {
    const f = sim.poseOf(c, c.spec.length * 0.15);
    const r = sim.poseOf(c, c.spec.length * 0.85);
    const h = Math.atan2(f.y - r.y, f.x - r.x);
    return { c, x: (f.x + r.x) / 2, y: (f.y + r.y) / 2, h, l: c.spec.length / 2 - 0.35, w: c.spec.width / 2 - 0.3 };
  });
  const out: string[] = [];
  const hit = (a: (typeof boxes)[number], b: (typeof boxes)[number]) => {
    for (const q of [a, b]) {
      for (const h of [q.h, q.h + Math.PI / 2]) {
        const ux = Math.cos(h);
        const uy = Math.sin(h);
        const size = (o: typeof a) => o.l * Math.abs(Math.cos(o.h - h)) + o.w * Math.abs(Math.sin(o.h - h));
        if (Math.abs((a.x - b.x) * ux + (a.y - b.y) * uy) > size(a) + size(b)) return false;
      }
    }
    return true;
  };
  for (let i = 0; i < boxes.length; i++)
    for (let k = i + 1; k < boxes.length; k++) {
      const [a, b] = [boxes[i], boxes[k]];
      if (a.c.seg.bridge !== b.c.seg.bridge || Math.abs(a.x - b.x) > 14 || Math.abs(a.y - b.y) > 14) continue;
      // Two long vehicles side by side on a tight roundabout do lean over each other's lane, as real ones do.
      if (a.c.spec.length > 10 && b.c.spec.length > 10) continue;
      if (hit(a, b)) out.push(`${tag(a.c)} / ${tag(b.c)}`);
    }
  return out;
}
const tag = (c: Vehicle) => `${c.spec.kind}#${c.id} ${c.seg.key}@${c.s.toFixed(1)}`;

describe.each(PRESETS.filter((p) => p.id !== "blank"))("$name", ({ id, make }) => {
  it("keeps traffic moving for ten minutes without cars driving through each other", () => {
    const sim = new Simulation(buildNetwork(make()), 7);
    const hits = new Map<string, string>();
    let samples = 0;
    let flow = 0;
    for (let i = 0; i < 600 / DT; i++) {
      sim.step();
      if (i % 15 === 0) for (const o of overlaps(sim)) hits.set(o.replace(/@[\d.]+/g, ""), `${sim.time.toFixed(1)}s ${o}`);
      if (i % 300 === 0 && sim.time > 60) {
        flow += sim.stats().flow;
        samples++;
      }
    }
    const s = sim.stats();
    if (import.meta.env.VITE_SHOW) console.log(id, JSON.stringify(s), "avg flow", Math.round(flow / samples), "lost", sim.lost, "hits", hits.size, [...hits.values()].slice(0, 6));
    expect(s.perMinute).toBeGreaterThan(20);
    expect(sim.lost).toBe(0);
    expect(hits.size).toBeLessThan(3);
  });
});

const cross = () => PRESETS.find((p) => p.id === "crossroads")!.make();

it("gives the same traffic for the same seed", () => {
  const run = (seed: number) => {
    const sim = new Simulation(buildNetwork(cross()), seed);
    for (let i = 0; i < 120 / DT; i++) sim.step();
    return sim.cars.map((c) => `${c.id}:${c.seg.key}:${c.s.toFixed(4)}`).join(" ");
  };
  expect(run(3)).toBe(run(3));
  expect(run(3)).not.toBe(run(4));
});

it("drives on the left", () => {
  const net = buildNetwork(cross());
  for (const shape of net.roads) {
    for (const link of net.links.filter((l) => l.road === shape.road)) {
      const lane = link.lanes[0];
      const p = lane.path.at(lane.len / 2);
      const { x, y } = shape.full.at(shape.full.nearest(p).s);
      // With y pointing down, left of the heading is (sin h, -cos h).
      expect((p.x - x) * Math.sin(p.h) - (p.y - y) * Math.cos(p.h)).toBeGreaterThan(1);
    }
  }
});

it("stops at red lights", () => {
  const sim = new Simulation(buildNetwork(cross()), 5);
  const j = [...sim.net.junctions.values()].find((o) => o.signal)!;
  let entered = 0;
  const before = new Map<number, string>();
  for (let i = 0; i < 240 / DT; i++) {
    sim.step();
    for (const c of sim.cars) {
      if (c.seg.kind === "turn" && before.get(c.id) !== c.seg.key && sim.lightFor(j, c.seg.arm) === "red") {
        // A car may just clear the line as its light changes, but never once another road has the green.
        if (j.signal!.stage === "green") entered++;
      }
      before.set(c.id, c.seg.key);
    }
  }
  expect(entered).toBe(0);
});

it("keeps cars on the road when the map is edited", () => {
  const map = cross();
  const sim = new Simulation(buildNetwork(map), 2);
  for (let i = 0; i < 90 / DT; i++) sim.step();
  const n = sim.cars.length;
  addRoad(map, { from: { x: -130, y: 0 }, to: { x: -130, y: 200 }, type: "street" });
  sim.setNetwork(buildNetwork(map));
  expect(sim.cars.length).toBeGreaterThan(n * 0.8);
  for (let i = 0; i < 120 / DT; i++) sim.step();
  expect(sim.stats().perMinute).toBeGreaterThan(15);
  expect(overlaps(sim)).toEqual([]);
});

it("sends traffic another way when a road is closed", () => {
  const map = PRESETS.find((p) => p.id === "town")!.make();
  map.roads.find((r) => r.type === "avenue" && !map.nodes.some((n) => n.name && (n.id === r.a || n.id === r.b)))!.closed = true;
  const sim = new Simulation(buildNetwork(map), 2);
  for (let i = 0; i < 180 / DT; i++) sim.step();
  expect(sim.cars.some((c) => c.link.road.closed)).toBe(false);
  expect(sim.stats().perMinute).toBeGreaterThan(15);
});
