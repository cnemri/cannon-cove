import { MinimapProjector2D } from '../modules/user-interface/MinimapProjector2D.js';

export class Minimap {
  constructor(canvas, worldRadius = 720) {
    this.canvas = canvas;
    this.ctx = canvas.getContext('2d');
    this.size = canvas.width;
    this.projector = new MinimapProjector2D({
      planarBounds: {
        minRight: -worldRadius, maxRight: worldRadius,
        minForward: -worldRadius, maxForward: worldRadius,
      },
      width: this.size,
      height: this.size,
      padding: 6,
    });
  }

  _p(pos) {
    return this.projector.project(pos, {});
  }

  render(player, enemies, islands) {
    const ctx = this.ctx;
    const s = this.size;
    ctx.clearRect(0, 0, s, s);

    // water
    ctx.fillStyle = '#0b2c40';
    ctx.beginPath();
    ctx.arc(s / 2, s / 2, s / 2 - 3, 0, Math.PI * 2);
    ctx.fill();
    ctx.save();
    ctx.beginPath();
    ctx.arc(s / 2, s / 2, s / 2 - 3, 0, Math.PI * 2);
    ctx.clip();

    // islands
    for (const isl of islands) {
      const c = this._p({ x: isl.x, y: 0, z: isl.z });
      const edge = this._p({ x: isl.x + isl.radius, y: 0, z: isl.z });
      const r = Math.max(3, Math.hypot(edge.x - c.x, edge.y - c.y));
      ctx.fillStyle = '#1c5e6b';
      ctx.beginPath();
      ctx.arc(c.x, c.y, r, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = '#c9a86e';
      ctx.beginPath();
      ctx.arc(c.x, c.y, r * 0.72, 0, Math.PI * 2);
      ctx.fill();
    }

    // enemies
    for (const e of enemies) {
      if (!e.alive) continue;
      const p = this._p(e.position);
      ctx.fillStyle = '#ff4b4b';
      ctx.beginPath();
      ctx.arc(p.x, p.y, 3.4, 0, Math.PI * 2);
      ctx.fill();
    }

    // player arrow
    if (player) {
      const p = this._p(player.position);
      const f = player.headingFrame().forward;
      const tip = this._p({ x: player.position.x + f.x * 40, y: 0, z: player.position.z + f.z * 40 });
      const ang = Math.atan2(tip.y - p.y, tip.x - p.x);
      ctx.save();
      ctx.translate(p.x, p.y);
      ctx.rotate(ang);
      ctx.fillStyle = '#ffe37a';
      ctx.beginPath();
      ctx.moveTo(7, 0);
      ctx.lineTo(-5, 4.5);
      ctx.lineTo(-5, -4.5);
      ctx.closePath();
      ctx.fill();
      ctx.restore();
    }

    ctx.restore();

    // frame ring
    ctx.strokeStyle = 'rgba(255,255,255,0.35)';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.arc(s / 2, s / 2, s / 2 - 3, 0, Math.PI * 2);
    ctx.stroke();
  }
}
