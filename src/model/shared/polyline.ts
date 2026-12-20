/* Polylines: lines through points, sampled at even spacing. */

/** Resample a polyline at equal spacing. */
export function resamplePolyline(points: readonly (readonly [number, number])[], spacing: number): [number, number][] {
  const first = points[0];
  if (!first) return [];
  const samples: [number, number][] = [[first[0], first[1]]];
  let carried = 0;
  for (let pointNumber = 1; pointNumber < points.length; pointNumber++) {
    const from = points[pointNumber - 1] as readonly [number, number];
    const to = points[pointNumber] as readonly [number, number];
    const segmentLength = Math.hypot(to[0] - from[0], to[1] - from[1]);
    let position = 0;
    while (segmentLength > 0 && carried + (segmentLength - position) >= spacing) {
      position += spacing - carried;
      samples.push([from[0] + (to[0] - from[0]) * position / segmentLength, from[1] + (to[1] - from[1]) * position / segmentLength]);
      carried = 0;
    }
    carried += segmentLength - position;
  }
  return samples;
}
