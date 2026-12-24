# AGENTS.md

Guidance for AI coding agents. Read `README.md` first: it explains the folders and how the traffic works.

## Rules

- Imports go one way: `model` → `net` → `sim` → `render` → `app` → `ui`. Nothing in `model`, `net` or `sim` may use the
  DOM or React, except `model/storage.ts`.
- `MapDoc` is the only thing saved. Everything else is worked out from it. People have saved maps and shared links, so
  keep reading old ones: add optional fields, never rename or remove, and check them in `readMap`.
- The simulation moves in fixed steps of `DT` (1/30 s) and uses its own seeded random numbers, never `Math.random`.
  Speed changes how many steps run, not their size.
- Units are metres, seconds and m/s. `y` points down, so a positive angle is clockwise. Traffic drives on the left, and
  lane 0 is the left-hand lane.
- Roads and scenery are drawn to a kept picture and only redrawn when the map or view changes. Cars are drawn every
  frame. Do not make React re-render every frame: use `useTicking` for live numbers.
- The first screen is the game, not a landing page. It must work with touch and at phone width.

## Changing how cars drive

Small changes have odd effects far away, so run `npm test` and then watch the starter maps in a browser. The usual
faults are two cars each waiting for the other, and queues that never clear. Keep the test that no two cars overlap.

If `winnable.test.ts` fails afterwards, first ask whether the driving got worse. Only then change the star marks.

## Adding things

- A challenge needs an entry in `CHALLENGES` and an answer in `winnable.test.ts`. Trials always run dry, by day and
  without ambulances, so that everyone gets the same traffic.
- A railway is a road of type `rail`. It is kept in `net.rails`, not `net.roads`, and a junction of only rails has no
  entry in `net.junctions`.
- Challenge maps save under `traffic.work.<id>`. Never let one overwrite the player's own map in `traffic.map`.
- Boom Town changes the map itself when a week ends, so `Game` clears undo then. Its money is worked out from the price of
  the map before and after a change: call `settleUp` after every change that is allowed.
- If you change what places earn or how patient they are, play it. A lazy player should last about ten weeks.
- The town of the day has to stay the same for everybody: no goals, town types or head starts there, and nothing random
  that depends on what the player builds.
- A bus or tram is a car with a `run`. It follows `run.way` instead of the routes everybody else uses, so ask `onward()`
  for the next road. Extra random numbers may only be used when a map has lines, or every challenge score moves.
- A new reason for cars to wait needs a `Cause` in `why.ts`, with what to say and what to try.
- `server/scores.mjs` runs as it is on the server's Node 22, so no packages and no TypeScript in there. Store nothing
  about a player but the name they typed and the hash.
- Sounds are made in `src/app/sound.ts`, with no audio files. They must stay quiet and start only after a click.

## Working here

- TypeScript is strict. Avoid `any`. Double quotes, semicolons, two spaces, trailing commas.
- Before handing back: `npm test`, `npm run typecheck` and `npm run build`.
- Use npm, and never edit `package-lock.json` by hand. Keep dependencies few.
- Check `git status --short` first and leave unrelated changes alone.
- `CITY_SIM_PLAN.md` is an older idea for a city builder. Its notes on the code describe the version before the rebuild.
