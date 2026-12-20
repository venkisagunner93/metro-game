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

## Code layout

```
src/
  config.ts          numbers the whole game shares (grid size, city origin, camera start)
  main.ts            composition root: builds model, renderer, game and panels, runs the frame loop
  model/             the simulated city: plain TypeScript, no Three.js or DOM, unit tested
    city-model.ts      wires the model together; "new city"
    city-map.ts        owns every block and records what changed
    tile.ts, lot.ts    a block, and a building's plot
    city-generator.ts  lays out the starting city
    city-editor.ts     what the tools do: zoning, parks, services, bulldozing, road drawing
    lot-planner.ts     forms, grows and clears lots
    city-simulation.ts daily demand, growth, occupancy, calendar, monthly taxes
    road-network.ts    signals, median gaps and the graph cars drive on
    exit-planner.ts    exits from the straight freeway
    freeway-network.ts planned freeways: construction, claimed ground, automatic exits
    freeway-draft.ts   the planner's sketching rules
  render/            Three.js: draws the model, never changes it
    city-renderer.ts   front door: applies model changes, runs per-frame animation
    chunk-batcher.ts   merges static scenery per 8 x 8-block area (about 760 draw calls in all)
    *-decorator.ts, building-factory.ts, freeway-renderer.ts   one kind of visual each
    traffic-renderer.ts, smoke-renderer.ts, map-overlays.ts    moving things and feedback
  game/              the player's side: session state, tool controller, clock, freeway plans
  ui/                DOM panels: tool rail, status bar, alerts, selection, planner, camera
  layers/            the District and City layer screens (district.html, city.html)
e2e/                 Playwright browser tests
styles/game.css      the design's colours and layout
```

Dependencies point one way: `ui` and `render` depend on `game` and `model`; `model` depends on nothing.
Anything that can be computed without a renderer or a DOM lives in `model/` and gets unit tests.

## Performance

The game is built to run on ordinary laptops with built-in graphics:

- Static scenery is merged per map area, so the starting city draws in about 760 calls instead of 6,700.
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
