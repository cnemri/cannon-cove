import { UiStateModel } from '../modules/user-interface/UiStateModel.js';
import { DomHudRenderer } from '../modules/user-interface/DomHudRenderer.js';
import { NotificationQueue } from '../modules/user-interface/NotificationQueue.js';

export class Hud {
  constructor() {
    this.model = new UiStateModel({
      health: 100, maxHealth: 100,
      enemies: 0, score: 0, speed: 0,
      reload: 1, reloadMax: 1, ready: true,
    }, true);

    this.renderer = new DomHudRenderer(this.model)
      .bindStyleWidth('#hp-fill', 'health', 'maxHealth')
      .bindText('#hp-text', 'health', (v) => `${Math.max(0, Math.round(v))}`)
      .bindText('#enemies-text', 'enemies', (v) => `${v}`)
      .bindText('#score-text', 'score', (v) => `${v}`)
      .bindText('#speed-text', 'speed', (v) => `${Math.round(v)}`)
      .bindStyleWidth('#reload-fill', 'reload', 'reloadMax')
      .bindClassToggle('#reload-box', 'ready', 'ready', Boolean)
      .bindClassToggle('#hp-fill', 'health', 'low', (v) => v <= 30);
    this.renderer.attach();

    this.notifications = new NotificationQueue(4, 2600);
    this.feedEl = document.querySelector('#notifications');
    this.notifications.subscribe((visible) => this._renderFeed(visible));
  }

  _renderFeed(visible) {
    if (!this.feedEl) return;
    this.feedEl.innerHTML = '';
    for (const item of visible) {
      const div = document.createElement('div');
      div.className = `note note-${item.type}`;
      div.textContent = item.content;
      this.feedEl.appendChild(div);
    }
  }

  notify(text, type = 'info') {
    this.notifications.add(text, type);
  }

  update(dt, state) {
    this.model.patch(state);
    this.notifications.tick(dt * 1000);
  }
}
