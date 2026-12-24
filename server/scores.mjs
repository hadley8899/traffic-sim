/**
 * The scoreboard for the town of the day. One small file with nothing to install: it needs only Node 22 or newer.
 *
 *   GET  /api/daily?day=2026-12-24            the best scores of a day, and how many played
 *   POST /api/daily {day, id, name, trips, week}   puts a score in, if it beats the player's last one
 *
 * `id` is a secret the browser makes up, so that a player can only change their own score. Only a hash of it is kept,
 * along with the name they chose. No addresses are stored.
 */
import { createHash } from "node:crypto";
import { createServer } from "node:http";
import { DatabaseSync } from "node:sqlite";
import { pathToFileURL } from "node:url";

const TOP = 10;
const KEEP_DAYS = 60;
/** More than this many trips a week cannot be done. */
const MOST_PER_WEEK = 260;
/** Scores one address may send in a minute. */
const PER_MINUTE = 12;

export const dayIn = (now) => new Intl.DateTimeFormat("en-CA", { timeZone: "Europe/London", year: "numeric", month: "2-digit", day: "2-digit" }).format(now);

/** Rude anywhere, even spelled out with dots. */
const RUDE = /f+u+c+k|n[i1]gg[e3a]|f[a4]gg[o0]t|h[i1]tl[e3]r|motherf/;
/** Rude as a word, but found inside innocent ones such as Scunthorpe. */
const RUDE_WORD = /^(sh[i1]t+(e|y|s)?|c+u+n+t+s?|b[i1]tch(es)?|wh[o0]res?|sluts?|r[a4]p(e|ist)s?|tw[a4]ts?|w[a4]nk(er|ers)?|p[a4]ki(s)?|n[a4]z[i1]s?|r[e3]t[a4]rds?)$/;

/** Tidies a name up, or returns "" if it will not do. */
export function cleanName(raw) {
  if (typeof raw !== "string") return "";
  const name = raw.normalize("NFKC").replace(/[^\p{L}\p{N} .,'!?&_-]/gu, "").replace(/\s+/g, " ").trim().slice(0, 20).trim();
  const low = name.toLowerCase();
  const all = low.replace(/[^a-z0-9]/g, "");
  const rude = RUDE.test(all) || RUDE_WORD.test(all) || low.split(/[^a-z0-9]+/).some((w) => RUDE_WORD.test(w));
  return !/[\p{L}\p{N}]/u.test(name) || rude ? "" : name;
}

const whole = (v, min, max) => Number.isInteger(v) && v >= min && v <= max;

export function makeServer(file, now = () => new Date()) {
  const db = new DatabaseSync(file);
  db.exec(`
    PRAGMA journal_mode = WAL;
    CREATE TABLE IF NOT EXISTS scores (
      day TEXT NOT NULL, player TEXT NOT NULL, name TEXT NOT NULL, trips INTEGER NOT NULL, week INTEGER NOT NULL, sent TEXT NOT NULL,
      PRIMARY KEY (day, player)
    ) STRICT;
    CREATE INDEX IF NOT EXISTS best ON scores (day, trips DESC, sent);
  `);
  const top = db.prepare("SELECT name, trips, week, player FROM scores WHERE day = ? ORDER BY trips DESC, sent LIMIT ?");
  const count = db.prepare("SELECT count(*) AS n FROM scores WHERE day = ?");
  const mine = db.prepare("SELECT trips, sent FROM scores WHERE day = ? AND player = ?");
  const above = db.prepare("SELECT count(*) AS n FROM scores WHERE day = ? AND (trips > ? OR (trips = ? AND sent < ?))");
  const put = db.prepare(`INSERT INTO scores (day, player, name, trips, week, sent) VALUES (?, ?, ?, ?, ?, ?)
    ON CONFLICT (day, player) DO UPDATE SET name = excluded.name,
      week = CASE WHEN excluded.trips > trips THEN excluded.week ELSE week END,
      sent = CASE WHEN excluded.trips > trips THEN excluded.sent ELSE sent END,
      trips = max(trips, excluded.trips)`);
  const clear = db.prepare("DELETE FROM scores WHERE day < ?");

  const board = (day, player = "") => {
    const me = player ? mine.get(day, player) : undefined;
    return {
      day,
      players: count.get(day).n,
      rank: me ? above.get(day, me.trips, me.trips, me.sent).n + 1 : null,
      best: me?.trips ?? null,
      scores: top.all(day, TOP).map((s) => ({ name: s.name, trips: s.trips, week: s.week, you: s.player === player })),
    };
  };

  let sent = new Map();
  let minute = 0;
  const tooMany = (who) => {
    const m = Math.floor(now().getTime() / 60000);
    if (m !== minute) {
      minute = m;
      sent = new Map();
    }
    sent.set(who, (sent.get(who) ?? 0) + 1);
    return sent.get(who) > PER_MINUTE;
  };

  const server = createServer((req, res) => {
    const reply = (code, body) => {
      res.writeHead(code, { "content-type": "application/json", "cache-control": "no-store", "x-content-type-options": "nosniff" });
      res.end(JSON.stringify(body));
    };
    const url = new URL(req.url ?? "/", "http://localhost");
    if (url.pathname !== "/api/daily") return reply(404, { error: "Nothing here." });
    if (req.method === "GET") {
      const day = url.searchParams.get("day") ?? dayIn(now());
      if (!/^\d{4}-\d\d-\d\d$/.test(day)) return reply(400, { error: "That is not a day." });
      return reply(200, board(day));
    }
    if (req.method !== "POST") return reply(405, { error: "Not allowed." });
    if (!String(req.headers["content-type"]).startsWith("application/json")) return reply(415, { error: "Send JSON." });
    if (tooMany(String(req.headers["cf-connecting-ip"] ?? req.headers["x-real-ip"] ?? req.socket.remoteAddress))) return reply(429, { error: "Too many scores at once. Try again in a minute." });
    let text = "";
    let over = false;
    req.setEncoding("utf8");
    req.on("data", (d) => {
      if (over) return;
      text += d;
      if (text.length > 1000) {
        over = true;
        reply(413, { error: "Too long." });
        req.destroy();
      }
    });
    req.on("end", () => {
      if (over) return;
      let s;
      try {
        s = JSON.parse(text);
      } catch {
        return reply(400, { error: "That is not a score." });
      }
      // A game started before midnight may finish after it.
      const days = [dayIn(now()), dayIn(new Date(now().getTime() - 86400000))];
      if (!days.includes(s?.day)) return reply(400, { error: "That town has closed." });
      if (typeof s.id !== "string" || !/^[0-9a-f-]{36}$/.test(s.id) || !whole(s.week, 1, 99) || !whole(s.trips, 0, s.week * MOST_PER_WEEK)) return reply(400, { error: "That is not a score." });
      const name = cleanName(s.name);
      if (!name) return reply(422, { error: "Please choose another name." });
      const player = createHash("sha256").update(s.id).digest("hex");
      put.run(s.day, player, name, s.trips, s.week, now().toISOString());
      clear.run(dayIn(new Date(now().getTime() - KEEP_DAYS * 86400000)));
      reply(200, board(s.day, player));
    });
  });
  server.requestTimeout = 10000;
  server.on("close", () => db.close());
  return server;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const port = Number(process.env.PORT ?? 18790);
  makeServer(process.env.SCORES ?? "scores.db").listen(port, "127.0.0.1", () => console.log(`Scoreboard on http://127.0.0.1:${port}`));
}
