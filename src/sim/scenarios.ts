import { ArcGeometry, CubicBezierGeometry, StraightGeometry } from "./geometry";
import {
  laneDefaults,
  NetworkBuilder,
  SignalController,
  type Network,
} from "./network";

export type Scenario = "merge" | "signal" | "roundabout" | "ring";

/** Metadata for the scenario-picker UI. */
export const SCENARIOS: { id: Scenario; label: string }[] = [
  { id: "merge", label: "Priority merge" },
  { id: "signal", label: "Signalised cross" },
  { id: "roundabout", label: "Roundabout" },
  { id: "ring", label: "Ring" },
];

const LW = 9; // lane width, m
const ARM = 320; // approach/departure arm length, m

// ----------------------------------------------------------------------------
// Ring — the M1/M2 closed loop, expressed as a network.
// ----------------------------------------------------------------------------

export interface RingConfig {
  roadLength: number;
  lanes: number;
}

export function buildRing(cfg: RingConfig): Network {
  const b = new NetworkBuilder();
  const r = cfg.roadLength / (2 * Math.PI);
  const ids: number[] = [];
  for (let l = 0; l < cfg.lanes; l++) {
    const geom = new ArcGeometry(0, 0, r, -Math.PI / 2, -Math.PI / 2 + 2 * Math.PI);
    ids.push(
      b.add({
        ...laneDefaults(),
        geom,
        length: cfg.roadLength,
        laneIndex: l,
        laneCount: cfg.lanes,
        laneWidth: LW,
        loop: true,
      }),
    );
  }
  for (let l = 0; l < cfg.lanes; l++) {
    b.seg(ids[l]).leftSeg = l > 0 ? ids[l - 1] : -1;
    b.seg(ids[l]).rightSeg = l < cfg.lanes - 1 ? ids[l + 1] : -1;
  }
  return b.finish(true);
}

// ----------------------------------------------------------------------------
// Priority merge (T-junction) — minor road yields to the major flow.
// ----------------------------------------------------------------------------

export interface MergeConfig {
  majorRate: number;
  minorRate: number;
}

export function buildMerge(cfg: MergeConfig): Network {
  const b = new NetworkBuilder();
  const a2 = b.add({ ...laneDefaults(), geom: new StraightGeometry(20, 0, 340, 0), length: 320, isSink: true });
  const a1 = b.add({ ...laneDefaults(), geom: new StraightGeometry(-340, 0, -20, 0), length: 320 });
  const m = b.add({ ...laneDefaults(), geom: new StraightGeometry(0, 260, 0, 36), length: 224 });
  const through = b.add({ ...laneDefaults(), kind: "conn", geom: new StraightGeometry(-20, 0, 20, 0), length: 40 });
  const flareGeom = new StraightGeometry(0, 36, 15, 9);
  const mergeGeom = new StraightGeometry(15, 9, 20, 0);
  const flare = b.add({
    ...laneDefaults(),
    kind: "conn",
    geom: flareGeom,
    length: flareGeom.length,
  });
  const merge = b.add({
    ...laneDefaults(),
    kind: "conn",
    geom: mergeGeom,
    length: mergeGeom.length,
    control: "yield",
    conflicts: [a1, through],
  });

  b.link(a1, through);
  b.link(through, a2);
  b.link(m, flare);
  b.link(flare, merge);
  b.link(merge, a2);

  b.source(a1, cfg.majorRate, "major");
  b.source(m, cfg.minorRate, "minor");
  return b.finish(false);
}

// ----------------------------------------------------------------------------
// Signalised cross — 4-way crossroads, fixed-time signal, straight-through only.
// ----------------------------------------------------------------------------

export interface SignalCrossConfig {
  armRate: number;
  greenTime: number;
}

