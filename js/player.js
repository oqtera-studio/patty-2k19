// Персонаж: внешность по нику, движение по маршруту, действия и отрисовка.

import {
  WORLD, ZONES, SPOTS, DUR, WALK_SPEED,
  hashStr, mulberry32, clamp, zoneOf,
} from './config.js';
import * as particles from './particles.js';

const SKINS = ['#f3d2b3', '#e8b98f', '#c98e63', '#9c6a47', '#6f4630'];
const HAIRS = ['#1b1420', '#4a2a1c', '#8a5a2b', '#d9b15a', '#b83a5a', '#3a5ad9', '#e8e0d0'];
const HOODS = ['#e0584c', '#3fa9a0', '#e0a23f', '#7a5ad9', '#4a86d9', '#d95aa0', '#8bbf4a', '#d9d9d9'];

export function makeLook(nick) {
  const r = mulberry32(hashStr(nick || 'x'));
  const pick = (a) => a[Math.floor(r() * a.length)];
  return { skin: pick(SKINS), hair: pick(HAIRS), hood: pick(HOODS), style: Math.floor(r() * 3) };
}

export function clampToZone(p) {
  const z = ZONES[zoneOf(p.y)];
  return { x: clamp(p.x, z.x1, z.x2), y: clamp(p.y, z.y1, z.y2) };
}

// Маршрут с заходом через дверь, если зоны разные
export function planRoute(from, to) {
  const target = clampToZone(to);
  const fz = zoneOf(from.y);
  const tz = zoneOf(target.y);
  if (fz === tz) return [target];
  if (fz === 'room') {
    return [SPOTS.doorRoom, { x: 180, y: 178 }, SPOTS.doorBalcony, target].map((p) => ({ x: p.x, y: p.y }));
  }
  return [SPOTS.doorBalcony, { x: 180, y: 178 }, SPOTS.doorRoom, target].map((p) => ({ x: p.x, y: p.y }));
}

const smoothstep = (t) => t * t * (3 - 2 * t);

function wrapText(ctx, text, maxW) {
  const words = text.replace(/(\S{16})/g, '$1 ').split(' ');
  const lines = [];
  let cur = '';
  for (const w of words) {
    const test = cur ? cur + ' ' + w : w;
    if (ctx.measureText(test).width > maxW && cur) {
      lines.push(cur);
      cur = w;
    } else cur = test;
  }
  if (cur) lines.push(cur);
  return lines.slice(0, 4);
}

export class Player {
  constructor({ id, nick, look, x, y, isLocal = false }) {
    this.id = id;
    this.nick = nick;
    this.look = look || makeLook(nick);
    this.x = x;
    this.y = y;
    this.isLocal = isLocal;
    this.route = [];
    this.facing = 1;
    this.moving = false;
    this.walkT = 0;
    this.act = null;   // {type, start, dur}: dance | laugh | vibe
    this.hold = null;  // {type, start, until}: drink | smoke
    this.bubble = null;
    this.onArrive = null;
    this._fx1 = 0;
    this._fx2 = 0;
  }

  setRoute(points) {
    this.route = points.map((p) => ({ x: p.x, y: p.y }));
  }

  say(text, now) {
    this.bubble = { text, until: now + DUR.bubble, start: now };
  }

  doAction(type, now) {
    if (type === 'dance' || type === 'laugh' || type === 'vibe') {
      this.act = { type, start: now, dur: DUR[type] };
      this._fx1 = 0;
    } else if (type === 'drink') {
      this.hold = { type: 'drink', start: now, until: now + DUR.drinkHold };
    } else if (type === 'smoke') {
      if (zoneOf(this.y) === 'balcony') this.hold = { type: 'smoke', start: now, until: now + DUR.smokeHold };
    }
  }

  // Подъём руки к лицу (0..1) для напитка и сигареты
  handRaise(now) {
    if (!this.hold) return 0;
    const s = (now - this.hold.start) / 1000;
    if (this.hold.type === 'drink') {
      const ph = s % 3.2;
      return ph > 0.3 && ph < 1.5 ? Math.sin(((ph - 0.3) / 1.2) * Math.PI) : 0;
    }
    const ph = s % 4;
    if (ph >= 1.8) return 0;
    const up = smoothstep(Math.min(1, ph / 0.4));
    const down = ph > 1.5 ? (1.8 - ph) / 0.3 : 1;
    return up * down;
  }

  smokePhase(now) {
    return this.hold && this.hold.type === 'smoke' ? ((now - this.hold.start) / 1000) % 4 : -1;
  }

