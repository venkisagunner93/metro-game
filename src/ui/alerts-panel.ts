/* Alert cards in the map's bottom-right corner. */

import type { GameSession } from '../game/game-session';
import { cityAlerts, type AlertTone } from '../model/city/city-alerts';
import type { CityModel } from '../model/city/city-model';

const TONE_COLORS: Readonly<Record<AlertTone, { border: string; title: string }>> = {
  warning: { border: '#A8553F', title: '#F7B2A5' },
  info: { border: '#3D7BE0', title: '#B9D0F7' },
  good: { border: '#3F7A4A', title: '#A9E3B4' },
  caution: { border: '#8A6A2A', title: '#F5C46B' },
};

export class AlertsPanel {
  private shownKey = '';

  constructor(
    private readonly container: HTMLElement,
    private readonly model: CityModel,
    private readonly session: GameSession,
  ) {
    session.subscribe(() => { this.render(); });
    this.render();
  }

  private render(): void {
    const alerts = cityAlerts({
      stats: this.model.simulation.statistics(),
      balance: this.model.treasury.balance,
      paused: this.session.speed === 0,
      recentNote: this.session.recentNote,
    });
    // Rebuild only when the alerts change, so screen readers aren't re-read the same cards.
    const key = alerts.map((alert) => `${alert.title}|${alert.detail}`).join('/');
    if (key === this.shownKey) return;
    this.shownKey = key;
    this.container.replaceChildren(...alerts.map((alert) => {
      const card = document.createElement('div');
      card.className = 'alert-card';
      card.style.borderColor = TONE_COLORS[alert.tone].border;
      const title = document.createElement('b');
      title.className = 'alert-title';
      title.style.color = TONE_COLORS[alert.tone].title;
      title.textContent = alert.title;
      card.append(title);
      if (alert.detail) {
        const detail = document.createElement('span');
        detail.className = 'alert-detail';
        detail.textContent = alert.detail;
        card.append(detail);
      }
      return card;
    }));
  }
}
