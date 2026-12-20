/* The freeway routes the player has sketched, in order. Changes go to the model (which builds
   them) and to the map overlay (which shows what's still to build). */

import type { CityModel } from '../../model/city/city-model';
import type { ExitMark, PlannerPoint } from '../../model/freeways/freeway-draft';
import type { FreewayPlan, FreewayRoute } from '../../model/freeways/freeway-network';
import type { GameSession } from '../game-session';

export interface PlannedRoute extends FreewayPlan {
  /** Crossings with large roads, marked when the route was finished. */
  exitMarks: readonly ExitMark[];
}

/** Shows plans on the map; implemented by the renderer. */
export interface PlanOverlay {
  showFreewayPlans(plans: readonly FreewayPlan[], routeFor: (planId: number) => FreewayRoute | undefined): void;
}

export interface RouteProgress {
  builtBlocks: number;
  totalBlocks: number;
}

export class FreewayPlanBook {
  private routes: PlannedRoute[] = [];
  private nextId = 1;

  constructor(
    private readonly model: CityModel,
    private readonly overlay: PlanOverlay,
    private readonly session: GameSession,
  ) {}

  get plans(): readonly PlannedRoute[] {
    return this.routes;
  }

  add(points: readonly PlannerPoint[], exitMarks: readonly ExitMark[]): void {
    this.routes = [...this.routes, { id: this.nextId++, points, exitMarks, build: false }];
    this.apply();
  }

  /** Ask the city to start building a route. */
  build(id: number): void {
    this.routes = this.routes.map((route) => (route.id === id ? { ...route, build: true } : route));
    this.apply();
  }

  remove(id: number): void {
    this.routes = this.routes.filter((route) => route.id !== id);
    this.apply();
  }

  progress(id: number): RouteProgress | null {
    const route = this.model.freeways.route(id);
    if (!route) return null;
    return { builtBlocks: Math.round(route.builtSamples / 2), totalBlocks: Math.round(route.lastSample / 2) };
  }

  /** The plans as saved. */
  snapshot(): { plans: PlannedRoute[]; nextId: number } {
    return { plans: structuredClone([...this.routes]), nextId: this.nextId };
  }

  /** Bring back saved plans (the model's routes are restored with the city). */
  restore(saved: { plans: PlannedRoute[]; nextId: number }): void {
    this.routes = structuredClone(saved.plans);
    this.nextId = saved.nextId;
    this.apply();
  }

  /** Redraw the overlay, e.g. after construction moved on. */
  refreshOverlay(): void {
    this.overlay.showFreewayPlans(this.routes, (id) => this.model.freeways.route(id));
  }

  private apply(): void {
    this.model.freeways.syncPlans(this.routes);
    this.refreshOverlay();
    this.session.notifyChanged();
  }
}
