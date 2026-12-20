# metro-game

A city-building game for the browser, built with TypeScript and Three.js.
The UI follows the design canvas *City builder: main game screen* (main 3D screen, District layer, City layer).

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

## Code layout

```
src/
  config.ts          numbers the whole game shares (grid size, camera start)
  main.ts            entry point: builds the scene, wires the panels, runs the frame loop
  engine/            the 3D world
    *-model.ts       pure logic with no Three.js or DOM, unit tested beside it (*.test.ts)
    *.ts             thin classes that apply the models to Three.js objects
  ui/                DOM panels: tool rail, camera panel, toggle buttons
styles/game.css      the design's colours and layout
```

Rule of thumb: anything that can be computed without a renderer or a DOM lives in a `*-model.ts`
or catalogue module and gets tests. Rendering and DOM code stays thin.

### Three.js version note

The design was drawn with Three.js r128. We use the current release, with colour management off and
light intensities scaled by π (`LEGACY_LIGHT_SCALE` in `src/engine/world-scene.ts`), so the design's
colours and brightness carry over. Measured on the same lit scene, r187 renders about 3 % darker than
r128 (ground 177,237,150 against 182,245,154): newer Three.js splits light between diffuse and specular
differently, which no setting reverses.

### Dependency note

TypeScript is held at 6.0.x (`~6.0.3`) because typescript-eslint supports TypeScript only below 6.1.
Raise it when typescript-eslint widens that range.
