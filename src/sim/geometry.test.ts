import { describe, expect, it } from "vitest";
import { CubicBezierGeometry } from "./geometry";

function angleDelta(a: number, b: number): number {
  return Math.abs(Math.atan2(Math.sin(a - b), Math.cos(a - b)));
}

describe("CubicBezierGeometry", () => {
  it("preserves the endpoint positions and control tangents", () => {
    const curve = new CubicBezierGeometry(0, 0, 12, 0, 20, 8, 20, 20);
    const start = curve.poseAt(0);
    const end = curve.poseAt(curve.length);

    expect(start.x).toBeCloseTo(0);
    expect(start.y).toBeCloseTo(0);
    expect(angleDelta(start.heading, 0)).toBeLessThan(1e-8);
    expect(end.x).toBeCloseTo(20);
    expect(end.y).toBeCloseTo(20);
    expect(angleDelta(end.heading, Math.PI / 2)).toBeLessThan(1e-8);
  });

  it("splits into tangent-continuous curves with the same total length", () => {
    const curve = new CubicBezierGeometry(0, 0, 12, 0, 20, 8, 20, 20);
    const [first, second] = curve.splitAt(0.8);
    const firstEnd = first.poseAt(first.length);
    const secondStart = second.poseAt(0);

    expect(firstEnd.x).toBeCloseTo(secondStart.x);
    expect(firstEnd.y).toBeCloseTo(secondStart.y);
    expect(angleDelta(firstEnd.heading, secondStart.heading)).toBeLessThan(1e-8);
    expect(first.length + second.length).toBeCloseTo(curve.length, 2);
  });
});
