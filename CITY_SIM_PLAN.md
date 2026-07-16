# City Sim Game Plan

This plan describes a practical path for turning the current traffic simulator into a browser-based city builder game with roads, buildings, a day cycle, and simulated people/cars moving between daily destinations.

The main priority is making the core loop satisfying for the player. Simulation depth should support interesting decisions, clear feedback, and visible cause-and-effect rather than existing only for realism.

## Working Assumptions

- Keep the current stack: Vite, TypeScript, React, Zustand, Pixi.js, and Vitest.
- Keep the current simulation/render/UI separation, but expand the simulation from a traffic model into a world simulation.
- Target a 2D top-down city builder.
- Start with cars and abstract people. Add visible pedestrians later.
- Start with a small map, simple commute behavior, zoning, and a tight build-observe-improve loop before adding deeper economy, services, or complex citizen needs.
- Use Cities: Skylines as gameplay inspiration: build roads, place zones/buildings, watch demand and traffic respond, then improve the city through better layout and services.
- Aim for a light management challenge: budget, demand, commute time, and happiness should matter without overwhelming the player.

## Product Goal

Build a playable city simulation where the player places roads and buildings, runs time forward, and observes citizens generating trips across the road network based on a daily schedule.

The game should feel good moment-to-moment:

- Placing roads and buildings should be fast, readable, and satisfying.
- The city should visibly react to player choices.
- Problems should be legible: congestion, missing jobs, bad access, unhappy residents, low budget.
- Improvements should be rewarding: smoother traffic, growing population, higher income, better happiness.
- The player should always have a useful next action.

The first fun version should answer:

- Can I build a small road network?
- Can I zone residential and workplace areas?
- Do cars leave homes in the morning, travel to work, and return later?
- Does bad road design create visible congestion?
- Can I improve the city by changing roads, zones, and services?
- Does each day produce feedback that makes me want to adjust the city?

## Fun-First Design Pillars

- **Build, watch, improve.** The player places city pieces, watches the simulation respond, then makes targeted improvements.
- **Immediate feedback.** New roads, homes, workplaces, and services should quickly affect traffic, demand, income, and happiness.
- **Readable problems.** The game should show why something is wrong before asking the player to fix it.
- **Satisfying upgrades.** Better layouts, extra capacity, and new services should create visible wins.
- **Gentle pressure.** Budget, demand, commute time, and happiness should create tradeoffs without punishing experimentation too early.
- **Small city first.** A small city that feels alive is more valuable than a large city with shallow feedback.

## Core Gameplay Loop

The target loop is similar in spirit to Cities: Skylines, scaled down for a focused 2D browser game:

1. Player builds roads.
2. Player zones homes, jobs, and services.
3. Citizens move in and choose destinations.
4. The day cycle generates commuting and service trips.
5. Traffic, income, demand, and happiness change.
6. The player identifies bottlenecks or missing services.
7. The player improves the city with new roads, buildings, or upgrades.
8. The city grows, unlocking more options and larger problems.

Zoning is part of the first playable direction. Individual service or special buildings can still be placed manually.

## Recommended Milestones

### M0: Fork And Rename

- Fork the repo into the new game repository.
- Rename package/project metadata from traffic simulator to city sim.
- Update README to describe the city builder direction.
- Keep existing tests passing before larger changes.

Exit criteria:

- App still runs.
- Existing traffic simulation still works.
- `npm test`, `npm run typecheck`, and `npm run build` pass.

### M1: World Map Foundation

Introduce a world model that can hold roads, buildings, and map metadata.

Add likely modules:

- `src/world/World.ts`
- `src/world/Grid.ts`
- `src/world/tiles.ts`
- `src/world/buildings.ts`
- `src/world/serialization.ts`

Core tasks:

- Add a finite 2D map.
- Decide whether placement is grid-based, freeform, or hybrid.
- Add camera pan/zoom if missing or insufficient.
- Add world save/load format with a version number.
- Keep the old road-network scenarios available as debug fixtures.

Exit criteria:

- A blank map can be created, saved, loaded, and rendered.
- The sim can reset from world data instead of only predefined scenarios.

### M2: Road Building Tools

Turn generated road networks into player-created road networks.

Core tasks:

- Add a road placement mode.
- Add snapping and validation.
- Convert placed roads into the existing segment graph used by traffic.
- Support intersections, joins, and dead ends.
- Render placement previews and invalid placement states.
- Add delete/modify tools.

Initial constraints:

- Start with straight road segments.
- Use one road type first.
- Generate simple intersections before supporting multi-lane junction complexity.

