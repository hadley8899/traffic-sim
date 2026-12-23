import { addRoad, moveNode, nodeAt, removeRoad, roadsAt, settle } from "./edit";
import { emptyMap } from "./types";

const P = (x: number, y: number) => ({ x, y });

describe("drawing roads", () => {
  it("makes a junction where two roads cross", () => {
    const m = emptyMap("t");
    addRoad(m, { from: P(-100, 0), to: P(100, 0), type: "street" });
    addRoad(m, { from: P(0, -100), to: P(0, 100), type: "street" });
    expect(m.roads).toHaveLength(4);
    expect(m.nodes).toHaveLength(5);
    expect(roadsAt(m, nodeAt(m, P(0, 0))!.id)).toHaveLength(4);
  });

  it("goes straight over when it is a bridge", () => {
    const m = emptyMap("t");
    addRoad(m, { from: P(-100, 0), to: P(100, 0), type: "street" });
    addRoad(m, { from: P(0, -100), to: P(0, 100), type: "street", bridge: true });
    expect(m.roads).toHaveLength(2);
    expect(m.nodes).toHaveLength(4);
  });

  it("joins the middle of a road and tidies up when that road goes", () => {
    const m = emptyMap("t");
    addRoad(m, { from: P(-100, 0), to: P(100, 0), type: "street" });
    addRoad(m, { from: P(0, 0), to: P(0, 100), type: "avenue" });
    expect(m.roads).toHaveLength(3);
    removeRoad(m, m.roads.find((r) => r.type === "avenue")!.id);
    expect(m.roads).toHaveLength(1);
    expect(m.nodes).toHaveLength(2);
  });

  it("makes a new junction when a road is dragged across another", () => {
    const m = emptyMap("t");
    addRoad(m, { from: P(-100, 0), to: P(100, 0), type: "street" });
    addRoad(m, { from: P(-100, 60), to: P(100, 60), type: "street" });
    const end = nodeAt(m, P(100, 60))!;
    moveNode(m, end.id, P(100, -60));
    settle(m, end.id);
    expect(m.roads).toHaveLength(4);
  });
});
