/** The map as the player drew it. This is all that is saved; everything else is worked out from it. */

export type RoadTypeId = "street" | "avenue" | "dual" | "motorway" | "slip" | "oneway" | "carriageway";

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
}

export const LANE = 3.6;
export const MPH = 0.44704;

export const ROAD_TYPES: Record<RoadTypeId, RoadType> = {
  street: { id: "street", name: "Street", about: "One lane each way, 30 mph", fwd: 1, back: 1, mph: 30, median: 0, rank: 2, inflow: 7 },
  avenue: { id: "avenue", name: "Avenue", about: "Two lanes each way, 40 mph", fwd: 2, back: 2, mph: 40, median: 0, rank: 3, inflow: 14 },
  dual: { id: "dual", name: "Dual carriageway", about: "Two lanes each way with a central strip, 60 mph", fwd: 2, back: 2, mph: 60, median: 3, rank: 4, inflow: 20 },
  motorway: { id: "motorway", name: "Motorway", about: "Three lanes each way, 70 mph. Use slip roads to join it", fwd: 3, back: 3, mph: 70, median: 4, rank: 6, inflow: 36 },
  slip: { id: "slip", name: "Slip road", about: "One lane, one way, 50 mph", fwd: 1, back: 0, mph: 50, median: 0, rank: 1, inflow: 8 },
  oneway: { id: "oneway", name: "One-way street", about: "Two lanes, one way, 30 mph", fwd: 2, back: 0, mph: 30, median: 0, rank: 2, inflow: 12 },
  carriageway: { id: "carriageway", name: "One-way motorway", about: "Three lanes, one way, 70 mph", fwd: 3, back: 0, mph: 70, median: 0, rank: 5, inflow: 32 },
};

export const roadHalfWidth = (t: RoadType): number =>
  (t.back ? t.median / 2 + t.fwd * LANE : (t.fwd * LANE) / 2) + (t.mph >= 60 ? 1.2 : 0.5);

export type Control = "priority" | "signals" | "roundabout";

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
}

export interface MapDoc {
  v: 2;
  name: string;
  next: number;
  nodes: NodeDoc[];
  roads: RoadDoc[];
}

export const emptyMap = (name = "My map"): MapDoc => ({ v: 2, name, next: 1, nodes: [], roads: [] });
