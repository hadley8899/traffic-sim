/** Plane geometry in metres. The y axis points down, so positive angles turn clockwise (right). */

export interface Pt {
  x: number;
  y: number;
}

export interface Pose extends Pt {
  /** Direction of travel, radians. */
  h: number;
}

export const dist = (a: Pt, b: Pt): number => Math.hypot(a.x - b.x, a.y - b.y);
export const lerp = (a: Pt, b: Pt, t: number): Pt => ({ x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t });
export const clamp = (v: number, lo: number, hi: number): number => Math.max(lo, Math.min(hi, v));

/** Wraps an angle into (-PI, PI]. */
export function wrap(a: number): number {
  while (a > Math.PI) a -= Math.PI * 2;
  while (a <= -Math.PI) a += Math.PI * 2;
  return a;
}

/** Moves a point sideways from a heading. Positive is to the left of travel. */
export function toLeft(p: Pt, h: number, d: number): Pt {
  return { x: p.x + Math.sin(h) * d, y: p.y - Math.cos(h) * d };
}

/** A line made of points that can be sampled by distance. */
export class Path {
  readonly cum: number[];
  readonly length: number;

  constructor(readonly pts: Pt[]) {
    this.cum = [0];
    for (let i = 1; i < pts.length; i++) this.cum.push(this.cum[i - 1] + dist(pts[i - 1], pts[i]));
    this.length = this.cum[this.cum.length - 1];
  }

  private indexAt(s: number): number {
    let lo = 0;
    let hi = this.pts.length - 2;
    while (lo < hi) {
      const mid = (lo + hi + 1) >> 1;
      if (this.cum[mid] <= s) lo = mid;
      else hi = mid - 1;
    }
    return lo;
  }

  at(s: number): Pose {
    const i = this.indexAt(s);
    const a = this.pts[i];
    const b = this.pts[i + 1];
    const span = this.cum[i + 1] - this.cum[i];
    const t = span > 0 ? (s - this.cum[i]) / span : 0;
    return { x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t, h: Math.atan2(b.y - a.y, b.x - a.x) };
  }

  slice(s0: number, s1: number): Pt[] {
    const out: Pt[] = [this.at(s0)];
    for (let i = 0; i < this.pts.length; i++) if (this.cum[i] > s0 + 0.05 && this.cum[i] < s1 - 0.05) out.push(this.pts[i]);
    out.push(this.at(s1));
    return out;
  }

  /** The nearest place on the path to a point. */
  nearest(p: Pt): { s: number; d: number; x: number; y: number } {
    let best = { s: 0, d: Infinity, x: 0, y: 0 };
    for (let i = 0; i < this.pts.length - 1; i++) {
      const a = this.pts[i];
      const b = this.pts[i + 1];
      const dx = b.x - a.x;
      const dy = b.y - a.y;
      const l2 = dx * dx + dy * dy;
      const t = l2 > 0 ? clamp(((p.x - a.x) * dx + (p.y - a.y) * dy) / l2, 0, 1) : 0;
      const x = a.x + dx * t;
      const y = a.y + dy * t;
      const d = Math.hypot(p.x - x, p.y - y);
      if (d < best.d) best = { s: this.cum[i] + Math.sqrt(l2) * t, d, x, y };
    }
    return best;
  }

  /** The tightest bend on the path, as a radius. */
  minRadius(): number {
    let r = Infinity;
    for (let i = 1; i < this.pts.length - 1; i++) {
      const a = this.pts[i - 1];
      const b = this.pts[i];
      const c = this.pts[i + 1];
      const turn = Math.abs(wrap(Math.atan2(c.y - b.y, c.x - b.x) - Math.atan2(b.y - a.y, b.x - a.x)));
      if (turn > 1e-4) r = Math.min(r, (dist(a, b) + dist(b, c)) / 2 / turn);
    }
    return r;
  }
}

/** Shifts a line of points sideways. Positive is to the left. */
export function offsetPts(pts: Pt[], d: number): Pt[] {
  return pts.map((p, i) => {
    const a = pts[Math.max(0, i - 1)];
    const b = pts[Math.min(pts.length - 1, i + 1)];
    return toLeft(p, Math.atan2(b.y - a.y, b.x - a.x), d);
  });
}