export function buildSignalCross(cfg: SignalCrossConfig): Network {
  const b = new NetworkBuilder();
  const J = 26; // junction half-size
  const O = LW / 2; // offset of opposing one-way flows

  /** One straight-through arm: approach -> signalled connection -> departure. */
  const arm = (
    ax: number, ay: number, bx: number, by: number, // approach
    cx: number, cy: number, dx: number, dy: number, // through conn
    ex: number, ey: number, fx: number, fy: number, // departure (sink)
    group: number,
  ) => {
    const approach = b.add({ ...laneDefaults(), geom: new StraightGeometry(ax, ay, bx, by), length: Math.hypot(bx - ax, by - ay) });
    const conn = b.add({
      ...laneDefaults(),
      kind: "conn",
      geom: new StraightGeometry(cx, cy, dx, dy),
      length: Math.hypot(dx - cx, dy - cy),
      control: "signal",
      signalGroup: group,
    });
    const exit = b.add({ ...laneDefaults(), geom: new StraightGeometry(ex, ey, fx, fy), length: Math.hypot(fx - ex, fy - ey), isSink: true });
    b.link(approach, conn);
    b.link(conn, exit);
    b.source(approach, cfg.armRate, "arm");
  };

  // Group 0 = east-west, group 1 = north-south.
  arm(-(J + ARM), O, -J, O, -J, O, J, O, J, O, J + ARM, O, 0); // eastbound
  arm(J + ARM, -O, J, -O, J, -O, -J, -O, -J, -O, -(J + ARM), -O, 0); // westbound
  arm(O, -(J + ARM), O, -J, O, -J, O, J, O, J, O, J + ARM, 1); // southbound
  arm(-O, J + ARM, -O, J, -O, J, -O, -J, -O, -J, -O, -(J + ARM), 1); // northbound

  const signal = new SignalController([
    { group: 0, duration: cfg.greenTime },
    { group: -1, duration: 2 },
    { group: 1, duration: cfg.greenTime },
    { group: -1, duration: 2 },
  ]);
  return b.finish(false, signal);
}

// ----------------------------------------------------------------------------
// Roundabout — one-way circulatory ring; entries yield to circulating traffic.
// ----------------------------------------------------------------------------

export interface RoundaboutConfig {
  armRate: number;
}

