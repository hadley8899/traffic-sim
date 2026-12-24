# Traffic Simulator

Draw your own roads and see if the traffic can cope. Live at <https://traffic.rh-development.co.uk>.

- Draw streets, avenues, dual carriageways, motorways, slip roads, railways and bridges, straight or curved.
- Cross two roads and you get a junction. Make it give way, traffic lights or a roundabout, and set
  which way each lane may go.
- Play Boom Town: a new place turns up every week, trips earn money, and it ends when somebody loses patience. There
  is also a town of the day, the same for everybody, with a scoreboard and a result to share.
- Meet goals in Boom Town to open up new kinds of town and head starts.
- Draw bus and tram lines. People near the stops leave the car at home.
- Ask why a car is stuck, and follow the queue to the junction that is causing it.
- Drive a taxi: collect people, beat the clock and earn tips.
- Send in cows, a UFO, a tornado, a meteor or Big Dave. Win badges for all sorts of things.
- Win stars in eight challenges: a town with a problem, and a budget to fix it.
- Drop in ready-made junctions, from a crossroads to a cloverleaf, or start from a made-up town.
- Traffic comes in from every loose road end. Set how much, and where it goes.
- Click any car to follow it, make it break down, or drive it yourself.
- Trains shut level crossings, people cross the road, and traffic pulls over for ambulances.
- Rain, snow, night, and real days with a morning and an evening rush hour.
- The rush hour test turns the traffic up until the roads cannot cope, and keeps your best score.
- Maps save in the browser, and share as a link.

Traffic drives on the left.

## Develop

```bash
npm install
npm run dev        # http://localhost:5173
npm test
npm run typecheck
npm run build
```

It is React and TypeScript, built with Vite, and drawn on a plain canvas. Everything runs in the browser. The only
server is a small optional one for the scoreboard: `npm run scores` starts it, and `npm run dev` finds it.

## How it fits together

| Folder | What it does |
|--------|--------------|
| `src/model/` | The map as drawn (`MapDoc`), editing it, starter maps, challenges and costs, saving and sharing |
| `src/net/` | Turns the map into lanes, turns, roundabouts and lights |
| `src/sim/` | Drives the cars and trains, and moves the people and the clock |
| `src/render/` | Draws the picture |
| `src/app/` | The game: tools, undo, camera, the rules of a challenge, prizes, sound, mouse, touch and keys |
| `src/ui/` | The toolbars and panels |
| `server/` | The scoreboard for the town of the day: one file of plain Node with nothing to install |
| `deploy/` | How the scoreboard runs on the server |

Each layer only uses the ones above it. `model`, `net` and `sim` never touch the browser page, apart from
`model/storage.ts`, so they run in tests.

## How the traffic works

- **Following:** each car keeps a safe gap to the one in front (the Intelligent Driver Model).
- **Junctions:** a car claims its turn before crossing, and cannot claim one that is in someone else's way. Giving way,
  lights and roundabouts only decide who may claim first, so cars do not drive through each other.
- **Merging:** a car joins if those behind have room to ease off. The longer it waits, the smaller the gap it takes, and
  some drivers let people in.
- **Routes:** every few seconds the quickest way to each road end is worked out again from how the traffic is moving.
- **Roundabouts:** nobody drives onto one while their exit is full, and those already on it go round again instead of
  stopping. Without this, busy ones lock solid.
- **Ambulances:** drivers ahead pull to the left and let one past, and lights change for it.
- **Side roads:** somebody who has waited a long time to turn is let out, so no queue is stuck for good.
- **Buses and trams:** `src/sim/transit.ts` works out each line's way there and back. People whose trip starts and ends
  within 220 m of its stops may wait for it instead of driving, and drive after all if it takes too long. Trams get
  lights to change for them.
- **Why is it stuck?** `src/sim/why.ts` follows a car to the one in front, and so on, until it finds one held up by
  something other than a queue.
- **Repeatable:** the same map and seed always give the same traffic.

## Challenges

`src/model/challenges.ts` holds each map, its budget and the average flow needed for each star. A trial is one minute to
fill the roads and five minutes measured, with the same seed for everybody. New roads cost money, and taking them away
gives it back. Demolishing what was there at the start is free.

Any change to how cars drive moves the scores. `winnable.test.ts` plays a known answer to every challenge and fails if
three stars are out of reach, or if doing nothing wins one.

## Boom Town, taxis and chaos

- `src/model/town.ts` holds the goals, and what the points open up. The town of the day has neither, so that everybody
  starts level. There, each place also has its own random numbers, so what a player builds does not change who turns up.
- `src/sim/boom.ts` holds all of Boom Town: where places turn up, what they earn, how patient they are and the perks. It
  only knows about the map and the simulation, so `boom.test.ts` plays it without a browser. The run is saved under
  `traffic.boom.run`, never over the player's own map.
- `src/sim/taxi.ts` picks passengers, keeps the clock and gives directions. A taxi follows its directions by itself unless
  the player signals, and brakes for whatever is right in front.
- `src/sim/mischief.ts` is the chaos. Cars that are carried off are taken out of the traffic and put back where there is
  room, still going where they were going. It is off in challenges and in Boom Town.
- `src/render/city.ts` draws buildings with height, leaning away from the middle of the screen. They sink while roads are
  being drawn, so nothing is hidden.

## The scoreboard

`server/scores.mjs` keeps the best score of each player for each day in SQLite, for 60 days. A player is a random id made
up by their browser, and only a hash of it is stored, with the name they typed. Scores come from the browser, so somebody
determined could make one up: the server only turns away impossible ones. Without the server, the game hides the board
and works as before.

To put a new version live, on the server (from a normal login, so that `npm` is found):

```bash
cd ~/projects/traffic-sim && git pull && npm ci && npm run build && systemctl --user restart traffic-scores
```

The first time, copy `deploy/traffic-scores.service` into place as it says inside, and run `deploy/enable-scores.sh` with
sudo so that nginx passes `/api/daily` on.

## Tests

`npm test` runs ten minutes of traffic on every starter map and checks that cars do not overlap or lock up. It also draws
random maps, edits them while cars are driving, and checks nothing breaks. To try many more:

```bash
VITE_RUNS=500 npx vitest run src/sim/anything.test.ts
```
