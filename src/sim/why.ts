/**
 * Finds out what a queue is really waiting for. The car in front is hardly ever the answer, so this follows the queue
 * from car to car, through as many junctions as it takes, until it gets to something that is not just more traffic.
 */
import type { Pt } from "../model/geometry";
import type { Junction, Seg } from "../net/network";
import type { Simulation } from "./simulation";
import type { Vehicle } from "./vehicle";

export type Cause = "light" | "gap" | "right" | "ring" | "people" | "train" | "broken" | "trouble" | "lane" | "knot" | "stop" | "busy";

export interface Culprit {
  cause: Cause;
  /** The junction to blame, or null if it happens along a road. */
  junction: Junction | null;
  /** Where to look. */
  at: Pt;
  /** The car at the very front. */
  head: Vehicle;
}

export interface Jam extends Culprit {
  /** How many slow cars it is holding up. */
  cars: Vehicle[];
}

/** Slower than this is stuck, m/s. */
export const SLOW = 1.5;
/** A car this far behind the next one is not waiting for it, metres. */
const NEAR = 14;

const spot = (sim: Simulation, c: Vehicle): Pt => sim.poseOf(c, 0);

function ends(sim: Simulation, c: Vehicle, cause: Cause, junction: Junction | null = null): Culprit {
  return { cause, junction, at: junction ? junction.node : spot(sim, c), head: c };
}

const lastOf = (s: Seg): Vehicle | undefined => s.cars[s.cars.length - 1];

/** The next queue along: somebody standing further up this lane, or on the road after the junction. */
function further(c: Vehicle): Vehicle | undefined {
  const after = c.plan.find((s) => s.kind === "lane") ?? c.next?.lanes[Math.min(c.seg.lane, c.next.lanes.length - 1)];
  const here = c.seg.cars.slice(0, Math.max(0, c.seg.cars.indexOf(c)));
  return [...here].reverse().find((u) => u.v < SLOW) ?? (after === c.seg ? undefined : after?.cars.findLast((u) => u !== c && u.v < SLOW));
}

/** The car this one is waiting for, or the end of the story. */
function follow(sim: Simulation, c: Vehicle): Vehicle | Culprit {
  if (c.broken > sim.time) return ends(sim, c, "broken");
  if (c.run?.until) return ends(sim, c, "stop");
  const blocks = sim.mischief.blocks;
  if (blocks.some((b) => (b.seg === c.seg && b.s > c.s - 1 && b.s - c.s < NEAR) || (c.plan.includes(b.seg) && c.seg.len - c.s + b.s < NEAR))) return ends(sim, c, "trouble");
  const ahead = c.seg.cars[c.seg.cars.indexOf(c) - 1];
  if (ahead && ahead.s - ahead.spec.length - c.s < NEAR) return ahead;

  // Already on the junction.
  const held = c.holds.find((h) => h.pending.length);
  if (held) {
    // Waiting in the middle to turn right. If whoever is coming cannot move either, blame what stops them.
    const other = held.pending.flatMap((x) => x.other.holders).find((u) => u !== c && u.v < SLOW);
    return other ?? ends(sim, c, "right", held.turn.junction);
  }
  const turn = c.seg.kind === "lane" ? c.plan[0] : (c.plan.find((s) => s.kind === "turn") ?? null);
  const j = turn?.junction ?? c.seg.junction;
  if (!j) {
    // Out of its lane, right at the end of the road.
    const at = c.seg.link ? (sim.net.junctions.get(c.seg.link.to) ?? null) : null;
    if (c.wants && c.seg.len - c.s < 15) return ends(sim, c, "lane", at);
    return further(c) ?? ends(sim, c, at && at.arms.length > 1 ? usual(at) : "busy", at);
  }
  if (c.seg.kind !== "lane" || c.holds.some((h) => h.turn === turn)) {
    // Moving across, so it can only be behind somebody.
    for (const s of c.plan) {
      const u = lastOf(s);
      if (u && u !== c) return u;
    }
    const beside = [c.seg, turn].flatMap((s) => s?.beside ?? []).flatMap((b) => b.other.cars).find((u) => u !== c && u.v < SLOW);
    if (beside) return beside;
    const inWay = c.holds.flatMap((h) => h.turn.conflicts).flatMap((x) => x.other.holders).find((u) => u !== c && u.v < SLOW);
    if (inWay) return inWay;
  }
  if (c.why === "light") return ends(sim, c, "light", j);
  if (c.why === "train") return ends(sim, c, "train", j);
  if (c.why === "people") return ends(sim, c, "people", j);
  if (c.why === "queue") {
    const beside = turn?.beside.flatMap((b) => b.other.holders).find((u) => u !== c && u.v < SLOW);
    return beside ?? ends(sim, c, "right", j);
  }
  if (c.why === "full" && turn) {
    // No room on the far side, so carry on from the back of that queue.
    const out = turn.to!.kind === "lane" ? turn.to! : c.next?.lanes[Math.min(turn.lane, c.next.lanes.length - 1)];
    const u = out && lastOf(out);
    if (u && u.v < 4 && u.s - u.spec.length < 30) return u;
    return further(c) ?? ends(sim, c, usual(j), j);
  }
  if (c.why === "gap") {
    // Whoever is in the way may be stuck as well.
    const inWay = turn?.conflicts.flatMap((x) => x.other.cars).find((u) => u !== c && u.v < 0.3);
    return inWay ?? ends(sim, c, j.ring ? "ring" : "gap", j);
  }
  return further(c) ?? ends(sim, c, usual(j), j);
}