export function buildRoundabout(cfg: RoundaboutConfig): Network {
  const b = new NetworkBuilder();
  const R = 78; // circulatory lane centre radius, m
  const CIRC_W = 14;
  const SPLIT = (14 * Math.PI) / 180; // exit before, entry after each arm centreline
  const MOUTH = 34;
  const MOUTH_SEPARATION = 11;
  const CURVE_HANDLE = 22;
  // The give-way line must sit outside the 85 m outer edge of the circulatory
  // carriageway. On this flare, t=0.5 places its centre at roughly 88 m.
  const GIVE_WAY_SPLIT = 0.5;
  const legLen = 165;
  const O = LW / 2;
  const ang = [0, Math.PI / 2, Math.PI, (3 * Math.PI) / 2];

  // UK roundabouts circulate clockwise in screen space. Each arm has a short
  // junction arc between its exit and entry, followed by a longer inter-arm
  // arc. Separate nodes let exits peel off before entries merge.
  const junctionArcs = ang.map((a) => {
    const geom = new ArcGeometry(0, 0, R, a - SPLIT, a + SPLIT);
    return b.add({ ...laneDefaults(), laneWidth: CIRC_W, geom, length: geom.length });
  });
  const interArcs = ang.map((a) => {
    const geom = new ArcGeometry(0, 0, R, a + SPLIT, a + Math.PI / 2 - SPLIT);
    return b.add({ ...laneDefaults(), laneWidth: CIRC_W, geom, length: geom.length });
  });

  for (let i = 0; i < 4; i++) {
    const a = ang[i];
    const rx = Math.cos(a); // radial (outward)
    const ry = Math.sin(a);
    const tx = -Math.sin(a); // tangential (separates entry/exit legs)
    const ty = Math.cos(a);
    const previousArc = interArcs[(i + 3) % 4];

    const entryAngle = a + SPLIT;
    const entryTangent = { x: -Math.sin(entryAngle), y: Math.cos(entryAngle) };
    const entryJoin = { x: Math.cos(entryAngle) * R, y: Math.sin(entryAngle) * R };
    const exitAngle = a - SPLIT;
    const exitTangent = { x: -Math.sin(exitAngle), y: Math.cos(exitAngle) };
    const exitJoin = { x: Math.cos(exitAngle) * R, y: Math.sin(exitAngle) * R };

    // Entry leg (offset +O) and exit leg (offset -O).
    const entryStart = { x: rx * (R + MOUTH + legLen) + tx * O, y: ry * (R + MOUTH + legLen) + ty * O };
    const entryMouth = { x: rx * (R + MOUTH) + tx * MOUTH_SEPARATION, y: ry * (R + MOUTH) + ty * MOUTH_SEPARATION };
    const exitMouth = { x: rx * (R + MOUTH) - tx * MOUTH_SEPARATION, y: ry * (R + MOUTH) - ty * MOUTH_SEPARATION };
    const exitEnd = { x: rx * (R + MOUTH + legLen) - tx * O, y: ry * (R + MOUTH + legLen) - ty * O };

    const approachGeom = new StraightGeometry(entryStart.x, entryStart.y, entryMouth.x, entryMouth.y);
    const exitLegGeom = new StraightGeometry(exitMouth.x, exitMouth.y, exitEnd.x, exitEnd.y);
    const entryHeading = approachGeom.poseAt(approachGeom.length).heading;
    const exitHeading = exitLegGeom.poseAt(0).heading;
    const approach = b.add({ ...laneDefaults(), geom: approachGeom, length: approachGeom.length });
    const exitLeg = b.add({ ...laneDefaults(), geom: exitLegGeom, length: exitLegGeom.length, isSink: true });
    const entryGeom = new CubicBezierGeometry(
      entryMouth.x,
      entryMouth.y,
      entryMouth.x + Math.cos(entryHeading) * CURVE_HANDLE,
      entryMouth.y + Math.sin(entryHeading) * CURVE_HANDLE,
      entryJoin.x - entryTangent.x * CURVE_HANDLE,
      entryJoin.y - entryTangent.y * CURVE_HANDLE,
      entryJoin.x,
      entryJoin.y,
    );
    const [entryFlareGeom, giveWayGeom] = entryGeom.splitAt(GIVE_WAY_SPLIT);
    const entryFlare = b.add({
      ...laneDefaults(),
      kind: "conn",
      laneWidth: CIRC_W,
      geom: entryFlareGeom,
      length: entryFlareGeom.length,
    });
    const entryConn = b.add({
      ...laneDefaults(),
      kind: "conn",
      laneWidth: CIRC_W,
      geom: giveWayGeom,
      length: giveWayGeom.length,
      control: "yield",
      conflicts: [junctionArcs[i]],
    });
    const exitGeom = new CubicBezierGeometry(
      exitJoin.x,
      exitJoin.y,
      exitJoin.x + exitTangent.x * CURVE_HANDLE,
      exitJoin.y + exitTangent.y * CURVE_HANDLE,
      exitMouth.x - Math.cos(exitHeading) * CURVE_HANDLE,
      exitMouth.y - Math.sin(exitHeading) * CURVE_HANDLE,
      exitMouth.x,
      exitMouth.y,
    );
    const exitConn = b.add({
      ...laneDefaults(),
      kind: "conn",
      laneWidth: CIRC_W,
      geom: exitGeom,
      length: exitGeom.length,
    });

    b.link(approach, entryFlare);
    b.link(entryFlare, entryConn);
    b.link(entryConn, interArcs[i]);
    b.link(previousArc, junctionArcs[i], 0.62); // continue around
    b.link(previousArc, exitConn, 0.38); // leave before the entry flare
    b.link(junctionArcs[i], interArcs[i]);
    b.link(exitConn, exitLeg);
    b.source(approach, cfg.armRate, "arm");

    // A tapered splitter island channels left-side entry and exit traffic and
    // keeps the give-way flare visually separate from the departing lane.
    const islandSideRadius = R + MOUTH + 12;
    b.addPolygonIsland([
      { x: rx * (R + 18), y: ry * (R + 18) },
      { x: rx * islandSideRadius + tx * 4.8, y: ry * islandSideRadius + ty * 4.8 },
      { x: rx * (R + MOUTH + 68), y: ry * (R + MOUTH + 68) },
      { x: rx * islandSideRadius - tx * 4.8, y: ry * islandSideRadius - ty * 4.8 },
    ]);
  }

  b.addIsland(0, 0, R - CIRC_W / 2);
  return b.finish(false);
}
