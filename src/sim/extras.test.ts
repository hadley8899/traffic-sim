import { describe, expect, it } from "vitest";
import { addRoad, nodeAt } from "../model/edit";
import { PRESETS } from "../model/presets";
import { emptyMap, type MapDoc } from "../model/types";
import { buildNetwork } from "../net/network";
import { DT, Simulation } from "./simulation";
import { trackPose } from "./trains";

const P = (x: number, y: number) => ({ x, y });
const preset = (id: string): MapDoc => PRESETS.find((p) => p.id === id)!.make();
const run = (sim: Simulation, seconds: number, each: () => void = () => undefined) => {
  for (let i = 0; i < seconds / DT; i++) {
    sim.step();
    each();
  }
};

function railway(): MapDoc {
  const m = emptyMap();
  addRoad(m, { from: P(-250, 0), to: P(250, 0), type: "avenue" });
  addRoad(m, { from: P(0, -300), to: P(20, 300), type: "rail" });
  return m;
}

describe("trains", () => {
  it("never meet a car on a level crossing", () => {
    const m = railway();
    for (const n of m.nodes) n.trains = 90;
    const sim = new Simulation(buildNetwork(m), 4);
    let hits = 0;
    let seen = 0;
    run(sim, 500, () => {
      for (const t of sim.trains.list) {
        seen++;
        for (let s = 2; s < t.carriages * 20; s += 6) {
          const p = trackPose(t.track, t, s);
          for (const c of sim.cars) {
            const q = sim.poseOf(c, 2);
            if (Math.hypot(p.x - q.x, p.y - q.y) < 2.5) hits++;
          }
        }
      }
    });
    expect(seen).toBeGreaterThan(100);
    expect(hits).toBe(0);
    expect(sim.arrived).toBeGreaterThan(60);
  });

  it("do not hold up a road on a bridge drawn over the line", () => {
    const m = railway();
    nodeAt(m, P(-60, 0));
    nodeAt(m, P(70, 0));
    addRoad(m, { from: P(-60, 0), to: P(70, 0), type: "avenue", bridge: true });
    const net = buildNetwork(m);
    expect([...net.junctions.values()].some((j) => j.rail)).toBe(false);
    expect(net.tracks).toHaveLength(1);
  });

  it("cross water on a bridge that comes down before a level crossing", () => {
    const [track] = buildNetwork(preset("millbrook")).tracks;
    expect(track.high.length).toBeGreaterThan(0);
    for (const x of track.crossings) for (const [a, b] of track.high) expect(x.s < a - 5 || x.s > b + 5).toBe(true);
  });
});

describe("people", () => {
  it("cross only when no car is on the crossing", () => {
    const m = preset("crossroads");
    nodeAt(m, P(-130, 0)).crossing = true;
    const sim = new Simulation(buildNetwork(m), 2);
    const j = [...sim.net.junctions.values()].find((o) => o.walk)!;
    let walked = 0;
    let danger = 0;
    run(sim, 300, () => {
      if (j.walk!.stage !== "walking") return;
      walked++;
      if (j.turns.some((t) => t.cars.length)) danger++;
    });
    expect(walked).toBeGreaterThan(100);
    expect(danger).toBe(0);
  });
});

describe("lane arrows", () => {
  it("ban a turn that no lane allows", () => {
    const m = preset("crossroads");
    const n = m.nodes.find((o) => o.control === "signals")!;
    const [arm, ...rest] = buildNetwork(m).junctions.get(n.id)!.arms;
    n.lanes = { [arm.road.id]: arm.in!.lanes.map(() => [rest[1].road.id]) };
    const again = buildNetwork(m).junctions.get(n.id)!.arms.find((a) => a.road.id === arm.road.id)!;
    const to = new Set(again.in!.lanes.flatMap((l) => l.outs.map((o) => o.to!.link!.road.id)));
    expect([...to]).toEqual([rest[1].road.id]);
  });
});

describe("weather and time", () => {
  it("slows everyone down in snow", () => {
    const speed = (weather: "dry" | "snow") => {
      const sim = new Simulation(buildNetwork(preset("town")), 1);
      sim.weather = weather;
      let sum = 0;
      let n = 0;
      run(sim, 200, () => sim.cars.forEach((c) => ((sum += c.v), n++)));
      return sum / n;
    };
    expect(speed("snow")).toBeLessThan(speed("dry") * 0.85);
  });

  it("is busier at eight in the morning than at three at night", () => {
    const at = (hour: number) => {
      const sim = new Simulation(buildNetwork(preset("town")), 1);
      sim.days = true;
      sim.clock = hour;
      run(sim, 90);
      return sim.cars.length;
    };
    expect(at(8)).toBeGreaterThan(at(3) * 3);
  });
});

describe("driving", () => {
  it("lets the player drive to the edge of the map, then lets go", () => {
    const sim = new Simulation(buildNetwork(preset("crossroads")), 5);
    run(sim, 30);
    const car = sim.cars.find((c) => c.seg.kind === "lane" && c.s > 10)!;
    sim.drive(car);
    const { wheel } = sim;
    run(sim, 240, () => {
      if (sim.wheel) sim.wheel.go = sim.wheel.car.v < 9 ? 1 : 0;
    });
    expect(wheel!.metres).toBeGreaterThan(80);
    expect(sim.cars.every((c) => Number.isFinite(c.s))).toBe(true);
  });
});
