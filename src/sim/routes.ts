/** Quickest way from every road to every exit, given how the traffic is moving. */
import type { Gate, Link, Network } from "../net/network";

export interface Way {
  next: Link | null;
  time: number;
}

export type Routes = Map<number, (Way | undefined)[]>;

/** Seconds to drive a road now. Never quite zero flow, so a jam is avoided rather than impossible. */
export const linkTime = (l: Link): number => l.len / l.speed / Math.max(0.12, l.flow);

export function findRoutes(net: Network): Routes {
  const back: { from: Link; cost: number }[][] = net.links.map(() => []);
  for (const l of net.links) for (const n of l.next) back[n.link.idx].push({ from: l, cost: n.cost });
  const time = net.links.map(linkTime);
  const routes: Routes = new Map();
  for (const gate of net.gates) if (gate.exit && !gate.exit.road.closed) routes.set(gate.node.id, search(gate, back, time, net.links.length));
  return routes;
}

function search(gate: Gate, back: { from: Link; cost: number }[][], time: number[], size: number): (Way | undefined)[] {
  const ways: (Way | undefined)[] = new Array(size);
  const done = new Uint8Array(size);
  const open: Link[] = [gate.exit!];
  ways[gate.exit!.idx] = { next: null, time: time[gate.exit!.idx] };
  while (open.length) {
    let at = 0;
    for (let i = 1; i < open.length; i++) if (ways[open[i].idx]!.time < ways[open[at].idx]!.time) at = i;
    const link = open[at];
    open[at] = open[open.length - 1];
    open.pop();
    if (done[link.idx]) continue;
    done[link.idx] = 1;
    const here = ways[link.idx]!.time;
    for (const { from, cost } of back[link.idx]) {
      const total = here + cost + time[from.idx];
      const old = ways[from.idx];
      if (old && old.time <= total) continue;
      ways[from.idx] = { next: link, time: total };
      open.push(from);
    }
  }
  return ways;
}
