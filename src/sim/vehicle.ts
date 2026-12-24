import type { Conflict, Link, Seg } from "../net/network";
import type { Run } from "./transit";

export interface Hold {
  turn: Seg;
  /** The car's distance reading when its front crosses the start of the turn. */
  start: number;
  /** Claims are numbered: when in doubt, the earlier one goes first. */
  order: number;
  /** Streams it still has to give way to, and where on the turn it waits for them. */
  pending: Conflict[];
  stop: number;
}

export type Kind = "car" | "van" | "bus" | "lorry" | "ambulance" | "taxi" | "tram";

export interface VehicleSpec {
  kind: Kind;
  length: number;
  width: number;
  accel: number;
  /** How fast it likes to go, against the speed limit. */
  pace: number;
  share: number;
}

export const VEHICLES: Record<Kind, VehicleSpec> = {
  car: { kind: "car", length: 4.5, width: 1.9, accel: 2.0, pace: 1, share: 0.78 },
  van: { kind: "van", length: 5.8, width: 2.1, accel: 1.7, pace: 0.97, share: 0.12 },
  bus: { kind: "bus", length: 11, width: 2.5, accel: 1.1, pace: 0.85, share: 0.03 },
  lorry: { kind: "lorry", length: 12.5, width: 2.5, accel: 0.9, pace: 0.82, share: 0.07 },
  ambulance: { kind: "ambulance", length: 6, width: 2.1, accel: 2.4, pace: 1.35, share: 0 },
  taxi: { kind: "taxi", length: 4.5, width: 1.9, accel: 2.4, pace: 1, share: 0 },
  tram: { kind: "tram", length: 18, width: 2.5, accel: 1.3, pace: 0.9, share: 0 },
};

export interface Vehicle {
  id: number;
  spec: VehicleSpec;
  colour: number;
  /** Personal pace, around 1. */
  mood: number;
  seg: Seg;
  /** Front bumper, metres along the segment. */
  s: number;
  v: number;
  a: number;
  /** Total metres driven. */
  odo: number;
  /** Seconds the trip so far would take on empty roads. */
  free: number;
  /** Segments just left, newest first, so the back of the car follows the front. */
  trail: Seg[];
  /** What comes next: a turn, then a lane, and so on. */
  plan: Seg[];
  holds: Hold[];
  /** The road it is on or heading for, and the one after. */
  link: Link;
  next: Link | null;
  /** The node it wants to reach, and where it came from. */
  dest: number;
  origin: number;
  born: number;
  /** Sideways slide left over from a lane change, metres to the left. */
  slide: number;
  /** The lane it is still partly in while changing. */
  ghost: Seg | null;
  laneWait: number;
  /** The lane it is trying to get into, if any. */
  wants: Seg | null;
  /** What it is waiting for at a junction. */
  why: "" | "light" | "gap" | "full" | "queue" | "train" | "people";
  /** When it first stopped at the line, or -1. */
  waiting: number;
  stuck: number;
  /** Cannot go because there is no room past the junction. */
  boxed: boolean;
  /** Broken down until this time. */
  broken: number;
  /** Pulled over until this time, to let an ambulance by. */
  aside: number;
  /** How far it has moved over within its lane, metres to the left. */
  lean: number;
  /** The bus or tram line it is running on, if any. */
  run: Run | null;
}