export function quadAt(a: Pt, c: Pt, b: Pt, t: number): Pt {
  const u = 1 - t;
  return { x: u * u * a.x + 2 * u * t * c.x + t * t * b.x, y: u * u * a.y + 2 * u * t * c.y + t * t * b.y };
}

/** Samples a road's centre: straight, or a curve pulled towards c. */
export function curvePts(a: Pt, b: Pt, c?: Pt | null): Pt[] {
  if (!c) return [{ x: a.x, y: a.y }, { x: b.x, y: b.y }];
  const n = clamp(Math.ceil((dist(a, c) + dist(c, b)) / 3), 8, 160);
  return Array.from({ length: n + 1 }, (_, i) => quadAt(a, c, b, i / n));
}

/** A smooth turn between two poses. */
export function turnPts(a: Pose, b: Pose, step = 1.2): Pt[] {
  const chord = dist(a, b);
  const k = chord * 0.39;
  const p1 = { x: a.x + Math.cos(a.h) * k, y: a.y + Math.sin(a.h) * k };
  const p2 = { x: b.x - Math.cos(b.h) * k, y: b.y - Math.sin(b.h) * k };
  const n = clamp(Math.ceil(chord / step), 4, 60);
  return Array.from({ length: n + 1 }, (_, i) => {
    const t = i / n;
    const u = 1 - t;
    return {
      x: u * u * u * a.x + 3 * u * u * t * p1.x + 3 * u * t * t * p2.x + t * t * t * b.x,
      y: u * u * u * a.y + 3 * u * u * t * p1.y + 3 * u * t * t * p2.y + t * t * t * b.y,
    };
  });
}

export function arcPts(cx: number, cy: number, r: number, a0: number, a1: number): Pt[] {
  const n = Math.max(2, Math.ceil((Math.abs(a1 - a0) * r) / 1.5));
  return Array.from({ length: n + 1 }, (_, i) => {
    const a = a0 + ((a1 - a0) * i) / n;
    return { x: cx + Math.cos(a) * r, y: cy + Math.sin(a) * r };
  });
}

/** Where two rays meet, if they meet ahead of both. */
export function rayMeet(a: Pose, b: Pose, max: number): Pt | null {
  const ax = Math.cos(a.h);
  const ay = Math.sin(a.h);
  const bx = Math.cos(b.h);
  const by = Math.sin(b.h);
  const den = ax * by - ay * bx;
  if (Math.abs(den) < 0.02) return null;
  const t = ((b.x - a.x) * by - (b.y - a.y) * bx) / den;
  const u = ((b.x - a.x) * ay - (b.y - a.y) * ax) / den;
  if (t < 0 || u < 0 || t > max || u > max) return null;
  return { x: a.x + ax * t, y: a.y + ay * t };
}

export interface Crossing extends Pt {
  /** Distance along each path. */
  s: number;
  t: number;
}

/** Every place where two paths cross. */
export function crossings(p: Path, q: Path): Crossing[] {
  const out: Crossing[] = [];
  for (let i = 0; i < p.pts.length - 1; i++) {
    const a = p.pts[i];
    const b = p.pts[i + 1];
    for (let j = 0; j < q.pts.length - 1; j++) {
      const c = q.pts[j];
      const d = q.pts[j + 1];
      const den = (b.x - a.x) * (d.y - c.y) - (b.y - a.y) * (d.x - c.x);
      if (Math.abs(den) < 1e-9) continue;
      const t = ((c.x - a.x) * (d.y - c.y) - (c.y - a.y) * (d.x - c.x)) / den;
      const u = ((c.x - a.x) * (b.y - a.y) - (c.y - a.y) * (b.x - a.x)) / den;
      if (t < 0 || t >= 1 || u < 0 || u >= 1) continue;
      out.push({ x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t, s: p.cum[i] + t * dist(a, b), t: q.cum[j] + u * dist(c, d) });
    }
  }
  return out.sort((x, y) => x.s - y.s);
}

/** Mulberry32: small, fast and repeatable. */
export function makeRandom(seed: number): () => number {
  let s = seed | 0;
  return () => {
    s = (s + 0x6d2b79f5) | 0;
    let t = Math.imul(s ^ (s >>> 15), s | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
