# metro-game

A city-building game for the browser, built with TypeScript and Three.js. Build roads, zone land,
place services and plan freeways across a 2,560 × 2,560 block region. The UI follows the design canvas
*City builder: main game screen*: the 3D map (`/`), the District layer (`/district.html`) and the City
layer (`/city.html`).

## Quick start

With Docker running:

```sh
docker compose -f docker/compose.yaml up --build -d   # build and start
open http://localhost:8080                            # play
docker compose -f docker/compose.yaml down            # stop
```

## Documentation

Everything else is in [docs/](docs/README.md): setup, development and tests, where the code lives,
performance and the benchmark, technical notes and the roadmap.
