/* Which chunks are drawn, and at what detail, around the camera. Pure maths: unit tested. */

/** Full detail, simplified, or a flat coloured square. */
export type DetailLevel = 'near' | 'mid' | 'far';

/** Ring outer edges, in chunks, measured as the larger of the column and row distance. */
export interface RingRadii {
  near: number;
  mid: number;
  far: number;
}

export interface ChunkPosition {
  chunkColumn: number;
  chunkRow: number;
}

/** Fog starts fading this far out at the closest zoom; it moves out as the camera pulls back. */
const CLOSEST_FOG_FAR = 190;
const FARTHEST_FOG_FAR = 560;

/** Fog distances for a camera this far from what it looks at. */
export function fogFor(cameraDistance: number): { near: number; far: number } {
  const far = Math.max(CLOSEST_FOG_FAR, Math.min(FARTHEST_FOG_FAR, cameraDistance * 2.6));
  return { near: far * 0.37, far };
}

/** Ring sizes for a camera distance: the far ring reaches just past where the fog hides everything. */
export function radiiFor(cameraDistance: number, chunkSize: number): RingRadii {
  const far = Math.ceil(fogFor(cameraDistance).far / chunkSize) + 1;
  return { near: 1, mid: Math.min(far - 1, cameraDistance > 90 ? 5 : 4), far };
}

export function chunkDistance(first: ChunkPosition, second: ChunkPosition): number {
  return Math.max(Math.abs(first.chunkColumn - second.chunkColumn), Math.abs(first.chunkRow - second.chunkRow));
}

const LEVEL_ORDER: readonly DetailLevel[] = ['near', 'mid', 'far'];

/**
 * The level a chunk should be drawn at, or null when it's out of range. A chunk moves to finer
 * detail as soon as it's inside a ring, but only drops to coarser detail once it's a full chunk
 * outside, so a camera resting on a ring's edge doesn't make chunks flicker between levels.
 */
export function desiredLevel(distance: number, current: DetailLevel | null, radii: RingRadii): DetailLevel | null {
  const plain: DetailLevel | null = distance <= radii.near ? 'near' : distance <= radii.mid ? 'mid' : distance <= radii.far ? 'far' : null;
  if (!current) return plain;
  const currentRadius = radii[current];
  const plainRank = plain ? LEVEL_ORDER.indexOf(plain) : LEVEL_ORDER.length;
  const currentRank = LEVEL_ORDER.indexOf(current);
  if (plainRank <= currentRank) return plain;
  // Coarser than now: hold the current level until a full chunk past its edge.
  return distance <= currentRadius + 1 ? current : plain;
}

/** Every chunk within `radius` of a centre chunk that lies on the map, nearest first. */
export function chunksAround(centre: ChunkPosition, radius: number, chunksPerSide: number): (ChunkPosition & { distance: number })[] {
  const found: (ChunkPosition & { distance: number })[] = [];
  for (let chunkRow = centre.chunkRow - radius; chunkRow <= centre.chunkRow + radius; chunkRow++) {
    if (chunkRow < 0 || chunkRow >= chunksPerSide) continue;
    for (let chunkColumn = centre.chunkColumn - radius; chunkColumn <= centre.chunkColumn + radius; chunkColumn++) {
      if (chunkColumn < 0 || chunkColumn >= chunksPerSide) continue;
      found.push({ chunkColumn, chunkRow, distance: chunkDistance(centre, { chunkColumn, chunkRow }) });
    }
  }
  return found.sort((first, second) => first.distance - second.distance);
}
