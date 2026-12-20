/* Traffic outside the camera's near ring isn't simulated car by car: each chunk has a flow, worked
   out from what's built there, and the near ring gets cars in proportion to its share of the flow. */

import type { DevelopmentTotals } from '../map/storage/city-totals';

/** Relative trips a chunk's buildings make: homes send people out, workplaces and services draw them in. */
export function trafficFlowOf(totals: DevelopmentTotals): number {
  if (totals.roadBlocks <= 0) return 0;
  return totals.homeLevels + totals.commercialLevels * 1.5 + totals.industrialLevels + totals.serviceBlocks * 2;
}

/**
 * How many of the city's street cars drive in an area: its share of the city's flow, but at least a
 * few wherever there are roads with anything on them, so a quiet district never looks abandoned.
 */
export function carsForArea(cityCars: number, areaFlow: number, cityFlow: number): number {
  if (areaFlow <= 0 || cityFlow <= 0) return 0;
  return Math.max(Math.min(4, cityCars), Math.round(cityCars * Math.min(1, areaFlow / cityFlow)));
}