/** The queue is moving off, but it was this junction that made it. */
const usual = (j: Junction): Cause => (j.signal ? "light" : j.ring ? "ring" : j.rail ? "train" : j.walk ? "people" : j.control === "priority" ? "gap" : "busy");

const isCulprit = (v: Vehicle | Culprit): v is Culprit => "cause" in v;

/** Why this car is not moving, and the cars in between, starting with this one. */
export function why(sim: Simulation, car: Vehicle, known?: Map<Vehicle, Culprit>): { culprit: Culprit; chain: Vehicle[] } {
  const chain = [car];
  let c = car;
  for (;;) {
    const done = known?.get(c);
    if (done) return { culprit: done, chain };
    const next = follow(sim, c);
    if (isCulprit(next)) return { culprit: next, chain };
    if (chain.includes(next)) return { culprit: ends(sim, next, "knot", next.seg.junction ?? next.plan[0]?.junction ?? sim.net.junctions.get(next.link.to) ?? null), chain };
    // The front of the queue is on the move, so it is only slow going.
    if (next.v > 4) {
      const on = further(next);
      if (on && !chain.includes(on)) {
        chain.push(on);
        c = on;
        continue;
      }
      const j = next.seg.junction ?? next.plan[0]?.junction ?? c.seg.junction ?? c.plan[0]?.junction ?? null;
      return { culprit: ends(sim, c, j ? usual(j) : "busy", j), chain };
    }
    chain.push(next);
    c = next;
  }
}

/** Every jam on the map, worst first, each with all the cars it holds up. */
export function jams(sim: Simulation): Jam[] {
  const known = new Map<Vehicle, Culprit>();
  const out = new Map<unknown, Jam>();
  for (const c of sim.cars) {
    if (c.v >= SLOW || c === sim.wheel?.car) continue;
    const { culprit, chain } = why(sim, c, known);
    for (const u of chain) known.set(u, culprit);
    if (culprit.cause === "busy") continue;
    const key = culprit.junction ?? culprit.head;
    const jam = out.get(key);
    if (jam) jam.cars.push(c);
    else out.set(key, { ...culprit, cars: [c] });
  }
  // A junction can hold cars up in more than one way. Go by what stops most of them.
  for (const jam of out.values()) {
    const count = new Map<Cause, Culprit & { n: number }>();
    for (const c of jam.cars) {
      const k = known.get(c)!;
      const was = count.get(k.cause);
      if (was) was.n++;
      else count.set(k.cause, { ...k, n: 1 });
    }
    const { cause, head } = [...count.values()].reduce((a, b) => (b.n > a.n ? b : a));
    Object.assign(jam, { cause, head });
  }
  return [...out.values()].sort((a, b) => b.cars.length - a.cars.length);
}

/** What to tell the player: what is wrong, and something to try. */
export function advice({ cause, junction: j }: Culprit): { what: string; tip: string } {
  const roads = j?.arms.length ?? 0;
  const n = j?.node;
  switch (cause) {
    case "light":
      if (n?.solo) return { what: "Each road waits its turn at these lights.", tip: "Turn off One road at a time, so that opposite roads go together." };
      if ((n?.green ?? 14) < 20 && roads > 3) return { what: "The queue at these lights does not clear in one green.", tip: "Try a longer green light, a roundabout, or more lanes on the busiest road." };
      return { what: "There is more traffic than these lights can let through.", tip: "Widen the busiest road, or give people another way round." };
    case "gap":
      return { what: "Drivers here have to wait for a gap, and there are hardly any.", tip: "Try lights or a roundabout, or change which road goes first." };
    case "right":
      return { what: "Someone waiting to turn right is in everybody's way.", tip: "Give turning right its own lane, or let one road go at a time." };
    case "ring":
      return { what: "This roundabout is full.", tip: j?.ring && j.ring.r < 25 ? "Make it bigger, or bring in two lanes." : "Try lights, or a bridge over the top for the busiest road." };
    case "people":
      return { what: "Traffic has stopped for people crossing.", tip: "Move the crossing to a quieter road, or give traffic a way round." };
    case "train":
      return { what: "The level crossing is shut.", tip: "Draw a bridge along the top of the road." };
    case "broken":
      return { what: "Something has broken down.", tip: "Click it to get it going again. It will not take long." };
    case "trouble":
      return { what: "Something unusual is in the road.", tip: "It will pass." };
    case "stop":
      return { what: "A bus or tram is letting people on and off.", tip: "It will only be a few seconds. Two lanes give everyone else a way past." };
    case "lane":
      return { what: "Drivers are in the wrong lane and cannot get across.", tip: "Change the lane arrows, or make the road longer so there is time to move over." };
    case "knot":
      return { what: "Everyone here is waiting for everyone else.", tip: "Give the way out more room, or turn some of the traffic away sooner." };
    default:
      return { what: "Nothing is wrong. It is just slow going.", tip: "It should clear by itself." };
  }
}
