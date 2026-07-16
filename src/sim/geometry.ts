/**
 * Road geometry: maps a longitudinal coordinate s ∈ [0, length] along a
 * centreline to a world-space pose. Lanes share their link's s coordinate and
 * are offset laterally at render time, so geometry is per-link, not per-lane.
 */
export interface Pose {
  x: number;
  y: number;
  /** Heading of travel, radians (atan2 convention, screen y-down). */
  heading: number;
}

export interface Geometry {
  readonly length: number;
  poseAt(s: number): Pose;
}

/** A straight segment from (x0,y0) to (x1,y1). */
export class StraightGeometry implements Geometry {
  readonly length: number;
  private readonly heading: number;

  constructor(
    private readonly x0: number,
    private readonly y0: number,
    private readonly x1: number,
    private readonly y1: number,
  ) {
    this.length = Math.hypot(x1 - x0, y1 - y0);
    this.heading = Math.atan2(y1 - y0, x1 - x0);
  }

  poseAt(s: number): Pose {
    const t = this.length > 0 ? s / this.length : 0;
    return {
      x: this.x0 + (this.x1 - this.x0) * t,
      y: this.y0 + (this.y1 - this.y0) * t,
      heading: this.heading,
    };
  }
}

/**
 * Cubic Bezier centreline with tangent control at both endpoints.
 *
 * Distance along the curve is mapped to its parameter with a fixed lookup
 * table. The table is deterministic and accurate enough for short junction
 * connectors while keeping poseAt allocation-free in simulation hot paths.
 */
export class CubicBezierGeometry implements Geometry {
  readonly length: number;
  private readonly distances: Float64Array;
  private readonly samples = 64;

  constructor(
    private readonly x0: number,
    private readonly y0: number,
    private readonly c1x: number,
    private readonly c1y: number,
    private readonly c2x: number,
    private readonly c2y: number,
    private readonly x1: number,
    private readonly y1: number,
  ) {
    this.distances = new Float64Array(this.samples + 1);
    let previous = this.pointAt(0);
    let length = 0;
    for (let i = 1; i <= this.samples; i++) {
      const point = this.pointAt(i / this.samples);
      length += Math.hypot(point.x - previous.x, point.y - previous.y);
      this.distances[i] = length;
      previous = point;
    }
    this.length = length;
  }

  poseAt(s: number): Pose {
    const distance = Math.max(0, Math.min(s, this.length));
    let lo = 0;
    let hi = this.samples;
    while (lo + 1 < hi) {
      const mid = (lo + hi) >> 1;
      if (this.distances[mid] < distance) lo = mid;
      else hi = mid;
    }

    const span = this.distances[hi] - this.distances[lo];
    const fraction = span > 0 ? (distance - this.distances[lo]) / span : 0;
    const t = (lo + fraction) / this.samples;
    const point = this.pointAt(t);
    const derivative = this.derivativeAt(t);
    return {
      x: point.x,
      y: point.y,
      heading: Math.atan2(derivative.y, derivative.x),
    };
  }

  /** Split this curve without changing its shape or endpoint tangents. */
  splitAt(t: number): [CubicBezierGeometry, CubicBezierGeometry] {
    const split = Math.max(0, Math.min(t, 1));
    const lerp = (a: number, b: number) => a + (b - a) * split;
    const p01 = { x: lerp(this.x0, this.c1x), y: lerp(this.y0, this.c1y) };
    const p12 = { x: lerp(this.c1x, this.c2x), y: lerp(this.c1y, this.c2y) };
    const p23 = { x: lerp(this.c2x, this.x1), y: lerp(this.c2y, this.y1) };
    const p012 = { x: lerp(p01.x, p12.x), y: lerp(p01.y, p12.y) };
    const p123 = { x: lerp(p12.x, p23.x), y: lerp(p12.y, p23.y) };
    const point = { x: lerp(p012.x, p123.x), y: lerp(p012.y, p123.y) };

    return [
      new CubicBezierGeometry(
        this.x0,
        this.y0,
        p01.x,
        p01.y,
        p012.x,
        p012.y,
        point.x,
        point.y,
      ),
      new CubicBezierGeometry(
        point.x,
        point.y,
        p123.x,
        p123.y,
        p23.x,
        p23.y,
        this.x1,
        this.y1,
      ),
    ];
  }

  private pointAt(t: number): { x: number; y: number } {
    const u = 1 - t;
    const a = u * u * u;
    const b = 3 * u * u * t;
    const c = 3 * u * t * t;
    const d = t * t * t;
    return {
      x: a * this.x0 + b * this.c1x + c * this.c2x + d * this.x1,
      y: a * this.y0 + b * this.c1y + c * this.c2y + d * this.y1,
    };
  }

  private derivativeAt(t: number): { x: number; y: number } {
    const u = 1 - t;
    return {
      x:
        3 * u * u * (this.c1x - this.x0) +
        6 * u * t * (this.c2x - this.c1x) +
        3 * t * t * (this.x1 - this.c2x),
      y:
        3 * u * u * (this.c1y - this.y0) +
        6 * u * t * (this.c2y - this.c1y) +
        3 * t * t * (this.y1 - this.c2y),
    };
  }
}

/**
 * A circular arc centred at (cx,cy), radius r, sweeping from angle a0 to a1.
 * A full circle (a1 = a0 ± 2π) gives the M1/M2 ring as a closed loop.
 */
export class ArcGeometry implements Geometry {
  readonly length: number;
  private readonly span: number;

  constructor(
    private readonly cx: number,
    private readonly cy: number,
    private readonly r: number,
    private readonly a0: number,
    a1: number,
  ) {
    this.span = a1 - a0;
    this.length = Math.abs(this.span) * r;
  }

  poseAt(s: number): Pose {
    const t = this.length > 0 ? s / this.length : 0;
    const a = this.a0 + this.span * t;
    const dir = this.span >= 0 ? 1 : -1;
    return {
      x: this.cx + Math.cos(a) * this.r,
      y: this.cy + Math.sin(a) * this.r,
      heading: a + (dir * Math.PI) / 2,
    };
  }
}

/** Offset a pose laterally (positive = to the right of travel). */
export function offsetPose(p: Pose, lateral: number): { x: number; y: number } {
  return {
    x: p.x + Math.sin(p.heading) * lateral,
    y: p.y - Math.cos(p.heading) * lateral,
  };
}