  update(dt, now) {
    if (this.route.length) {
      const wp = this.route[0];
      const dx = wp.x - this.x;
      const dy = wp.y - this.y;
      const d = Math.hypot(dx, dy);
      const step = WALK_SPEED * dt;
      if (d <= step) {
        this.x = wp.x;
        this.y = wp.y;
        this.route.shift();
        if (!this.route.length && this.onArrive) {
          const cb = this.onArrive;
          this.onArrive = null;
          cb();
        }
      } else {
        this.x += (dx / d) * step;
        this.y += (dy / d) * step;
        if (Math.abs(dx) > 0.4) this.facing = dx > 0 ? 1 : -1;
      }
      this.moving = true;
      this.walkT += dt * 10;
    } else {
      this.moving = false;
    }

    if (this.moving && this.act && (this.act.type === 'dance' || this.act.type === 'vibe')) this.act = null;
    if (this.act && now - this.act.start > this.act.dur) this.act = null;
    if (this.hold) {
      if (now > this.hold.until) this.hold = null;
      else if (this.hold.type === 'smoke' && zoneOf(this.y) !== 'balcony') this.hold = null;
    }
    if (this.bubble && now > this.bubble.until) this.bubble = null;

    this.spawnEffects(dt, now);
  }

  spawnEffects(dt, now) {
    this._fx1 -= dt;
    this._fx2 -= dt;
    const a = this.act && this.act.type;
    if (this._fx1 <= 0) {
      if (a === 'dance') {
        particles.spawn('note', this.x + (Math.random() - 0.5) * 18, this.y - 44);
        this._fx1 = 0.35;
      } else if (a === 'laugh') {
        particles.spawn('text', this.x + (Math.random() - 0.5) * 24, this.y - 46, { text: 'ха-ха', color: '#fff0a8', size: 11 });
        this._fx1 = 0.55;
      } else if (a === 'vibe') {
        particles.spawn('spark', this.x + (Math.random() - 0.5) * 34, this.y - 14 - Math.random() * 26);
        this._fx1 = 0.28;
      }
    }
    if (this.hold && this.hold.type === 'smoke') {
      const ph = this.smokePhase(now);
      const tip = this.tipWorld(now);
      if (this._fx2 <= 0) {
        particles.spawn('smoke', tip.x, tip.y, { r1: 7, alpha: 0.22, life: 2.4 });
        this._fx2 = 0.22;
      }
      if (ph >= 1.8 && ph < 2.9 && Math.random() < dt * 14) {
        const m = this.mouthWorld();
        particles.spawn('smoke', m.x, m.y, { r1: 13, alpha: 0.42, life: 3.2, vy: -(10 + Math.random() * 8) });
      }
    }
  }

  mouthWorld() {
    return { x: this.x + this.facing * 1.5, y: this.y - 20 };
  }

  rightHand(now) {
    const r = this.handRaise(now);
    return { x: 10 - 6 * r, y: -8 - 12 * r, r };
  }

  tipWorld(now) {
    const h = this.rightHand(now);
    return { x: this.x + this.facing * (h.x - 3), y: this.y + h.y - 5 };
  }

  pose(t, now) {
    let L = { x: -10, y: -8 };
    let R = { x: 10, y: -8 };
    const sw = this.moving ? Math.sin(this.walkT) * 2.5 : 0;
    L.y += sw;
    R.y -= sw;
    const a = this.act && this.act.type;
    if (a === 'dance') {
      const s = Math.sin(t * 9);
      L = { x: -11, y: -30 - s * 3 };
      R = { x: 11, y: -30 + s * 3 };
    } else if (a === 'laugh') {
      const s = Math.sin(t * 45);
      L = { x: -6, y: -9 + s };
      R = { x: 6, y: -9 - s };
    } else if (a === 'vibe') {
      const s = Math.sin(t * 2);
      L = { x: -13, y: -20 + s * 3 };
      R = { x: 13, y: -20 - s * 3 };
    }
    let raise = 0;
    if (this.hold && !(a === 'dance' || a === 'vibe')) {
      raise = this.handRaise(now);
      R = { x: 10 - 6 * raise, y: -8 - 12 * raise };
    }
    return { L, R, raise };
  }

