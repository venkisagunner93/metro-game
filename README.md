# metro-game

A city-building game for the browser, built with TypeScript and Three.js.
The UI follows the design canvas *City builder: main game screen*: the 3D map (`/`), the District
layer (`/district.html`) and the City layer (`/city.html`). The two layer screens show the design's
sample data for four districts.

## Run the game

With Docker running:

```sh
docker compose up --build -d     # build the image and start the server
open http://localhost:8080       # play
docker compose down              # stop it
```

The image builds only if typecheck, lint and tests pass. It contains just the built static files,
served by unprivileged nginx on port 8080 (set `GAME_PORT` to use another host port). It's deployable
anywhere that runs a container: `docker build -t metro-game .` then `docker run -p 8080:8080 metro-game`.
`/healthz` answers `ok` for load-balancer health checks.

## Development setup

The toolchain runs inside a dev container, so the host machine needs only Docker and VS Code.

1. Install [Docker Desktop](https://www.docker.com/products/docker-desktop/) or [OrbStack](https://orbstack.dev/).
2. Install the VS Code extension **Dev Containers** (`ms-vscode-remote.remote-containers`).
3. Open this folder in VS Code and choose **Reopen in Container**. The first build installs dependencies.

Everything below runs in the container's terminal.

| Command | What it does |
|---|---|
| `npm run dev` | Dev server with live reload at http://localhost:5173 (forwarded to the host) |
| `npm test` | Unit tests (Vitest) |
| `npm run typecheck` | TypeScript strict type check |
| `npm run lint` | ESLint with type-aware rules |
| `npm run check` | All three of the above; must pass before every commit |
| `npm run build` | Production build into `dist/` |

## End-to-end tests

Browser tests drive the real game (drawing roads, zoning, selecting, the freeway planner) in
Chromium, using the official Playwright image. From the project folder on the host:

```sh
docker run --rm --ipc=host -v "$PWD":/workspaces/metro-game \
  -v metro-game-node-modules:/workspaces/metro-game/node_modules \
  -w /workspaces/metro-game mcr.microsoft.com/playwright:v1.66.1-noble npx playwright test
```

The image tag must match the `@playwright/test` version in `package.json`.

## Benchmark

`benchmark.html` builds about 200,000 buildings in 1,560 towns plus six east–west freeways, flies the
camera over them, and reports frame rate, frame times, draw calls and memory against the targets
(60 fps, under 300 draw calls, under 500 MB, no frame's own work over one frame). The result is also
in `window.benchmarkResult`. `?seconds=N` sets the flight's length.

With the dev server running, open http://localhost:5173/benchmark.html on the machine you want to
measure. The end-to-end suite runs a short flight too (`e2e/benchmark.spec.ts`); it uses a software
renderer, so there it checks the world's size, draw calls and memory, and only reports frame rate.

## Code layout

```
src/
  config.ts          numbers the whole game shares (grid size, city origin, camera start)
  main.ts            composition root: builds model, renderer, game and panels, runs the frame loop
  model/             the simulated city: plain TypeScript, no Three.js or DOM, unit tested
    city-model.ts      wires the model together; "new city"
    city-map.ts        owns every block and records what changed
    world/             chunked block storage, lot and structure stores, running totals,
                       region activity (where the simulation runs), per-chunk freeway pieces
    save/              saved-city snapshots: capture and restore
    tile.ts, lot.ts    a block, and a building's plot
    city-generator.ts  lays out the starting city
    city-editor.ts     what the tools do: zoning, parks, services, bulldozing, road drawing
    lot-planner.ts     forms, grows and clears lots
    city-simulation.ts daily demand; growth and occupancy per active chunk; calendar; taxes
    traffic-flow.ts    traffic as a flow per chunk, and the near ring's share of cars
    road-network.ts    signals, median gaps and the graph cars drive on
    exit-planner.ts    exits from the straight freeway
    freeway-network.ts planned freeways: construction, claimed ground, automatic exits
    freeway-draft.ts   the planner's sketching rules
  render/            Three.js: draws the model, never changes it
    city-renderer.ts   front door: applies model changes, fog, per-frame animation
    world/             the rings around the camera: ring planner, frame-budget scheduler,
                       triangle soup (merging), near/mid chunk builders, far layer
    *-decorator.ts, building-factory.ts, freeway-renderer.ts   one kind of visual each
    traffic-renderer.ts, smoke-renderer.ts, map-overlays.ts    moving things and feedback
  game/              the player's side: session state, tool controller, clock, freeway plans,
                     saving (IndexedDB, incremental by chunk)
  benchmark/         the large-world benchmark (benchmark.html)
  ui/                DOM panels: tool rail, status bar, alerts, selection, planner, camera
  layers/            the District and City layer screens (district.html, city.html)
e2e/                 Playwright browser tests
styles/game.css      the design's colours and layout
```

Dependencies point one way: `ui` and `render` depend on `game` and `model`; `model` depends on nothing.
Anything that can be computed without a renderer or a DOM lives in `model/` and gets unit tests.

## Performance

The region is 2,560 × 2,560 blocks, and the game is built to run on ordinary laptops with built-in
graphics:

- Blocks are stored in 32 × 32 chunks of typed arrays (15 bytes a block); untouched land has no chunk.
- Around the camera, chunks are drawn in three rings: near in full detail (about nine merged meshes
  a chunk), mid as ground and one box per building (one mesh a chunk), far as tinted squares and
  freeway ribbons (two instanced meshes in all), with fog beyond. A frame stays under 300 draw calls.
- Chunks are built a few milliseconds a frame (and in idle time), nearest first, so moving the camera
  never stalls a frame; a chunk keeps its old meshes until the new ones are ready.
- The simulation grows only active chunks (near the camera, or edited lately); dormant chunks catch
  up when they wake. Cars only drive in the near ring.
- The city saves to IndexedDB every 20 seconds, rewriting only chunks that changed.
- When the game is paused and nothing moves, it redraws 10 times a second instead of 60.
- While the freeway planner covers the map, the 3D view isn't drawn at all.
- Rendering resolution is capped at 1.5x on high-density screens.

### Three.js version note

The design was drawn with Three.js r128. We use the current release, with colour management off and
light intensities scaled by π (`LEGACY_LIGHT_SCALE` in `src/render/world-scene.ts`), so the design's
colours and brightness carry over. Measured on the same lit scene, r187 renders about 3 % darker than
r128 (ground 177,237,150 against 182,245,154): newer Three.js splits light between diffuse and specular
differently, which no setting reverses.

### Dependency note

TypeScript is held at 6.0.x (`~6.0.3`) because typescript-eslint supports TypeScript only below 6.1.
Raise it when typescript-eslint widens that range.
