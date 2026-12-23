# Traffic Simulator

Draw your own roads and see if the traffic can cope. Live at <https://traffic.rh-development.co.uk>.

- Draw streets, avenues, dual carriageways, motorways, slip roads and bridges, straight or curved.
- Cross two roads and you get a junction. Make it give way, traffic lights or a roundabout.
- Traffic comes in from every loose road end. Set how much, and where it goes.
- Click any car to follow it, or make it break down.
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

It is React and TypeScript, built with Vite, and drawn on a plain canvas. There is no server.

## How it fits together

| Folder | What it does |
|--------|--------------|
| `src/model/` | The map as drawn (`MapDoc`), editing it, starter maps, saving and sharing |
| `src/net/` | Turns the map into lanes, turns, roundabouts and lights |
| `src/sim/` | Drives the cars |
| `src/render/` | Draws the picture |
| `src/app/` | The game: tools, undo, camera, mouse, touch and keys |
| `src/ui/` | The toolbars and panels |

Each layer only uses the ones above it. `model`, `net` and `sim` never touch the browser page, apart from
`model/storage.ts`, so they run in tests.

## How the traffic works

- **Following:** each car keeps a safe gap to the one in front (the Intelligent Driver Model).
- **Junctions:** a car claims its turn before crossing, and cannot claim one that is in someone else's way. Giving way,
  lights and roundabouts only decide who may claim first, so cars do not drive through each other.
- **Merging:** a car joins if those behind have room to ease off. The longer it waits, the smaller the gap it takes, and
  some drivers let people in.
- **Routes:** every few seconds the quickest way to each road end is worked out again from how the traffic is moving.
- **Repeatable:** the same map and seed always give the same traffic.

## Tests

`npm test` runs ten minutes of traffic on every starter map and checks that cars do not overlap or lock up. It also draws
random maps, edits them while cars are driving, and checks nothing breaks. To try many more:

```bash
VITE_RUNS=500 npx vitest run src/sim/anything.test.ts
```
