import type { AddressInfo } from "node:net";
import { afterAll, beforeAll, beforeEach, expect, it } from "vitest";
// @ts-expect-error It is plain JavaScript, so that the server can run it as it is.
import { cleanName, makeServer } from "./scores.mjs";

let time = new Date("2026-12-24T12:00:00Z");
const server = makeServer(":memory:", () => time);
let at = "";
const id = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
const send = async (body: object, headers: Record<string, string> = {}) => {
  const res = await fetch(at, { method: "POST", headers: { "content-type": "application/json", ...headers }, body: JSON.stringify({ day: "2026-12-24", id: id(1), name: "Ann", trips: 100, week: 5, ...body }) });
  return { code: res.status, body: await res.json() };
};
const see = async (day = "2026-12-24") => (await fetch(`${at}?day=${day}`)).json();

beforeAll(async () => {
  await new Promise<void>((done) => server.listen(0, "127.0.0.1", done));
  at = `http://127.0.0.1:${(server.address() as AddressInfo).port}/api/daily`;
});
afterAll(() => void server.close());
beforeEach(() => void (time = new Date(time.getTime() + 61000)));

it("ranks players by trips and keeps only their best", async () => {
  await send({});
  await send({ id: id(2), name: "Bob", trips: 140, week: 7 });
  expect((await send({ trips: 90, week: 4 })).body).toMatchObject({ rank: 2, best: 100, players: 2 });
  const { body } = await send({ trips: 200, week: 8, name: "Annie" });
  expect(body.rank).toBe(1);
  expect(body.scores).toEqual([{ name: "Annie", trips: 200, week: 8, you: true }, { name: "Bob", trips: 140, week: 7, you: false }]);
  expect((await see()).scores.some((s: { you: boolean }) => s.you)).toBe(false);
  expect(JSON.stringify(await see())).not.toContain(id(1));
});

it("turns down nonsense", async () => {
  for (const bad of [{ trips: 1e6 }, { trips: 1.5 }, { trips: -1 }, { week: 0 }, { id: "me" }, { day: "2026-12-20" }, { day: "2027-01-01" }, { trips: "9" }]) expect((await send(bad)).code, JSON.stringify(bad)).toBe(400);
  expect((await send({ name: "  " })).code).toBe(422);
  expect((await send({ name: "x".repeat(2000) })).code).toBe(413);
  expect((await fetch(at, { method: "POST", body: "{" })).status).toBe(415);
  expect((await fetch(at.replace("daily", "other"))).status).toBe(404);
  expect((await fetch(`${at}?day='; DROP`)).status).toBe(400);
});

it("takes a score from just before midnight", async () => {
  time = new Date("2026-12-25T00:05:00Z");
  expect((await send({ id: id(3) })).code).toBe(200);
});

it("slows down anybody who sends too many", async () => {
  const codes = [];
  for (let i = 0; i < 14; i++) codes.push((await send({ id: id(4) }, { "x-real-ip": "10.0.0.9" })).code);
  expect(codes.filter((c) => c === 429).length).toBe(2);
  expect((await send({ id: id(4) }, { "x-real-ip": "10.0.0.8" })).code).toBe(200);
});

it("cleans up names", () => {
  expect(cleanName("  Zoë   O'Neil ")).toBe("Zoë O'Neil");
  expect(cleanName("<b>Al</b>")).toBe("bAlb");
  expect(cleanName("S.h.1.t")).toBe("");
  expect(cleanName("---")).toBe("");
  expect(cleanName("Scunthorpe Sam")).toBe("Scunthorpe Sam");
});
