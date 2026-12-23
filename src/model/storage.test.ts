import { PRESETS } from "./presets";
import { fromLink, readMap, toLink } from "./storage";

it("shares a map through a link and gets the same roads back", async () => {
  for (const p of PRESETS) {
    const map = p.make();
    const code = await toLink(map);
    expect(code).toMatch(/^[\w-]+$/);
    const back = await fromLink(code);
    expect(back?.roads.length).toBe(map.roads.length);
    expect(back?.nodes.map((n) => n.name)).toEqual(map.nodes.map((n) => n.name));
  }
});

it("refuses things that are not maps", async () => {
  expect(await fromLink("not a map")).toBeNull();
  expect(readMap(null)).toBeNull();
  expect(readMap({ v: 2, nodes: [{ id: 1, x: "a", y: 0 }], roads: [] })).toBeNull();
  expect(readMap({ v: 2, nodes: [{ id: 1, x: 0, y: 0 }], roads: [{ id: 2, a: 1, b: 9, type: "street" }] })).toBeNull();
  expect(readMap({ v: 2, nodes: [{ id: 1, x: 0, y: 0 }, { id: 2, x: 9, y: 0 }], roads: [{ id: 3, a: 1, b: 2, type: "constructor" }] })).toBeNull();
});