Exit criteria:

- Player can build a connected road network.
- Vehicles can route across player-built roads.
- Invalid disconnected or overlapping placements are handled gracefully.

### M3: Zoning And Building Growth

Add zones and buildings that create travel demand.

Initial zone/building types:

- Residential: creates households/citizens.
- Workplace: provides jobs.
- Shop or service: optional first non-commute destination.

Core tasks:

- Add residential and workplace zoning tools.
- Grow simple buildings inside zoned areas when demand, road access, and budget rules allow.
- Require zones/buildings to connect to nearby roads.
- Store building type, capacity, occupants/jobs, and road access point.
- Render distinct building sprites/shapes by type.
- Add inspect panel for selected zones/buildings.

Exit criteria:

- Player can zone residential and workplace areas.
- Buildings grow inside valid zones and attach to roads.
- Save/load preserves zone and building data.
- Zoning creates an understandable effect on population, jobs, demand, or trips.

### M4: Citizens, Trips, And Routing

Introduce simulated citizens and daily trips.

Add likely modules:

- `src/sim/agents.ts`
- `src/sim/trips.ts`
- `src/sim/pathfinding.ts`
- `src/sim/schedule.ts`

Core tasks:

- Create citizens from residential capacity.
- Assign each citizen a workplace if available.
- Generate morning home-to-work trips.
- Generate evening work-to-home trips.
- Use graph pathfinding over the road network.
- Spawn vehicles for trips and remove them when they arrive.
- Track failed trips when no valid route exists.

Initial behavior:

- One car per commuting citizen or household.
- Fixed commute windows.
- No parking simulation.
- No pedestrians yet.

Exit criteria:

- Cars visibly commute from homes to workplaces and back.
- Congestion responds to city layout.
- Metrics show active trips, completed trips, average travel time, and failed routes.

### M5: Day/Night And Time Controls

Add game time as a first-class system.

Core tasks:

- Add clock, calendar day, and time speed controls.
- Add morning, midday, evening, and night phases.
- Trigger schedules based on game time.
- Change rendering colors/overlays by time of day.
- Add daily metric summaries.

Exit criteria:

- The city runs through repeatable days.
- Commute waves happen at predictable times.
- Player can pause, speed up, and inspect current city state.

### M6: Game Loop And Feedback

Turn the simulation into a game with goals, consequences, and satisfying feedback.

Possible systems:

- Money and construction costs.
- Population growth.
- Job availability.
- Building demand.
- Traffic happiness.
- Commute-time penalties.
- Unlockable road/building types.
- City level or milestone progression.
- Simple service coverage, such as shops, schools, parks, or emergency access.

Recommended first game loop:

- Player starts with a budget.
- Roads and buildings cost money.
- Residents generate tax income.
- Long commute times reduce happiness and growth.
- More workplaces increase income but create commute demand.
- Higher happiness and good access attract more residents.
- Population milestones unlock new building types, road types, or city services.
- The UI highlights one or two important current problems instead of overwhelming the player with raw metrics.

Exit criteria:

- The player has meaningful tradeoffs.
- Building more is not always better.
- Road layout decisions matter.
- The city gives clear positive feedback when the player solves a problem.
- A 15-minute play session has a satisfying arc: build, grow, encounter bottleneck, fix it, unlock something.

### M7: Saving, Accounts, And Backend

Add durable city saves and optional user accounts.

Recommended approach:

- Start with local browser saves for fast iteration.
- Use versioned save data so old cities can be migrated.
- Add a Laravel + MySQL backend after the save format is stable.
- Let players play without logging in by creating a temporary local player profile.
- Let logged-in players sync saves across browsers/devices.

Backend direction:

- Use Laravel for auth, validation, migrations, and save APIs.
- Use MySQL for users, save slots, city metadata, and save payload storage.
- Keep the game client independent from Laravel internals by talking to a small JSON API.

Possible account model:

- Anonymous player: saved locally with a generated local profile id.
- Logged-in player: email/password or OAuth account, cloud save slots, optional save import from local.
- Guest-to-account upgrade: when a guest signs up, upload/import their local save slots.

Likely backend tables:

- `users`
- `player_profiles`
- `save_slots`
- `city_saves`
- Laravel-managed migrations

Exit criteria:

- Player can save and load at least one city locally.
- Save data has a version number.
- Logged-in save sync is planned around the same save format, not a separate model.
- Guest players are not forced to create an account before trying the game.

### M8: Scale And Performance

Optimize only after the basic game works.

Core tasks:

