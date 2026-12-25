import { describe, expect, it } from 'vitest';
import { GRID_SIZE } from '../../../../src/config';
import { PlannerViewport, SMALLEST_SPAN } from '../../../../src/game/freeway-planning/planner-viewport';

describe('PlannerViewport', () => {
  it('centres on a point and maps view fractions to blocks', () => {
    const view = new PlannerViewport(GRID_SIZE / 2, GRID_SIZE / 2);
    expect(view.span).toBe(SMALLEST_SPAN);
    expect(view.pointAt(0.5, 0.5)).toEqual([GRID_SIZE / 2, GRID_SIZE / 2]);
    expect(view.pointAt(0, 0)).toEqual([GRID_SIZE / 2 - SMALLEST_SPAN / 2, GRID_SIZE / 2 - SMALLEST_SPAN / 2]);
  });

  it('never shows anything off the map', () => {
    const view = new PlannerViewport(0, 0);
    expect(view.left).toBe(0);
    expect(view.top).toBe(0);
    view.pan(-500, -500);
    expect(view.left).toBe(0);
  });

  it('zooms out no further than the whole map, and in no closer than the original region', () => {
    const view = new PlannerViewport(GRID_SIZE / 2, GRID_SIZE / 2);
    for (let step = 0; step < 20; step++) view.zoom(2);
    expect(view.span).toBe(GRID_SIZE);
    for (let step = 0; step < 20; step++) view.zoom(0.5);
    expect(view.span).toBe(SMALLEST_SPAN);
  });

  it('keeps the block under the cursor in place while zooming', () => {
    const view = new PlannerViewport(GRID_SIZE / 2, GRID_SIZE / 2, SMALLEST_SPAN * 4);
    const before = view.pointAt(0.25, 0.75);
    view.zoom(0.5, 0.25, 0.75);
    const after = view.pointAt(0.25, 0.75);
    expect(after[0]).toBeCloseTo(before[0]);
    expect(after[1]).toBeCloseTo(before[1]);
  });
});
