/** Saving, loading and sharing maps. Anything read back is checked before it is used. */
import { ROAD_TYPES, type MapDoc, type NodeDoc, type RoadDoc } from "./types";

const num = (v: unknown, min: number, max: number): number | undefined =>
  typeof v === "number" && Number.isFinite(v) ? Math.min(max, Math.max(min, v)) : undefined;

const FAR = 20000;

/** Returns a clean map, or null if this is not one. */
export function readMap(data: unknown): MapDoc | null {
  if (!data || typeof data !== "object") return null;
  const d = data as Record<string, unknown>;
  if (d.v !== 2 || !Array.isArray(d.nodes) || !Array.isArray(d.roads) || d.nodes.length > 3000 || d.roads.length > 3000) return null;
  const nodes: NodeDoc[] = [];
  const ids = new Set<number>();
  let top = 0;
  for (const raw of d.nodes as Record<string, unknown>[]) {
    const id = num(raw?.id, 0, 1e9);
    const x = num(raw?.x, -FAR, FAR);
    const y = num(raw?.y, -FAR, FAR);
    if (id === undefined || x === undefined || y === undefined || ids.has(id)) return null;
    ids.add(id);
    top = Math.max(top, id);
    const n: NodeDoc = { id, x, y };
    if (raw.control === "priority" || raw.control === "signals" || raw.control === "roundabout") n.control = raw.control;
    n.swap = num(raw.swap, 0, 100);
    n.green = num(raw.green, 4, 90);
    n.radius = num(raw.radius, 9, 60);
    n.inflow = num(raw.inflow, 0, 120);
    n.pull = num(raw.pull, 0, 10);
    if (typeof raw.solo === "boolean") n.solo = raw.solo;
    if (typeof raw.smart === "boolean") n.smart = raw.smart;
    if (typeof raw.name === "string") n.name = raw.name.slice(0, 40);
    if (raw.to && typeof raw.to === "object") {
      n.to = {};
      for (const [k, v] of Object.entries(raw.to)) {
        const share = num(v, 0, 100);
        if (Number.isInteger(Number(k)) && share !== undefined) n.to[Number(k)] = share;
      }
    }
    nodes.push(JSON.parse(JSON.stringify(n)) as NodeDoc);
  }
  const roads: RoadDoc[] = [];
  const roadIds = new Set<number>();
  for (const raw of d.roads as Record<string, unknown>[]) {
    const id = num(raw?.id, 0, 1e9);
    if (id === undefined || roadIds.has(id) || !ids.has(raw.a as number) || !ids.has(raw.b as number) || raw.a === raw.b) return null;
    if (typeof raw.type !== "string" || !Object.prototype.hasOwnProperty.call(ROAD_TYPES, raw.type)) return null;
    roadIds.add(id);
    top = Math.max(top, id);
    const r: RoadDoc = { id, a: raw.a as number, b: raw.b as number, type: raw.type as RoadDoc["type"] };
    const c = raw.c as { x?: unknown; y?: unknown } | null | undefined;
    const cx = num(c?.x, -FAR, FAR);
    const cy = num(c?.y, -FAR, FAR);
    if (cx !== undefined && cy !== undefined) r.c = { x: cx, y: cy };
    if (raw.bridge === true) r.bridge = true;
    if (raw.closed === true) r.closed = true;
    roads.push(r);
  }
  return { v: 2, name: typeof d.name === "string" && d.name.trim() ? d.name.slice(0, 60) : "My map", next: top + 1, nodes, roads };
}

const CURRENT = "traffic.map";
const SAVES = "traffic.saves";

function read(key: string): unknown {
  try {
    return JSON.parse(localStorage.getItem(key) ?? "null");
  } catch {
    return null;
  }
}

/** Returns false if the browser will not store it. */
function write(key: string, value: unknown): boolean {
  try {
    localStorage.setItem(key, JSON.stringify(value));
    return true;
  } catch {
    return false;
  }
}

export const loadCurrent = (): MapDoc | null => readMap(read(CURRENT));
export const saveCurrent = (m: MapDoc): boolean => write(CURRENT, m);

export function listSaves(): MapDoc[] {
  const all = read(SAVES);
  return Array.isArray(all) ? all.map(readMap).filter((m): m is MapDoc => !!m) : [];
}
/** Saves under the map's name, replacing one with the same name. */
export const keep = (m: MapDoc): boolean => write(SAVES, [m, ...listSaves().filter((o) => o.name !== m.name)].slice(0, 50));
export const forget = (name: string): boolean => write(SAVES, listSaves().filter((o) => o.name !== name));

export const bestScore = (name: string): number => {
  const all = read("traffic.best") as Record<string, number> | null;
  return typeof all?.[name] === "number" ? all[name] : 0;
};
export const setBestScore = (name: string, score: number): boolean => write("traffic.best", { ...(read("traffic.best") as object | null), [name]: score });

/** Shortens the map so it fits in a link. */
export async function toLink(m: MapDoc): Promise<string> {
  const short = JSON.stringify(m, (_, v: unknown) => (typeof v === "number" ? Math.round(v * 10) / 10 : v));
  const stream = new Blob([short]).stream().pipeThrough(new CompressionStream("deflate-raw"));
  const bytes = new Uint8Array(await new Response(stream).arrayBuffer());
  let text = "";
  for (const b of bytes) text += String.fromCharCode(b);
  return btoa(text).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

export async function fromLink(code: string): Promise<MapDoc | null> {
  try {
    if (code.length > 200000) return null;
    const bytes = Uint8Array.from(atob(code.replace(/-/g, "+").replace(/_/g, "/")), (c) => c.charCodeAt(0));
    const reader = new Blob([bytes]).stream().pipeThrough(new DecompressionStream("deflate-raw")).getReader();
    const decoder = new TextDecoder();
    let text = "";
    // A tiny link can unpack to something enormous, so stop early.
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      text += decoder.decode(value, { stream: true });
      if (text.length > 3_000_000) return null;
    }
    return readMap(JSON.parse(text));
  } catch {
    return null;
  }
}
