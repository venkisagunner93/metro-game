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
| 2 | World size, spatial indexes, running totals | 🟡 In progress (`9b7fcb0`) |
| 3 | Rendering rings: near, mid, far | ⬜ Next |
| 4 | Regional simulation | ⬜ |
| 5 | Traffic: cars near, flow far | ⬜ |
| 6 | Saving | ⬜ |
| 7 | Benchmark and fly-through | ⬜ |

Phases 2 and 3 go live together: the map only grows once rendering stops drawing the whole map at once.

### 1. Chunked tile storage ✅

- [x] Blocks in 32 × 32 chunks of typed arrays (15 bytes per block); untouched land takes no memory
- [x] Lots and freeway structures in their own stores; blocks refer to them by id
- [x] `Tile` stays the API: `map.tile()` returns a live view over the stores

### 2. World size, spatial indexes, running totals 🟡

- [x] Lots and freeway structures indexed by chunk; chunks carry a version counter
- [x] Running development totals, city-wide and per chunk, instead of counting every block
- [x] Freeway planner: zoomable, pannable window; large roads looked up on demand
- [ ] Grow `GRID_SIZE` to 2,560 (together with phase 3)
- [ ] Trees on untouched land placed per chunk from a seed, instead of a fixed ring around the region

### 3. Rendering rings

- [ ] Near ring: full detail (windows, lamps, signals, cars, shadows)
- [ ] Mid ring: one merged, simplified mesh per chunk; no small props, no shadows
- [ ] Far ring: one flat quad per chunk coloured by land use; freeways as ribbons
- [ ] Fog hides the transitions; fog distance follows the camera
- [ ] Chunk meshes built time-sliced (about 4 ms per frame); meshes leaving range are freed
- [ ] Merged meshes coloured per vertex, so a chunk costs a handful of draw calls
- [ ] Building looks seeded per lot, so a place looks the same every time it is rebuilt

### 4. Regional simulation

- [ ] Block-level simulation only in chunks near the camera or recently edited
- [ ] Elsewhere, totals per district: population, jobs, demand, occupancy
- [ ] When the camera arrives, block detail is regenerated from the totals with a seeded random generator

### 5. Traffic

- [ ] Individual cars only in the near ring
- [ ] Flow per road segment everywhere else

### 6. Saving

- [ ] Save only modified chunks, plus the lot, structure and freeway stores
- [ ] Load on start; "New city" starts fresh

### 7. Benchmark

- [ ] Benchmark scene: about 200,000 buildings across the map and a freeway network
- [ ] Automated fly-through reporting fps, draw calls, memory and the longest frame
- [ ] Browser test that runs the fly-through and checks the budgets
