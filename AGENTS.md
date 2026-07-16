# AGENTS.md

Guidance for AI coding agents working in this repository.

## Project Overview

This is a Vite + React + TypeScript microscopic traffic simulator. It models traffic on junctions, merges, roundabouts, and ring roads, renders the simulation with Pixi.js, and shows live metrics with React/Zustand and uPlot.

Keep the existing architecture boundaries intact:

- `src/sim/`: pure TypeScript simulation core. No DOM, React, Pixi, or browser rendering imports.
- `src/render/`: Pixi.js renderer. Treats simulation state as read-only and interpolates between ticks.
- `src/ui/`: React controls, metrics, charts, save/load, and Zustand UI state.
- `src/app/Engine.ts`: owns the fixed-step loop and connects UI, simulation, and renderer.

## Development Commands

Use npm; the committed lockfile is `package-lock.json`.

```bash
npm install
npm run dev
npm test
npm run typecheck
npm run build
```

Prefer `npm test` for model behavior changes and `npm run typecheck` before handing back TypeScript changes. Use `npm run build` when touching app wiring, rendering, config, or dependencies.

## Simulation Invariants

- The simulation core must remain deterministic and DOM-free.
- The fixed simulation timestep is `1 / 60`; playback speed should change the number of ticks per frame, not the timestep size.
- Renderer smoothing belongs in `src/render`, not in the core simulation state.
- Preserve the Structure-of-Arrays style in hot simulation paths such as `VehicleStore`.
- Keep units explicit in comments and names where relevant: metres, seconds, m/s, veh/h, veh/km.
- When changing IDM, MOBIL, network routing, signals, gap acceptance, or metrics, add or update focused Vitest coverage under `src/sim`.

## Code Style

- TypeScript is strict. Avoid `any`; prefer explicit interfaces and narrow types.
- Keep imports one-directional: UI/app may call into sim and render; sim should not import UI/render/app.
- Use small pure helpers for model math and geometry.
- Keep comments useful for simulation assumptions, units, and non-obvious rendering/performance details.
- Follow the existing formatting style: double quotes, semicolons, two-space indentation, trailing commas where already used.

## Frontend And Rendering Notes

- The first screen is the simulator itself, not a landing page.
- Keep controls practical and dense; this is an analysis tool.
- Avoid forcing React updates from the render loop every frame. Existing metrics/history callbacks are throttled.
- Pixi resources should be created, reused, and destroyed deliberately. Check async mount/destroy paths when touching renderer setup.
- If visual behavior changes, run the dev server and manually inspect the canvas and responsive control panel.

## Testing Guidance

Model tests live next to the simulation code, for example:

- `src/sim/idm.test.ts`
- `src/sim/mobil.test.ts`
- `src/sim/Simulation.test.ts`

For deterministic model tests, instantiate `Simulation` with explicit config, step with `DT = 1 / 60`, and assert stable high-level outcomes such as vehicle count, arrivals, queue bounds, lane changes, signal phase behavior, and history alignment.

## Dependency Changes

- Do not edit `package-lock.json` manually.
- If dependencies change, update both `package.json` and `package-lock.json` through npm.
- Keep runtime dependencies lightweight; this app’s core performance comes from simple typed simulation code and Pixi rendering.

## Working Tree Safety

- Check `git status --short` before editing.
- Do not overwrite unrelated local changes.
- Keep changes scoped to the requested behavior and the relevant tests/docs.
