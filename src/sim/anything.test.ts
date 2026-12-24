/** People will draw anything, so draw anything: random roads, junctions and edits must never break the traffic. */
import { addRoad, moveNode, removeNode, removeRoad, settle } from "../model/edit";
import { makeRandom } from "../model/geometry";
import { readMap } from "../model/storage";
import { emptyMap, ROAD_TYPES, type RoadTypeId } from "../model/types";
import { buildNetwork } from "../net/network";
import { Simulation } from "./simulation";

const TYPES = Object.keys(ROAD_TYPES) as RoadTypeId[];
const runs = Number(import.meta.env.VITE_RUNS ?? 25);
const first = Number(import.meta.env.VITE_FIRST ?? 1);

it.each(Array.from({ length: runs }, (_, i) => first + i))("survives random map %i", (seed) => {
  const r = makeRandom(seed);
  const p = () => ({ x: r() * 500 - 250, y: r() * 400 - 200 });
  const m = emptyMap();
  const draw = () => {
    const near = m.nodes.length && r() < 0.5 ? m.nodes[Math.floor(r() * m.nodes.length)] : p();
    addRoad(m, { from: { x: near.x, y: near.y }, to: p(), c: r() < 0.3 ? p() : null, type: TYPES[Math.floor(r() * TYPES.length)], bridge: r() < 0.15 });
  };
  for (let i = 0; i < 7; i++) draw();
  const sim = new Simulation(buildNetwork(m), seed);
  sim.emergencies = true;
  sim.days = seed % 3 === 0;
  sim.weather = (["dry", "rain", "snow"] as const)[seed % 3];
  for (let step = 0; step < 10; step++) {
    for (let i = 0; i < 300; i++) sim.step();
    for (const c of sim.cars) {
      const q = sim.poseOf(c, 2);
      expect(Number.isFinite(q.x + q.y + q.h + c.v)).toBe(true);
    }
    const n = m.nodes[Math.floor(r() * m.nodes.length)];
    const what = r();
    if (!n || what < 0.3) draw();
    else if (what < 0.5) {
      moveNode(m, n.id, p());
      settle(m, n.id);
    } else if (what < 0.6) removeNode(m, n.id);
    else if (what < 0.7 && m.roads.length) removeRoad(m, m.roads[Math.floor(r() * m.roads.length)].id);
    else if (what < 0.76) n.crossing = true;
    else if (what < 0.82) {
      // Any lane arrows at all, sensible or not.
      const ids = m.roads.map((o) => o.id);
      n.lanes = Object.fromEntries(ids.map((id) => [id, [[ids[Math.floor(r() * ids.length)]], [ids[Math.floor(r() * ids.length)]]]]));
    } else if (what < 0.86) m.rivers = [{ width: 30, pts: [{ x: r() * 300 - 150, y: -400 }, { x: r() * 300 - 150, y: 400 }] }];
    else n.control = (["priority", "signals", "roundabout"] as const)[Math.floor(r() * 3)];
    // Every road still joins two junctions, and it can still be saved.
    expect(readMap(JSON.parse(JSON.stringify(m)))).not.toBeNull();
    sim.setNetwork(buildNetwork(m));
  }
});
