/* The bottom bar: date and time, game speed, treasury, population (the number of citizens), jobs,
   unemployment, demand bars and the two approval rings. */

import type { GameSession } from '../game/game-session';
import { SPEED_OPTIONS, type GameSpeed } from '../game/game-speed';
import { calendarDate } from '../model/simulation/city-simulation';
import type { CityModel } from '../model/city/city-model';
import { LOW_TREASURY } from '../model/city/city-alerts';
import { requireElement } from './dom-helpers';
import { PillButtonGroup } from './pill-buttons';

/** Circumference of the approval rings (radius 20). */
const RING_LENGTH = 125.7;

const formatCount = (value: number) => Math.round(value).toLocaleString('en-US');
const percentOf = (share: number) => `${String(Math.round(share * 100))}%`;

export class StatusBar {
  private readonly date = requireElement('game-date', HTMLElement);
  private readonly treasury = requireElement('treasury-value', HTMLElement);
  private readonly flow = requireElement('treasury-flow', HTMLElement);
  private readonly population = requireElement('population-value', HTMLElement);
  private readonly jobs = requireElement('jobs-value', HTMLElement);
  private readonly unemployment = requireElement('unemployment-value', HTMLElement);
  private readonly demand = requireElement('demand-bars', HTMLElement);
  private readonly demandBars = {
    homes: requireElement('demand-homes', HTMLElement),
    shops: requireElement('demand-shops', HTMLElement),
    industry: requireElement('demand-industry', HTMLElement),
  };
  private readonly rings = {
    workers: { svg: requireElement('workers-approval-ring', SVGSVGElement), arc: requireElement('workers-approval-arc', SVGCircleElement), text: requireElement('workers-approval-text', SVGTextElement), name: 'Workers approval' },
    business: { svg: requireElement('business-approval-ring', SVGSVGElement), arc: requireElement('business-approval-arc', SVGCircleElement), text: requireElement('business-approval-text', SVGTextElement), name: 'Business approval' },
  };
  private readonly speedButtons: PillButtonGroup<GameSpeed>;

  constructor(
    private readonly model: CityModel,
    private readonly session: GameSession,
    /** "HH:MM" from the sky's day cycle. */
    private readonly clockTime: () => string,
    /** How many citizens the city has. */
    private readonly citizensCount: () => number,
  ) {
    this.speedButtons = new PillButtonGroup<GameSpeed>(requireElement('speed-buttons', HTMLElement), SPEED_OPTIONS, session.speed, (speed) => { session.speed = speed; });
    session.subscribe(() => { this.render(); });
    this.render();
  }

  render(): void {
    const stats = this.model.simulation.statistics();
    const balance = this.model.treasury.balance;
    const monthlyFlow = this.model.treasury.monthlyFlow;
    this.speedButtons.select(this.session.speed);
    this.date.textContent = `${calendarDate(this.model.simulation.day)}, ${this.clockTime()}`;

    this.treasury.textContent = `$${balance.toFixed(1)}M`;
    this.treasury.style.color = balance < LOW_TREASURY ? '#F19A8F' : '';
    this.flow.textContent = monthlyFlow ? `${monthlyFlow >= 0 ? '+' : '−'}$${Math.abs(monthlyFlow).toFixed(1)}M/mo` : '';
    this.flow.style.color = monthlyFlow >= 0 ? '#7FD6A4' : '#F19A8F';

    this.population.textContent = formatCount(this.citizensCount());
    this.jobs.textContent = formatCount(stats.jobs);
    this.unemployment.textContent = `${stats.unemployment.toFixed(1)}%`;

    this.demandBars.homes.style.height = percentOf(stats.demandHomes);
    this.demandBars.shops.style.height = percentOf(stats.demandShops);
    this.demandBars.industry.style.height = percentOf(stats.demandIndustry);
    this.demand.setAttribute('aria-label', `Demand: homes ${percentOf(stats.demandHomes)}, shops ${percentOf(stats.demandShops)}, industry ${percentOf(stats.demandIndustry)}`);

    this.showRing(this.rings.workers, stats.workersApproval);
    this.showRing(this.rings.business, stats.businessApproval);
  }

  private showRing(ring: { svg: SVGSVGElement; arc: SVGCircleElement; text: SVGTextElement; name: string }, approval: number): void {
    const rounded = Math.round(approval);
    ring.arc.setAttribute('visibility', 'visible');
    ring.arc.setAttribute('stroke-dasharray', `${(approval / 100 * RING_LENGTH).toFixed(1)} ${String(RING_LENGTH)}`);
    ring.text.textContent = `${String(rounded)}%`;
    ring.svg.setAttribute('aria-label', `${ring.name} ${String(rounded)} percent`);
  }
}
