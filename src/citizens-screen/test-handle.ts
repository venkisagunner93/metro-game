/* A window into the running Citizens page for browser tests: a canvas has no elements to look for.
   Installed in development builds only (see pages/citizens.ts). */

import { createCitizen, type Citizen } from '../engines/citizen/citizen';
import type { Citizens } from '../game/citizens/citizens';
import type { CitizensGraph } from './citizens-graph';

export interface CitizensTestHandle {
  /** Where a citizen's dot is in the window, in pixels. */
  dotOf(id: string): { x: number; y: number } | null;
  /** The city's citizens, as copies. */
  citizens(): Citizen[];
}

declare global {
  interface Window {
    citizensTest?: CitizensTestHandle;
  }
}

export function citizensTestHandle(citizens: Citizens, graph: CitizensGraph): CitizensTestHandle {
  return {
    dotOf: (id) => {
      const place = graph.positionOf(id);
      const { left, top } = graph.canvas.getBoundingClientRect();
      return place && { x: left + place.x, y: top + place.y };
    },
    citizens: () => citizens.all.map(createCitizen),
  };
}
