/* The alert cards in the map's bottom-right corner: at most three, most urgent first. */

import type { CityStatistics } from '../simulation/city-simulation';
import { NOT_ENOUGH_MONEY } from '../simulation/treasury';

export type AlertTone = 'warning' | 'info' | 'good' | 'caution';

export interface CityAlert {
  title: string;
  detail: string;
  tone: AlertTone;
}

export interface AlertInputs {
  stats: CityStatistics;
  balance: number;
  paused: boolean;
  /** A message from the last action, if it's still fresh. */
  recentNote: string | null;
}

export const MAXIMUM_ALERTS = 3;
export const LOW_TREASURY = 20;

export function cityAlerts({ stats, balance, paused, recentNote }: AlertInputs): CityAlert[] {
  const alerts: CityAlert[] = [];
  if (recentNote) alerts.push({ title: recentNote, detail: recentNote === NOT_ENOUGH_MONEY ? 'Raise taxes or wait for income.' : '', tone: 'warning' });
  if (paused) alerts.push({ title: 'Time is paused', detail: 'Press 1× in the bottom bar to bring the city to life.', tone: 'info' });
  if (balance < LOW_TREASURY) alerts.push({ title: 'Treasury running low', detail: 'Raise taxes or stop building services.', tone: 'warning' });
  if (stats.unemployment > 9) alerts.push({ title: `Unemployment at ${stats.unemployment.toFixed(1)}%`, detail: 'Zone shops or industry to create jobs.', tone: 'warning' });
  if (stats.demandHomes > 0.75) alerts.push({ title: 'Citizens want to move here', detail: 'Zone more homes in front of roads.', tone: 'good' });
  if (stats.demandIndustry > 0.75) alerts.push({ title: 'Workers need jobs', detail: 'Zone industry, away from homes.', tone: 'caution' });
  return alerts.slice(0, MAXIMUM_ALERTS);
}
