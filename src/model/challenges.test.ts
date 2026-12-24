import { describe, expect, it } from "vitest";
import { Rules } from "../app/play";
import { CHALLENGES } from "./challenges";
import { spent, tally } from "./cost";
import { addRoad, nodeAt, removeNode, removeRoad, roadPath } from "./edit";
import { PRESETS, surprise } from "./presets";
import { placeStamp, STAMPS } from "./stamps";
import { readMap } from "./storage";
import { emptyMap } from "./types";
import { buildNetwork } from "../net/network";

/** Saving leaves out settings that are off, which changes nothing. */
const tidy = (m: unknown): unknown => JSON.parse(JSON.stringify(m, (_, v: unknown) => (v === false || v === null ? undefined : v)));

const P = (x: number, y: number) => ({ x, y });

describe("challenges", () => {
  it.each(CHALLENGES.map((c) => [c.name, c] as const))("%s starts free, legal and joined up", (_, c) => {
    const rules = new Rules(c);
    const m = c.make();
    expect(rules.cost(m)).toBe(0);
    expect(rules.broken(m)).toBe("");
    expect(rules.notReady(m)).toBe("");
    expect(tidy(readMap(JSON.parse(JSON.stringify(m))))).toEqual(tidy(m));
    expect(c.stars[0]).toBeLessThan(c.stars[1]);
    expect(c.stars[1]).toBeLessThan(c.stars[2]);
  });

  it("will not let go of road ends, railways or crossings", () => {
    const level = CHALLENGES.find((c) => c.id === "level")!;
    const m = level.make();
    const rules = new Rules(level);
    removeNode(m, m.nodes.find((n) => n.name === "Old Town")!.id);
    expect(rules.broken(m)).not.toBe("");
    const n = level.make();
    removeRoad(n, n.roads.find((r) => r.type === "rail" && n.nodes.some((o) => o.id === r.a && roadPath(n, r).length > 100))!.id);
    expect(rules.broken(n)).not.toBe("");
    const school = CHALLENGES.find((c) => c.id === "school")!;
    const s = school.make();
    delete s.nodes.find((o) => o.crossing)!.crossing;
    expect(new Rules(school).broken(s)).toBe("That crossing has to stay.");
  });

  it("will not start a trial that is over budget or cut off", () => {
    const four = CHALLENGES.find((c) => c.id === "four")!;
    const rules = new Rules(four);
    const m = four.make();
    addRoad(m, { from: P(-260, 0), to: P(0, -220), type: "motorway" });
    expect(rules.notReady(m)).toContain("spent too much");
    const cut = four.make();
    removeRoad(cut, cut.roads.find((r) => cut.nodes.some((n) => n.name === "West" && (n.id === r.a || n.id === r.b)))!.id);
    expect(rules.broken(cut) || rules.notReady(cut)).not.toBe("");
  });
});

describe("what it costs", () => {
  it("charges for what is new and refunds it when it goes", () => {
    const m = emptyMap();
    addRoad(m, { from: P(-100, 0), to: P(100, 0), type: "street" });
    const before = tally(m);
    addRoad(m, { from: P(0, 0), to: P(0, 100), type: "street" });
    expect(spent(before, m)).toBe(100);
    nodeAt(m, P(0, 0)).control = "signals";
    expect(spent(before, m)).toBe(140);
    removeRoad(m, m.roads.find((r) => r.a === nodeAt(m, P(0, 100)).id || r.b === nodeAt(m, P(0, 100)).id)!.id);
    expect(spent(before, m)).toBe(0);
  });
});

describe("ready-made maps and junctions", () => {
  it.each(STAMPS.map((s) => [s.name, s] as const))("%s connects every way in with every way out", (_, s) => {
    const m = emptyMap();
    placeStamp(m, s, P(0, 0), 0.4);
    const net = buildNetwork(m);
    expect(net.gates.length).toBeGreaterThan(3);
    const rules = new Rules({ id: "x", name: "", brief: "", hint: "", money: 0, stars: [1, 2, 3], make: () => m });
    expect(rules.notReady(m)).toBe("");
  });

  it("survives being saved, for every map and thirty made-up towns", () => {
    const maps = [...PRESETS.map((p) => p.make()), ...Array.from({ length: 30 }, (_, i) => surprise(i))];
    for (const m of maps) expect(tidy(readMap(JSON.parse(JSON.stringify(m))))).toEqual(tidy(m));
  });

  it("makes the same town from the same number", () => {
    expect(surprise(7)).toEqual(surprise(7));
  });
});
