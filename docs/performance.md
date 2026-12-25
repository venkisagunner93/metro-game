# Performance and the large world

How a 2,560 × 2,560 block region runs on a laptop without a dedicated graphics card, and how to measure it.

## How it stays fast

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

## Benchmark

`src/pages/benchmark.html` builds about 200,000 buildings in 1,560 towns plus six east–west freeways, flies the
camera over them, and reports frame rate, frame times, draw calls and memory against the targets
(60 fps, under 300 draw calls, under 500 MB, no frame's own work over one frame). The result is also
in `window.benchmarkResult`. `?seconds=N` sets the flight's length.

With the dev server running, open http://localhost:5173/benchmark.html on the machine you want to
measure. The end-to-end suite runs a short flight too (`tests/e2e/benchmark.spec.ts`); it uses a software
renderer, so there it checks the world's size, draw calls and memory, and only reports frame rate.

[← Documentation index](README.md)
