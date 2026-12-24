/** The rules of a challenge: what may not be changed, what it costs, and how it is marked. */
import type { Challenge } from "../model/challenges";
import { spent, tally } from "../model/cost";
import { roadPath, roadsAt } from "../model/edit";
import type { MapDoc } from "../model/types";
import { buildNetwork } from "../net/network";
import { findRoutes } from "../sim/routes";

export interface Trial {
  sum: number;
  count: number;
  /** Steps still to run. */
  left: number;
  total: number;
}

const rails = (m: MapDoc) => m.roads.filter((r) => r.type === "rail").reduce((sum, r) => sum + roadPath(m, r).length, 0);

/** Which road ends can be reached from which. */
function journeys(m: MapDoc): Set<string> {
  const net = buildNetwork(m);
  const routes = findRoutes(net);
  const out = new Set<string>();
  for (const from of net.gates) for (const to of net.gates) if (from !== to && from.enter && routes.get(to.node.id)?.[from.enter.idx]) out.add(`${from.node.id}>${to.node.id}`);
  return out;
}

export class Rules {
  private readonly before;
  private readonly fixed: { id: number; x: number; y: number; crossing: boolean }[];
  private readonly trips: Set<string>;
  private readonly railway: number;

  constructor(readonly challenge: Challenge) {
    const start = challenge.make();
    this.before = tally(start);
    this.fixed = start.nodes.filter((n) => n.crossing || roadsAt(start, n.id).length === 1).map((n) => ({ id: n.id, x: n.x, y: n.y, crossing: !!n.crossing }));
    this.trips = journeys(start);
    this.railway = rails(start);
  }

  cost(m: MapDoc): number {
    return spent(this.before, m);
  }

  owns(id: number): boolean {
    return this.fixed.some((f) => f.id === id);
  }

  /** Says why a change is not allowed, or nothing if it is fine. */
  broken(m: MapDoc): string {
    for (const f of this.fixed) {
      const n = m.nodes.find((o) => o.id === f.id);
      if (f.crossing && !n?.crossing) return "That crossing has to stay.";
      if (!n || !roadsAt(m, n.id).length) return "The road ends have to stay where they are.";
      if (Math.hypot(n.x - f.x, n.y - f.y) > 1) return f.crossing ? "That crossing has to stay where it is." : "The road ends have to stay where they are.";
    }
    if (rails(m) < this.railway - 5) return "The railway has to stay.";
    return "";
  }

  /** New road ends in a challenge bring no traffic, and nobody goes to them. */
  tidy(m: MapDoc): void {
    for (const n of m.nodes) if (!this.owns(n.id) && roadsAt(m, n.id).length === 1) Object.assign(n, { inflow: 0, pull: 0 });
  }

  /** Whether the trial can start. */
  notReady(m: MapDoc): string {
    if (this.cost(m) > this.challenge.money) return "You have spent too much. Undo something first.";
    const now = journeys(m);
    for (const t of this.trips) {
      if (now.has(t)) continue;
      const [from, to] = t.split(">").map((id) => m.nodes.find((n) => n.id === Number(id))?.name ?? "a road end");
      return `Nobody can get from ${from} to ${to}. Join them up first.`;
    }
    return "";
  }

  stars(flow: number): number {
    return this.challenge.stars.filter((s) => flow >= s).length;
  }
}
