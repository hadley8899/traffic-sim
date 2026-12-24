/** Talks to the scoreboard for the town of the day. The game works the same without it. */
export interface Board {
  day: string;
  players: number;
  /** The player's own place, once they have sent a score. */
  rank: number | null;
  best: number | null;
  scores: { name: string; trips: number; week: number; you: boolean }[];
}

const ME = "traffic.player";

/** A made-up secret that proves a score is ours, and the name we go by. */
export function player(): { id: string; name: string } {
  try {
    const p = JSON.parse(localStorage.getItem(ME) ?? "null") as { id?: unknown; name?: unknown } | null;
    if (typeof p?.id === "string" && typeof p.name === "string") return { id: p.id, name: p.name };
  } catch {
    // Start again with a new one.
  }
  return { id: makeId(), name: "" };
}

/** `crypto.randomUUID` is missing on pages without https. */
function makeId(): string {
  const b = [...crypto.getRandomValues(new Uint8Array(16))].map((x) => x.toString(16).padStart(2, "0")).join("");
  return `${b.slice(0, 8)}-${b.slice(8, 12)}-${b.slice(12, 16)}-${b.slice(16, 20)}-${b.slice(20)}`;
}

function isBoard(b: unknown): b is Board {
  const o = b as Board | null;
  return !!o && Array.isArray(o.scores) && typeof o.players === "number" && o.scores.every((s) => typeof s?.name === "string" && typeof s.trips === "number" && typeof s.week === "number");
}

/** Today's best, or null if the scoreboard cannot be reached. */
export async function loadBoard(day: string): Promise<Board | null> {
  try {
    const res = await fetch(`/api/daily?day=${day}`, { signal: AbortSignal.timeout(6000) });
    const body: unknown = await res.json();
    return res.ok && isBoard(body) ? body : null;
  } catch {
    return null;
  }
}

/** Sends a score. Returns the board, or a message to show. */
export async function sendScore(score: { day: string; trips: number; week: number }, name: string): Promise<Board | string> {
  const me = { ...player(), name: name.trim() };
  try {
    localStorage.setItem(ME, JSON.stringify(me));
  } catch {
    // Private browsing: the score still counts, but cannot be beaten under the same name.
  }
  try {
    const res = await fetch("/api/daily", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ ...score, ...me }), signal: AbortSignal.timeout(8000) });
    const body = (await res.json()) as unknown;
    if (res.ok && isBoard(body)) return body;
    const { error } = body as { error?: unknown };
    return typeof error === "string" ? error : "The scoreboard is not answering. Try again later.";
  } catch {
    return "The scoreboard is not answering. Try again later.";
  }
}

/** A result to paste to a friend: one square a week, by how cross the worst place got. */
export function shareText(o: { daily: string; trips: number; week: number; moods: number[]; place: string }): string {
  const day = new Date(`${o.daily}T12:00:00Z`).toLocaleDateString("en-GB", { day: "numeric", month: "long", timeZone: "UTC" });
  const squares = o.moods.map((m) => (m < 0.25 ? "🟩" : m < 0.55 ? "🟨" : m < 0.85 ? "🟧" : "🟥")).join("");
  return `Traffic Simulator, ${day}\n${o.trips} trips, week ${o.week}\n${squares}\n${o.place} lost patience. Can you do better?`;
}
