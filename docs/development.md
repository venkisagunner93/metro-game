# Development and tests

Day-to-day commands, the test suites, and how changes are checked.

## Commands

Run these in the dev container's terminal (see [Getting started](getting-started.md)):

| Command | What it does |
|---|---|
| `npm run dev` | Dev server with live reload at http://localhost:5173 |
| `npm test` | Unit tests (Vitest) |
| `npm run typecheck` | TypeScript strict type check |
| `npm run lint` | ESLint with type-aware rules |
| `npm run check` | All three of the above; must pass before every commit |
| `npm run build` | Production build into `dist/` |

## Unit tests

Tests live in `tests/unit/`, in the same folders as the files they test (`src/model/map/city-map.ts` is tested under `tests/unit/model/map/`). Anything that can be
computed without a renderer or a DOM lives in `src/model/` and is unit tested.

## End-to-end tests

Browser tests drive the real game (drawing roads, zoning, selecting, the freeway planner) in
Chromium, using the official Playwright image. From the project folder on the host:

```sh
docker run --rm --ipc=host -v "$PWD":/workspaces/metro-game \
  -v metro-game-node-modules:/workspaces/metro-game/node_modules \
  -w /workspaces/metro-game mcr.microsoft.com/playwright:v1.66.1-noble npx playwright test
```

The image tag must match the `@playwright/test` version in `package.json`.

End-to-end runs keep their own Vite cache (`node_modules/.vite-e2e`), because they run as root in the
Playwright image while the dev server runs as the `node` user.

[← Documentation index](README.md)
