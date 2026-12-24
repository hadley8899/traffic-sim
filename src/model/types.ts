/** The map as the player drew it. This is all that is saved; everything else is worked out from it. */

export type RoadTypeId = "street" | "avenue" | "dual" | "motorway" | "slip" | "oneway" | "carriageway" | "rail";

export interface RoadType {
  id: RoadTypeId;
  name: string;
  /** Short description for the toolbar. */
  about: string;
  /** Lanes each way. `back` is 0 for one-way roads. */
  fwd: number;
  back: number;
  mph: number;
  /** Width of the strip down the middle, metres. */
  median: number;
  /** Which road gives way: the lower rank does. */
  rank: number;
  /** Cars a minute that a new entrance on this road starts with. */
  inflow: number;
  /** Thousands of pounds a metre, in challenges. */
  cost: number;
}

export const LANE = 3.6;
export const MPH = 0.44704;

export const ROAD_TYPES: Record<RoadTypeId, RoadType> = {
  street: { id: "street", name: "Street", about: "One lane each way, 30 mph", fwd: 1, back: 1, mph: 30, median: 0, rank: 2, inflow: 7, cost: 1 },
  avenue: { id: "avenue", name: "Avenue", about: "Two lanes each way, 40 mph", fwd: 2, back: 2, mph: 40, median: 0, rank: 3, inflow: 14, cost: 2 },
  dual: { id: "dual", name: "Dual carriageway", about: "Two lanes each way with a central strip, 60 mph", fwd: 2, back: 2, mph: 60, median: 3, rank: 4, inflow: 20, cost: 3 },
  motorway: { id: "motorway", name: "Motorway", about: "Three lanes each way, 70 mph. Use slip roads to join it", fwd: 3, back: 3, mph: 70, median: 4, rank: 6, inflow: 36, cost: 5 },
  slip: { id: "slip", name: "Slip road", about: "One lane, one way, 50 mph", fwd: 1, back: 0, mph: 50, median: 0, rank: 1, inflow: 8, cost: 1 },
  oneway: { id: "oneway", name: "One-way street", about: "Two lanes, one way, 30 mph", fwd: 2, back: 0, mph: 30, median: 0, rank: 2, inflow: 12, cost: 1 },
  carriageway: { id: "carriageway", name: "One-way motorway", about: "Three lanes, one way, 70 mph", fwd: 3, back: 0, mph: 70, median: 0, rank: 5, inflow: 32, cost: 3 },
  rail: { id: "rail", name: "Railway", about: "Trains cross roads at barriers, or over them on a bridge", fwd: 0, back: 0, mph: 60, median: 0, rank: 0, inflow: 0, cost: 2 },
};

export const roadHalfWidth = (t: RoadType): number =>
  t.id === "rail" ? 2.3 : (t.back ? t.median / 2 + t.fwd * LANE : (t.fwd * LANE) / 2) + (t.mph >= 60 ? 1.2 : 0.5);

export type Control = "priority" | "signals" | "roundabout";

/** Something to see at the end of a road. */
export const MARKS = ["homes", "offices", "stadium", "factory", "castle", "hospital", "farm", "funfair"] as const;
export type Mark = (typeof MARKS)[number];

export interface NodeDoc {
  id: number;
  x: number;
  y: number;
  /** How a junction works. Ignored where fewer than three roads meet. */
  control?: Control;
  /** Priority: which pair of roads goes first, counted from the automatic choice. */
  swap?: number;
  /** Lights: seconds of green, whether each road goes on its own, and whether they react to traffic. */
  green?: number;
  solo?: boolean;
  smart?: boolean;
  /** Roundabout: radius of the outside lane, metres. */
  radius?: number;
  /** Road end: cars a minute coming in, how popular it is as a destination, and exact shares if set. */
  inflow?: number;
  pull?: number;
  to?: Record<number, number>;
  name?: string;
  /** Road end: who lives or works there, which sets when they travel. */
  place?: "homes" | "work";
  /** Road end: what stands there. */
  mark?: Mark;
  /** Railway end: trains an hour. */
  trains?: number;
  /** A pedestrian crossing, where exactly two roads meet. */
  crossing?: boolean;
  /** Lane arrows set by hand: for each road coming in, the roads each lane may go to. */
  lanes?: Record<number, number[][]>;
}

export interface RoadDoc {
  id: number;
  a: number;
  b: number;
  type: RoadTypeId;
  /** The point a curve is pulled towards. */
  c?: { x: number; y: number } | null;
  /** On a bridge: crosses other roads without joining them. */
  bridge?: boolean;
  closed?: boolean;
  /** Speed limit, if it is not the usual one for this kind of road. */
  mph?: number;
}

export interface River {
  pts: { x: number; y: number }[];
  width: number;
}

export type LineKind = "bus" | "tram";
export const MOST_LINES = 12;
export const MOST_STOPS = 12;

/** A stop on a line. The first and last are road ends, and `at` says which. */
export interface StopDoc {
  x: number;
  y: number;
  at?: number;
}

/** A bus or tram line, there and back. */
export interface LineDoc {
  id: number;
  kind: LineKind;
  name?: string;
  /** Seconds between one and the next. */
  every: number;
  stops: StopDoc[];
}

export interface MapDoc {
  v: 2;
  name: string;
  next: number;
  nodes: NodeDoc[];
  roads: RoadDoc[];
  /** Roads can only cross these on a bridge. */
  rivers?: River[];
  lines?: LineDoc[];
}

export const emptyMap = (name = "My map"): MapDoc => ({ v: 2, name, next: 1, nodes: [], roads: [] });
