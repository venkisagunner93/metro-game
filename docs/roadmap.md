# Roadmap

## Goal: a 2,560 × 2,560 block world at 60 fps

Grow the map from 96 × 96 blocks to 2,560 × 2,560 (about 51 km across at 20 m per block), keeping every
existing gameplay behaviour unchanged, on an ordinary laptop with built-in graphics.

**Budgets**

- 60 fps at 1080p on a mid-range laptop, no dedicated GPU
- Under 300 draw calls in view
- Under 500 MB of memory
- No stall longer than one frame while flying the camera across the whole map

Each phase lands as its own commit with unit tests, browser tests and a visual check.

| # | Phase | Status |
|---|---|---|
| 1 | Chunked tile storage | ✅ Done (`e386f89`) |
| 2 | World size, spatial indexes, running totals | ✅ Done (`71f85ec`) |
| 3 | Rendering rings: near, mid, far | ✅ Done (`651cc08`) |
| 4 | Regional simulation | ✅ Done (`70b46e4`) |
| 5 | Traffic: cars near, flow far | ✅ Done (`71f85ec`) |
| 6 | Saving | ✅ Done (`0caf76e`) |
| 7 | Benchmark and fly-through | ✅ Done (`ed21cd7`) |

All seven phases are done. Measured results are in [Performance](performance.md).

### 1. Chunked tile storage ✅

- [x] Blocks in 32 × 32 chunks of typed arrays (15 bytes per block); untouched land takes no memory
- [x] Lots and freeway structures in their own stores; blocks refer to them by id
- [x] `Tile` stays the API: `map.tile()` returns a live view over the stores

### 2. World size, spatial indexes, running totals ✅

- [x] Lots and freeway structures indexed by chunk; chunks carry a version counter
- [x] Running development totals, city-wide and per chunk, instead of counting every block
- [x] Freeway planner: zoomable, pannable window; large roads looked up on demand
- [x] Grow `GRID_SIZE` to 2,560 (together with phase 3)
- [x] Trees on untouched land placed per chunk from a seed, instead of a fixed ring around the region

### 3. Rendering rings ✅

- [x] Near ring: full detail (windows, lamps, signals, cars, shadows)
- [x] Mid ring: one merged, simplified mesh per chunk; no small props, no shadows
- [x] Far ring: one flat quad per chunk coloured by land use; freeways as ribbons
- [x] Fog hides the transitions; fog distance follows the camera
- [x] Chunk meshes built time-sliced (about 4 ms per frame); meshes leaving range are freed
- [x] Merged meshes coloured per vertex, so a chunk costs a handful of draw calls; far chunks are instances
- [x] Building looks seeded per lot, so a place looks the same every time it is rebuilt

### 4. Regional simulation ✅

- [x] Block-level simulation only in chunks near the camera or recently edited
- [x] Elsewhere, running totals per chunk keep city-wide population, jobs and demand exact
- [x] When a dormant chunk wakes, its missed days of growth are replayed with a random generator seeded by chunk and day, and occupancy catches up in closed form

### 5. Traffic ✅

- [x] Individual cars only in the near ring
- [x] Flow per chunk everywhere else; the near ring gets its share of the city's cars

### 6. Saving ✅

- [x] Save only modified chunks, plus the lot, structure and freeway stores
- [x] Load on start; "New city" starts fresh

### 7. Benchmark ✅

- [x] Benchmark scene: about 200,000 buildings across the map and a freeway network
- [x] Automated fly-through reporting fps, draw calls, memory and the longest frame
- [x] Browser test that runs the fly-through and checks draw calls and memory (frame rate needs real hardware: run `benchmark.html` there)

[← Documentation index](README.md)