  draw(ctx, now) {
    const t = now / 1000;
    const a = this.act && this.act.type;
    const k = this.look;

    let bob = 0;
    let rot = 0;
    if (this.moving) bob = Math.abs(Math.sin(this.walkT)) * 1.6;
    if (a === 'dance') { bob = Math.abs(Math.sin(t * 9)) * 4; rot = Math.sin(t * 5) * 0.12; }
    else if (a === 'laugh') { bob = Math.abs(Math.sin(t * 22)) * 1.5; rot = Math.sin(t * 45) * 0.06; }
    else if (a === 'vibe') { rot = Math.sin(t * 2) * 0.1; }

    // тень и аура "вайба"
    ctx.fillStyle = 'rgba(0,0,0,0.38)';
    ctx.beginPath();
    ctx.ellipse(this.x, this.y + 2, 11 - bob * 0.3, 4, 0, 0, Math.PI * 2);
    ctx.fill();
    if (a === 'vibe') {
      const pulse = 1 + 0.15 * Math.sin(t * 4);
      ctx.save();
      ctx.globalCompositeOperation = 'lighter';
      ctx.strokeStyle = `hsla(${(t * 70) % 360},90%,65%,0.65)`;
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.ellipse(this.x, this.y + 2, 20 * pulse, 8 * pulse, 0, 0, Math.PI * 2);
      ctx.stroke();
      const g = ctx.createRadialGradient(this.x, this.y - 16, 4, this.x, this.y - 16, 38);
      g.addColorStop(0, `hsla(${(t * 70 + 60) % 360},90%,65%,0.28)`);
      g.addColorStop(1, 'rgba(0,0,0,0)');
      ctx.fillStyle = g;
      ctx.fillRect(this.x - 40, this.y - 56, 80, 80);
      ctx.restore();
    }

    const { L, R, raise } = this.pose(t, now);

    ctx.save();
    ctx.translate(this.x, this.y - bob);
    ctx.scale(this.facing, 1);
    ctx.rotate(rot);

    // ноги
    const lw = this.moving ? Math.sin(this.walkT) * 2.2 : 0;
    ctx.fillStyle = '#26202e';
    ctx.beginPath(); ctx.ellipse(-4, -1 + lw, 3.6, 2.6, 0, 0, 7); ctx.fill();
    ctx.beginPath(); ctx.ellipse(4, -1 - lw, 3.6, 2.6, 0, 0, 7); ctx.fill();

    // руки (рукава)
    ctx.strokeStyle = k.hood;
    ctx.lineWidth = 5;
    ctx.lineCap = 'round';
    ctx.beginPath(); ctx.moveTo(-8, -13); ctx.lineTo(L.x, L.y); ctx.stroke();
    ctx.beginPath(); ctx.moveTo(8, -13); ctx.lineTo(R.x, R.y); ctx.stroke();

    // тело (худи)
    ctx.fillStyle = k.hood;
    ctx.beginPath(); ctx.ellipse(0, -9, 10.5, 9.5, 0, 0, 7); ctx.fill();
    ctx.fillStyle = 'rgba(0,0,0,0.18)';
    ctx.beginPath(); ctx.ellipse(0, -6, 6, 3.2, 0, 0, 7); ctx.fill();
    ctx.fillStyle = 'rgba(255,255,255,0.14)';
    ctx.beginPath(); ctx.ellipse(-3, -13, 5, 2.4, -0.4, 0, 7); ctx.fill();

    // кисти
    ctx.fillStyle = k.skin;
    ctx.beginPath(); ctx.arc(L.x, L.y, 2.8, 0, 7); ctx.fill();
    ctx.beginPath(); ctx.arc(R.x, R.y, 2.8, 0, 7); ctx.fill();

    // голова
    ctx.fillStyle = k.skin;
    ctx.beginPath(); ctx.arc(0, -24, 8.6, 0, 7); ctx.fill();

    // волосы / шапка
    ctx.fillStyle = k.style === 2 ? '#2b2438' : k.hair;
    ctx.beginPath();
    ctx.arc(0, -24, 9.2, Math.PI * 1.04, Math.PI * 1.96);
    ctx.closePath();
    ctx.fill();
    if (k.style === 1) {
      ctx.fillRect(-9.2, -26, 3, 13);
      ctx.fillRect(6.2, -26, 3, 13);
    } else if (k.style === 2) {
      ctx.fillStyle = k.hood;
      ctx.fillRect(-8.8, -28.4, 17.6, 3);
    }

    // лицо
    const closed = a === 'vibe' || a === 'laugh' || (this.hold && this.hold.type === 'smoke' && raise > 0.5);
    ctx.strokeStyle = '#1a1220';
    ctx.fillStyle = '#1a1220';
    ctx.lineWidth = 1.2;
    if (closed) {
      ctx.beginPath(); ctx.arc(-3.2, -23.4, 1.6, 0.15 * Math.PI, 0.85 * Math.PI); ctx.stroke();
      ctx.beginPath(); ctx.arc(3.2, -23.4, 1.6, 0.15 * Math.PI, 0.85 * Math.PI); ctx.stroke();
    } else {
      ctx.beginPath(); ctx.arc(-3.2, -23.4, 1.15, 0, 7); ctx.fill();
      ctx.beginPath(); ctx.arc(3.2, -23.4, 1.15, 0, 7); ctx.fill();
    }
    if (a === 'laugh') {
      ctx.fillStyle = '#5a1a2a';
      ctx.beginPath(); ctx.ellipse(0, -19.2, 3, 2.2 + Math.abs(Math.sin(t * 22)) * 1.2, 0, 0, 7); ctx.fill();
    } else {
      ctx.beginPath(); ctx.arc(0, -20.4, 2.4, 0.2 * Math.PI, 0.8 * Math.PI); ctx.stroke();
    }

    // предмет в руке
    if (this.hold) {
      if (this.hold.type === 'drink') {
        ctx.save();
        ctx.translate(R.x, R.y - 1);
        ctx.rotate(-0.55 * raise);
        ctx.fillStyle = '#d8332f';
        ctx.beginPath();
        ctx.moveTo(-3.6, -6); ctx.lineTo(3.6, -6); ctx.lineTo(2.6, 3); ctx.lineTo(-2.6, 3);
        ctx.closePath(); ctx.fill();
        ctx.fillStyle = '#f5e6d0';
        ctx.fillRect(-3.6, -6.6, 7.2, 1.6);
        ctx.strokeStyle = '#ffffff';
        ctx.lineWidth = 0.9;
        ctx.beginPath(); ctx.moveTo(1, -6); ctx.lineTo(2.4, -10); ctx.stroke();
        ctx.restore();
      } else {
        ctx.strokeStyle = '#f2ece0';
        ctx.lineWidth = 1.6;
        ctx.lineCap = 'butt';
        ctx.beginPath();
        ctx.moveTo(R.x, R.y - 1);
        ctx.lineTo(R.x - 3.2, R.y - 5.2);
        ctx.stroke();
      }
    }
    ctx.restore();

    // огонёк сигареты (светится)
    if (this.hold && this.hold.type === 'smoke') {
      const tip = this.tipWorld(now);
      const bright = 0.5 + raise * 0.5 + 0.1 * Math.sin(t * 9);
      ctx.save();
      ctx.globalCompositeOperation = 'lighter';
      const g = ctx.createRadialGradient(tip.x, tip.y - bob, 0, tip.x, tip.y - bob, 9);
      g.addColorStop(0, `rgba(255,150,60,${0.85 * bright})`);
      g.addColorStop(1, 'rgba(255,90,30,0)');
      ctx.fillStyle = g;
      ctx.fillRect(tip.x - 9, tip.y - bob - 9, 18, 18);
      ctx.restore();
      ctx.fillStyle = `rgba(255,${130 + 70 * bright | 0},60,1)`;
      ctx.beginPath(); ctx.arc(tip.x, tip.y - bob, 1.3, 0, 7); ctx.fill();
    }

    // ник
    ctx.font = '600 9px system-ui, sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    const tw = ctx.measureText(this.nick).width + 8;
    ctx.fillStyle = 'rgba(10,6,20,0.55)';
    ctx.beginPath();
    if (ctx.roundRect) ctx.roundRect(this.x - tw / 2, this.y + 7, tw, 12, 6); else ctx.rect(this.x - tw / 2, this.y + 7, tw, 12);
    ctx.fill();
    ctx.fillStyle = this.isLocal ? '#ffd27a' : '#f1e9ff';
    ctx.fillText(this.nick, this.x, this.y + 13.5);
  }

