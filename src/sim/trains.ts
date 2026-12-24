/** Runs the trains, and shuts level crossings for them. */
import type { Pose } from "../model/geometry";
import type { Junction, Network, Track } from "../net/network";

export const CARRIAGE = 20;
const TOP = 25;
const BRAKE = 1.7;
/** Seconds of warning before a train reaches a crossing. */
const WARNING = 9;

export interface Train {
  id: number;
  track: Track;
  /** Front of the train, metres along the track in its own direction. */
  s: number;
  v: number;
  /** Runs from the far end of the track. */
  back: boolean;
  carriages: number;
  colour: number;
}

export class Trains {
  list: Train[] = [];
  private due = new Map<number, number>();
  private nextId = 1;

  /** Keeps trains on lines that are still there. */
  setNetwork(net: Network): void {
    this.list = this.list.filter((t) => {
      const track = net.tracks.find((o) => o.id === t.track.id);
      if (!track) return false;
      const near = track.path.nearest(trackPose(t.track, t, 0));
      if (near.d > 30) return false;
      if (t.s < t.track.path.length) t.s = t.back ? track.path.length - near.s : near.s;
      t.track = track;
      return true;
    });
  }

  step(net: Network, dt: number, random: () => number, onTrain: () => void): void {
    for (const track of net.tracks) {
      const perHour = Math.max(track.ends[0].trains ?? 40, track.ends[1].trains ?? 40);
      let due = this.due.get(track.id) ?? 8 + random() * 15;
      due -= dt;
      if (perHour > 0 && due <= 0) {
        // One train at a time: it is a single line.
        if (this.list.some((t) => t.track === track)) due = 4;
        else {
          this.list.push({ id: this.nextId++, track, s: 0, v: TOP, back: random() < 0.5, carriages: 3 + Math.floor(random() * 3), colour: Math.floor(random() * 4) });
          due = (3600 / perHour) * (0.8 + random() * 0.4);
        }
      }
      this.due.set(track.id, due);
    }
    for (const j of net.junctions.values()) if (j.rail) j.shut = false;
    for (const t of this.list) {
      let want = TOP;
      const long = t.carriages * CARRIAGE;
      for (const x of t.track.crossings) {
        const at = t.back ? t.track.path.length - x.s : x.s;
        const gap = at - t.s;
        if (gap > -long - 5 && gap < TOP * WARNING) {
          if (!x.junction.shut && gap > TOP * (WARNING - 0.05)) onTrain();
          x.junction.shut = true;
        }
        // A driver who sees somebody stuck on the crossing brakes hard.
        if (gap > 4 && gap < (t.v * t.v) / (2 * BRAKE) + 25 && blocked(x.junction)) want = Math.min(want, Math.sqrt(Math.max(0, 2 * BRAKE * (gap - 12))));
      }
      t.v += Math.max(-BRAKE * 1.6 * dt, Math.min(0.8 * dt, want - t.v));
      t.v = Math.max(0, t.v);
      t.s += t.v * dt;
    }
    this.list = this.list.filter((t) => t.s - t.carriages * CARRIAGE < t.track.path.length);
  }
}

const blocked = (j: Junction): boolean => j.turns.some((t) => t.cars.some((c) => c.v < 2) || t.tails.some((c) => c.car.v < 2));

/** A place on a train, measured back from its front. Runs on in a straight line past the ends of the track. */
export function trackPose(track: Track, t: Pick<Train, "s" | "back">, behind: number): Pose {
  const len = track.path.length;
  const s = t.back ? len - (t.s - behind) : t.s - behind;
  const p = track.path.at(Math.max(0, Math.min(len, s)));
  const over = s < 0 ? s : s > len ? s - len : 0;
  return { x: p.x + Math.cos(p.h) * over, y: p.y + Math.sin(p.h) * over, h: t.back ? p.h + Math.PI : p.h };
}
