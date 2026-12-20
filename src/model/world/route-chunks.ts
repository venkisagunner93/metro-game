/* Which part of each freeway route lies in which chunk. The world renderer draws a chunk's freeway
   pieces along with the rest of the chunk, so a route is cut into runs of samples, one run per stay
   in a chunk; each exit goes with the chunk its street foot is in. */

import type { FreewayExit, FreewayRoute } from '../freeway-network';

/** One stretch of a route inside one chunk. `from` = `to` when the chunk only holds an exit. */
export interface RouteChunkPart {
  chunkKey: number;
  from: number;
  to: number;
  exits: FreewayExit[];
}

/** The chunk under a point in block units, or -1 when it is off the map. */
export type ChunkKeyAtPoint = (column: number, row: number) => number;

/** Cut a route's built samples into per-chunk runs. A sample segment belongs to the chunk its midpoint is in. */
export function splitRouteByChunk(route: FreewayRoute, chunkKeyAtPoint: ChunkKeyAtPoint): RouteChunkPart[] {
  const parts: RouteChunkPart[] = [];
  for (let sampleNumber = 0; sampleNumber < route.builtSamples; sampleNumber++) {
    const middle = route.frameAt(sampleNumber + 0.5);
    const chunkKey = chunkKeyAtPoint(middle.column, middle.row);
    const current = parts[parts.length - 1];
    if (current?.chunkKey === chunkKey) current.to = sampleNumber + 1;
    else parts.push({ chunkKey, from: sampleNumber, to: sampleNumber + 1, exits: [] });
  }

  for (const exit of route.exits) {
    const foot = route.frameAt(exit.footPosition);
    const chunkKey = chunkKeyAtPoint(foot.column, foot.row);
    let home = parts.find((part) => part.chunkKey === chunkKey);
    if (!home) {
      home = { chunkKey, from: 0, to: 0, exits: [] };
      parts.push(home);
    }
    home.exits.push(exit);
  }
  return parts.filter((part) => part.chunkKey >= 0);
}

/** A short text that changes when a part's geometry would: used to tell which chunks to redraw. */
export function partSignature(part: RouteChunkPart): string {
  return `${String(part.from)}-${String(part.to)}:${part.exits.map((exit) => `${String(exit.farSample)}/${String(exit.endSample)}/${exit.kind}`).join(',')}`;
}
