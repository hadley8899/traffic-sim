/** Saving, loading and sharing maps. Anything read back is checked before it is used. */
import { MARKS, MOST_LINES, MOST_STOPS, ROAD_TYPES, type LineDoc, type Mark, type MapDoc, type NodeDoc, type River, type RoadDoc } from "./types";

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
    if (raw.place === "homes" || raw.place === "work") n.place = raw.place;
    if (MARKS.includes(raw.mark as Mark)) n.mark = raw.mark as Mark;
    n.trains = num(raw.trains, 0, 120);
    if (raw.crossing === true) n.crossing = true;
    if (raw.lanes && typeof raw.lanes === "object") {
      n.lanes = {};
      for (const [k, v] of Object.entries(raw.lanes)) {
        if (Number.isInteger(Number(k)) && Array.isArray(v) && v.length <= 6 && v.every((l) => Array.isArray(l) && l.length <= 20 && l.every(Number.isInteger))) n.lanes[Number(k)] = v as number[][];
      }
    }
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
    const mph = num(raw.mph, 10, 80);
    if (mph !== undefined) r.mph = mph;
    roads.push(r);
  }
  const rivers: River[] = [];
  for (const raw of Array.isArray(d.rivers) ? (d.rivers.slice(0, 10) as Record<string, unknown>[]) : []) {
    const width = num(raw?.width, 5, 200);
    if (width === undefined || !Array.isArray(raw.pts) || raw.pts.length < 2 || raw.pts.length > 200) return null;
    const pts = (raw.pts as Record<string, unknown>[]).map((p) => ({ x: num(p?.x, -FAR, FAR), y: num(p?.y, -FAR, FAR) }));
    if (pts.some((p) => p.x === undefined || p.y === undefined)) return null;
    rivers.push({ pts: pts as River["pts"], width });
  }
  const lines: LineDoc[] = [];
  for (const raw of Array.isArray(d.lines) ? (d.lines.slice(0, MOST_LINES) as Record<string, unknown>[]) : []) {
    const id = num(raw?.id, 0, 1e9);
    const every = num(raw?.every, 20, 300);
    if (id === undefined || every === undefined || (raw.kind !== "bus" && raw.kind !== "tram") || !Array.isArray(raw.stops) || raw.stops.length < 2 || raw.stops.length > MOST_STOPS || lines.some((l) => l.id === id)) continue;
    const stops = (raw.stops as Record<string, unknown>[]).map((s) => ({ x: num(s?.x, -FAR, FAR), y: num(s?.y, -FAR, FAR), ...(Number.isInteger(s?.at) && { at: s.at as number }) }));
    if (stops.some((s) => s.x === undefined || s.y === undefined)) continue;
    top = Math.max(top, id);
    lines.push({ id, kind: raw.kind, every, stops: stops as LineDoc["stops"], ...(typeof raw.name === "string" && raw.name && { name: raw.name.slice(0, 30) }) });
  }
  return { v: 2, ...(rivers.length && { rivers }), ...(lines.length && { lines }), name: typeof d.name === "string" && d.name.trim() ? d.name.slice(0, 60) : "My map", next: top + 1, nodes, roads };
}

const CURRENT = "traffic.map";
const SAVES = "traffic.saves";
const MOST = 50;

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

/** Whether the player has changed their map since opening it, or null if that was never noted. */
export const touched = (): boolean | null => {
  const t = read("traffic.touched");
  return typeof t === "boolean" ? t : null;
};
export const setTouched = (on: boolean): boolean => write("traffic.touched", on);

export function listSaves(): MapDoc[] {
  const all = read(SAVES);
  return Array.isArray(all) ? all.map(readMap).filter((m): m is MapDoc => !!m) : [];
}
/** Saves under the map's name, replacing one with the same name. */
export const keep = (m: MapDoc): boolean => write(SAVES, [m, ...listSaves().filter((o) => o.name !== m.name)].slice(0, MOST));
/** Saves under a name of its own, replacing nothing. Returns the name, or nothing if there is no room. */
export function keepBeside(m: MapDoc): string {
  const all = listSaves();
  const twin = all.find((o) => JSON.stringify({ ...o, next: 0 }) === JSON.stringify({ ...readMap(m)!, next: 0 }));
  if (twin) return twin.name;
  if (all.length >= MOST) return "";
  let name = m.name;
  for (let i = 2; all.some((o) => o.name === name); i++) name = `${m.name.slice(0, 54)} ${i}`;
  return write(SAVES, [{ ...m, name }, ...all]) ? name : "";
}
export const forget = (name: string): boolean => write(SAVES, listSaves().filter((o) => o.name !== name));

export const bestScore = (name: string): number => {
  const all = read("traffic.best") as Record<string, number> | null;
  return typeof all?.[name] === "number" ? all[name] : 0;
};
export const setBestScore = (name: string, score: number): boolean => write("traffic.best", { ...(read("traffic.best") as object | null), [name]: score });

/** Stars won, by challenge. */
export const starsWon = (): Record<string, number> => {
  const all = read("traffic.stars");
  if (!all || typeof all !== "object") return {};
  return Object.fromEntries(Object.entries(all).filter(([, v]) => typeof v === "number" && v >= 0 && v <= 3));
};
export const winStars = (id: string, stars: number): boolean => write("traffic.stars", { ...starsWon(), [id]: Math.max(stars, starsWon()[id] ?? 0) });
/** Roads built so far in a challenge. */
export const loadWork = (id: string): MapDoc | null => readMap(read(`traffic.work.${id}`));
export const saveWork = (id: string, m: MapDoc): boolean => write(`traffic.work.${id}`, m);

/** A game of Boom Town in progress. The game checks what is in it before using it. */
export const loadRun = (): { state: unknown; map: MapDoc } | null => {
  const run = read("traffic.boom.run") as { state?: unknown; map?: unknown } | null;
  const map = readMap(run?.map);
  return run && map ? { state: run.state, map } : null;
};
export const saveRun = (state: unknown, map: MapDoc): boolean => write("traffic.boom.run", { state, map });
export const endRun = (): boolean => write("traffic.boom.run", null);

/** Best scores in the games, by name. */
export const record = (game: string): number => {
  const all = read("traffic.records") as Record<string, number> | null;
  return typeof all?.[game] === "number" ? all[game] : 0;
};
/** Keeps a score if it beats the last one, and says whether it did. */
export const setRecord = (game: string, score: number): boolean => {
  if (score <= record(game)) return false;
  write("traffic.records", { ...(read("traffic.records") as object | null), [game]: score });
  return true;
};

/** Points earned from goals in Boom Town. */
export const townPoints = (): number => {
  const n = read("traffic.town");
  return typeof n === "number" && n >= 0 && Number.isInteger(n) ? n : 0;
};
export const addPoints = (n: number): boolean => write("traffic.town", townPoints() + n);

export const badgesWon = (): string[] => {
  const all = read("traffic.badges");
  return Array.isArray(all) ? all.filter((b): b is string => typeof b === "string") : [];
};
export const winBadge = (id: string): boolean => write("traffic.badges", [...badgesWon().filter((b) => b !== id), id]);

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