  drawBubble(ctx, now) {
    if (!this.bubble) return;
    const el = now - this.bubble.start;
    const left = this.bubble.until - now;
    ctx.save();
    ctx.globalAlpha = clamp(Math.min(el / 120, left / 400), 0, 1);
    ctx.font = '500 11px system-ui, sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    const lines = wrapText(ctx, this.bubble.text, 130);
    const w = Math.max(...lines.map((l) => ctx.measureText(l).width)) + 14;
    const h = lines.length * 14 + 8;
    const bx = clamp(this.x - w / 2, 4, WORLD.w - w - 4);
    const by = this.y - 40 - h;
    ctx.fillStyle = '#fffaf0';
    ctx.beginPath();
    if (ctx.roundRect) ctx.roundRect(bx, by, w, h, 9); else ctx.rect(bx, by, w, h);
    ctx.fill();
    ctx.beginPath();
    const tx = clamp(this.x, bx + 10, bx + w - 10);
    ctx.moveTo(tx - 4, by + h - 0.5);
    ctx.lineTo(tx + 4, by + h - 0.5);
    ctx.lineTo(tx, by + h + 5);
    ctx.closePath();
    ctx.fill();
    ctx.fillStyle = '#2a1830';
    lines.forEach((l, i) => ctx.fillText(l, bx + w / 2, by + 4 + 7 + i * 14));
    ctx.restore();
  }
}