- Add spatial indexes for roads, buildings, and selection.
- Cache pathfinding results where possible.
- Batch Pixi rendering by layer and sprite type.
- Consider a Web Worker for simulation if UI responsiveness suffers.
- Add simulation level-of-detail for distant or off-screen agents.

Exit criteria:

- A medium city remains responsive.
- The UI stays usable while the simulation is running.

## Architecture Direction

Recommended high-level layers:

```text
React UI              src/ui/       tools, panels, selected object, overlays
Game App/Engine       src/app/      loop, time controls, mode orchestration
World Model           src/world/    map, roads, buildings, save/load schema
Simulation Core       src/sim/      agents, trips, traffic, pathfinding, metrics
Renderer              src/render/   Pixi layers, camera, sprites, previews
Persistence           src/save/     local saves, migrations, backend sync client
```

Important rule: the simulation should read world data through explicit inputs, not through React state or Pixi objects.

## Data Model Sketch

```ts
type BuildingType = "residential" | "workplace" | "shop";

interface WorldSave {
  version: number;
  savedAt: string;
  name: string;
  map: {
    width: number;
    height: number;
  };
  economy: {
    money: number;
    population: number;
    happiness: number;
  };
  roads: RoadSave[];
  buildings: BuildingSave[];
}

interface RoadSave {
  id: string;
  from: Point;
  to: Point;
  roadType: string;
}

interface BuildingSave {
  id: string;
  type: BuildingType;
  position: Point;
  footprint: { width: number; height: number };
  capacity: number;
  roadAccessId?: string;
}
```

Keep save data boring and versioned. Runtime-only simulation state, Pixi objects, caches, and derived road graphs should not be serialized directly.

## Saving Strategy

Save support should be designed in layers:

1. **Local save slots:** store city saves in IndexedDB or localStorage during early development.
2. **Export/import:** allow a save file to be downloaded and reloaded for debugging and sharing.
3. **Backend sync:** upload the same versioned save payload to a server once account support exists.
4. **Migrations:** add save migration functions whenever the save schema changes.

For local saves, prefer IndexedDB once saves become larger than a simple prototype. For the earliest version, localStorage is acceptable if the payload is small.

For backend saves, store metadata separately from the save payload:

- Metadata: owner, slot name, timestamps, game version, save version, thumbnail path, city stats.
- Payload: compressed JSON blob or MySQL JSON column, depending on save size and query needs.

Avoid designing the game around mandatory login. The first play session should be immediate.

## Testing Strategy

Prioritize deterministic model tests over rendering tests.

Add tests for:

- Road placement validation.
- Building-road attachment.
- Road graph generation from world data.
- Pathfinding across player-built roads.
- Citizen workplace assignment.
- Schedule-triggered trip creation.
- Save/load compatibility.
- Save migration compatibility.
- Traffic metrics under simple city layouts.
- Economy and happiness feedback for simple layouts.

Keep renderer checks mostly manual until the game loop stabilizes.

## Biggest Risks

- Scope growth: city builders become large quickly.
- Pathfinding cost: many citizens repeatedly routing can get expensive.
- Road editing complexity: intersections and snapping can consume a lot of time.
- Simulation coupling: avoid letting rendering/UI state become the source of truth.
- Fun factor: accurate simulation does not automatically create a good game.
- Backend scope: login, sync, and account management can distract from the core game loop if started too early.
- Player feedback: hidden simulation rules can feel unfair unless problems and improvements are clearly shown.

## Recommended First Prototype

Build the smallest playable loop:

1. Blank map.
2. Place straight roads.
3. Zone homes and workplaces.
4. Assign workers.
5. Morning commute.
6. Evening return.
7. Show congestion and average travel time.
8. Earn income and track basic happiness.
9. Fix congestion or job access problems.
10. Save/load the city locally.

Do not start with deep economy, pedestrians, disasters, public transport, complex intersections, or building upgrades. Add those after the commute loop is working and interesting.

The first prototype can still include tiny versions of economy and happiness, but only as feedback for the commute loop. Avoid building a deep economy before traffic, daily schedules, and player improvements feel good.

## Open Questions

- Should road and building placement be tile/grid-based, freeform, or hybrid?
- How much budget pressure should the light management challenge apply in the first playable version?
- What visual style is preferred: clean schematic, pixel art, low-poly-like 2D, or modern vector?
- Should individual citizens be modeled, or should households/trips be aggregated?
- What is the target city size for the first playable version?
- Should the game remain browser-only, or eventually ship as desktop via Electron/Tauri?
