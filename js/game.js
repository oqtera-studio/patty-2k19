// Игровое состояние. Все действия игрока идут через методы Game,
// а наружу (в сеть) уходят только сообщения — подмена net.js на PeerJS ничего здесь не ломает.

import { MAX_PLAYERS, SPOTS, LAYOUT, clamp, zoneOf } from './config.js';
import { Player, makeLook, planRoute } from './player.js';
import * as scene from './scene.js';
import * as particles from './particles.js';
import * as audio from './audio.js';

const ACTS = new Set(['dance', 'laugh', 'vibe', 'drink', 'smoke']);

function cleanText(s, max) {
  return String(s || '').replace(/[\u0000-\u001f\u007f]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, max);
}

export class Game {
  constructor(net) {
    this.net = net;
    this.players = new Map();
    this.me = null;
    this.mood = 0;
    this._sentMood = -1;
    this.onEvent = null; // (type, player) => void
    net.onMessage((msg) => this.handleNet(msg));
  }

  get count() {
    return this.players.size;
  }

  // ---------- вход ----------
  join(nick) {
    const look = makeLook(nick);
    const me = new Player({
      id: this.net.id,
      nick,
      look,
      x: 140 + Math.random() * 80,
      y: 260 + Math.random() * 40,
      isLocal: true,
    });
    this.me = me;
    this.players.set(me.id, me);
    this.net.send({ t: 'join', nick, look, x: me.x, y: me.y });
  }

  leave() {
    this.net.send({ t: 'leave' });
  }

  // ---------- сеть: входящее ----------
  handleNet(msg) {
    const now = performance.now();
    switch (msg.t) {
      case 'join': {
        if (!this.me) return;
        const known = this.players.has(msg.id);
        if (!known && this.players.size >= MAX_PLAYERS) return;
        const nick = cleanText(msg.nick, 14) || 'Гость';
        let p = this.players.get(msg.id);
        if (!p) {
          p = new Player({ id: msg.id, nick, look: msg.look || makeLook(nick), x: +msg.x || 180, y: +msg.y || 260 });
          this.players.set(msg.id, p);
          if (this.onEvent) this.onEvent('join', p);
        }
        if (!msg.reply) {
          this.net.send({ t: 'join', reply: true, nick: this.me.nick, look: this.me.look, x: this.me.x, y: this.me.y });
        }
        break;
      }
      case 'move': {
        const p = this.players.get(msg.id);
        if (!p) return;
        p.x = +msg.x || p.x;
        p.y = +msg.y || p.y;
        p.setRoute(planRoute({ x: p.x, y: p.y }, { x: +msg.tx || p.x, y: +msg.ty || p.y }));
        break;
      }
      case 'say': {
        const p = this.players.get(msg.id);
        const text = cleanText(msg.text, 80);
        if (p && text) p.say(text, now);
        break;
      }
      case 'act': {
        const p = this.players.get(msg.id);
        if (p && ACTS.has(msg.type)) p.doAction(msg.type, now);
        break;
      }
      case 'leave': {
        const p = this.players.get(msg.id);
        if (p) {
          this.players.delete(msg.id);
          if (this.onEvent) this.onEvent('leave', p);
        }
        break;
      }
      default:
    }
  }

  // ---------- локальные действия ----------
  moveTo(x, y, onArrive = null) {
    const me = this.me;
    if (!me) return;
    const route = planRoute({ x: me.x, y: me.y }, { x, y });
    me.setRoute(route);
    me.onArrive = onArrive;
    const end = route[route.length - 1];
    this.net.send({ t: 'move', x: me.x, y: me.y, tx: end.x, ty: end.y });
  }

  tap(x, y) {
    const obj = scene.objectAt(x, y);
    if (obj === 'drinks') this.perform('drink');
    else if (obj === 'smoke') this.perform('smoke');
    else this.moveTo(x, y);
  }

  near(spot, r) {
    const me = this.me;
    return !!me && Math.hypot(me.x - spot.x, me.y - spot.y) <= r;
  }

  perform(type) {
    const me = this.me;
    if (!me || !ACTS.has(type)) return;
    const now = performance.now();

    if (type === 'drink' && !this.near(SPOTS.drinks, 40)) {
      this.moveTo(SPOTS.drinks.x, SPOTS.drinks.y, () => this.perform('drink'));
      return;
    }
    if (type === 'smoke' && !(zoneOf(me.y) === 'balcony' && this.near(SPOTS.smoke, 40))) {
      this.moveTo(SPOTS.smoke.x, SPOTS.smoke.y, () => this.perform('smoke'));
      return;
    }
    if (type === 'drink') me.facing = 1;
    if (type === 'smoke') me.facing = -1;
    me.doAction(type, now);
    this.net.send({ t: 'act', type });
  }

  say(text) {
    const me = this.me;
    const clean = cleanText(text, 80);
    if (!me || !clean) return false;
    me.say(clean, performance.now());
    this.net.send({ t: 'say', text: clean });
    audio.pop();
    return true;
  }

  toggleZone() {
    const me = this.me;
    if (!me) return;
    if (zoneOf(me.y) === 'room') this.moveTo(180, 132);
    else this.moveTo(180, 300);
  }

  // ---------- кадр ----------
  update(dt, now) {
    for (const p of this.players.values()) p.update(dt, now);
    particles.update(dt);

    if (this.me) {
      const target = clamp((LAYOUT.roomTop - this.me.y) / (LAYOUT.roomTop - 150), 0, 1);
      this.mood += (target - this.mood) * (1 - Math.exp(-dt * 4));
      if (Math.abs(this.mood - this._sentMood) > 0.02) {
        this._sentMood = this.mood;
        audio.setMood(this.mood);
      }
    }
  }

  draw(ctx, now) {
    const t = now / 1000;
    scene.drawBackground(ctx, t);
    const list = [...this.players.values()].sort((a, b) => a.y - b.y);
    for (const p of list) p.draw(ctx, now);
    particles.draw(ctx);
    scene.drawLighting(ctx, t, this.mood);
    for (const p of list) p.drawBubble(ctx, now);
  }
}
