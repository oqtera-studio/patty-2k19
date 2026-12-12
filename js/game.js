// Игровое состояние. Все действия игрока идут через методы Game,
// а наружу (в сеть) уходят только сообщения — подмена net.js на PeerJS ничего здесь не ломает.

import { MAX_PLAYERS, SPOTS, LAYOUT, ALC, GUITAR, clamp, smooth, zoneOf } from './config.js';
import { Player, makeLook, planRoute } from './player.js';
import * as scene from './scene.js';
import * as particles from './particles.js';
import * as audio from './audio.js';

// Действия, которые видят остальные игроки (гитара уходит в сеть как 'strum')
const ACTS = new Set(['dance', 'laugh', 'vibe', 'drink', 'smoke', 'strum']);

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
    this._lastStrum = 0;

    // опьянение: сугубо локальное, в сеть не уходит
    this.alc = 0;
    this.inSoap = false;
    this.soapStart = 0;
    this.soapUntil = 0;
    this.wobbleStart = 0;
    this.wobbleUntil = 0;

    this.onEvent = null;   // (type, payload) => void: join | leave | tipsy | soap | sober | hint
    this.onSpeaker = null; // тап по колонке в комнате
    net.onMessage((msg) => this.handleNet(msg));
  }

  get count() {
    return this.players.size;
  }

  emit(type, payload) {
    if (this.onEvent) this.onEvent(type, payload);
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
          this.emit('join', p);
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
        if (!p || !ACTS.has(msg.type)) return;
        p.doAction(msg.type, now);
        if (msg.type === 'strum') {
          audio.guitar(0.5); // чужая гитара слышна тише
          scene.pluckGuitar(now / 1000);
        }
        break;
      }
      case 'leave': {
        const p = this.players.get(msg.id);
        if (p) {
          this.players.delete(msg.id);
          this.emit('leave', p);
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
    else if (obj === 'guitar') this.perform('guitar');
    else if (obj === 'speaker') {
      particles.spawn('note', x, y - 8);
      if (this.onSpeaker) this.onSpeaker();
    } else this.moveTo(x, y);
  }

  near(spot, r) {
    const me = this.me;
    return !!me && Math.hypot(me.x - spot.x, me.y - spot.y) <= r;
  }

  perform(type) {
    const me = this.me;
    if (!me) return;
    if (type === 'guitar') {
      this.playGuitar();
      return;
    }
    if (!ACTS.has(type)) return;
    const now = performance.now();

    if (type === 'drink') {
      if (me.hold && me.hold.type === 'drink') {
        this.emit('hint', 'Сначала допей 🥤');
        return;
      }
      if (!this.near(SPOTS.drinks, 40)) {
        this.moveTo(SPOTS.drinks.x, SPOTS.drinks.y, () => this.perform('drink'));
        return;
      }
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

  // Подойти к гитаре, дёрнуть струны и пойти дальше
  playGuitar() {
    const me = this.me;
    if (!me) return;
    if (zoneOf(me.y) !== 'room' || !this.near(SPOTS.guitar, 42)) {
      this.moveTo(SPOTS.guitar.x, SPOTS.guitar.y, () => this.playGuitar());
      return;
    }
    const now = performance.now();
    if (now - this._lastStrum < 350) return;
    this._lastStrum = now;
    me.facing = 1;
    me.doAction('strum', now);
    this.net.send({ t: 'act', type: 'strum' });
    audio.guitar(1);
    scene.pluckGuitar(now / 1000);
    particles.spawn('note', GUITAR.x - 6, GUITAR.top + 70);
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

  // ---------- опьянение ----------
  // 1-я стадия: после нескольких глотков экран на несколько секунд расплывается и покачивается.
  // 2-я стадия («мыльница»): сильная расфокусировка, держится soapMs после последнего глотка.
  addAlcohol(amount, now) {
    const prev = this.alc;
    this.alc = Math.min(ALC.max, this.alc + amount);
    if (this.inSoap) this.soapUntil = now + ALC.soapMs;
    if (this.alc >= ALC.soapAt) {
      if (!this.inSoap) {
        this.inSoap = true;
        this.soapStart = now;
        this.emit('soap');
      }
      this.soapUntil = now + ALC.soapMs;
    } else if (this.alc >= ALC.wobbleAt && !this.inSoap) {
      this.wobbleStart = now;
      this.wobbleUntil = now + ALC.wobbleMs;
      if (prev < ALC.wobbleAt) this.emit('tipsy');
    }
  }

  alcStage() {
    if (this.inSoap) return 2;
    return this.alc >= ALC.wobbleAt ? 1 : 0;
  }

  // Параметры визуального эффекта на текущий момент (применяются к канвасу в main.js)
  fx(now) {
    let soap = 0;
    if (this.inSoap) {
      const inK = smooth(clamp((now - this.soapStart) / 2500, 0, 1));
      const outK = smooth(clamp((this.soapUntil - now) / 8000, 0, 1));
      soap = Math.min(inK, outK);
    }
    let wob = 0;
    if (now < this.wobbleUntil) {
      wob = Math.sin(Math.PI * clamp((now - this.wobbleStart) / (this.wobbleUntil - this.wobbleStart), 0, 1));
    }
    const sway = soap + wob * 0.8;
    return {
      soap,
      wob,
      blur: soap * 4.2 + wob * 1.6,
      rot: Math.sin(now / 950) * 1.3 * sway,
      dx: Math.sin(now / 1300 + 1) * 5 * sway,
      dy: Math.cos(now / 1700) * 3 * sway,
      scale: 1 + 0.012 * soap * Math.sin(now / 2100),
      sat: 1 + 0.28 * soap + 0.1 * wob,
      contrast: 1 - 0.1 * soap,
      bright: 1 + 0.05 * soap,
    };
  }

  // ---------- кадр ----------
  update(dt, now) {
    for (const p of this.players.values()) p.update(dt, now);
    particles.update(dt);

    this.alc = Math.max(0, this.alc - ALC.decay * dt);
    if (this.me) {
      const sips = this.me.pollSips(now);
      if (sips) this.addAlcohol(sips * ALC.sip, now);
    }
    if (this.inSoap && now >= this.soapUntil) {
      this.inSoap = false;
      this.emit('sober');
    }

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
