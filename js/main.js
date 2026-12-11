// Точка входа: стартовый экран, канвас, управление, кнопки.

import { WORLD, QUICK_PHRASES, MAX_PLAYERS, SPOTS, zoneOf } from './config.js';
import { createNet } from './net.js';
import { buildScene } from './scene.js';
import { Game } from './game.js';
import * as audio from './audio.js';

const $ = (s) => document.querySelector(s);
const startEl = $('#start');
const gameEl = $('#game');
const stage = $('#stage');
const cv = $('#cv');
const ctx = cv.getContext('2d');

const net = createNet();
const game = new Game(net);
let running = false;
let scale = 1;

// ---------- старт ----------
function randomNick() {
  return 'Гость' + Math.floor(1000 + Math.random() * 9000);
}

function loadNick() {
  try {
    return localStorage.getItem('patty_nick') || '';
  } catch (e) {
    return '';
  }
}

$('#nick').value = loadNick() || randomNick();

$('#enterForm').addEventListener('submit', (e) => {
  e.preventDefault();
  let nick = $('#nick').value.replace(/[\u0000-\u001f\u007f]/g, '').trim().slice(0, 14);
  if (!nick) nick = randomNick();
  try {
    localStorage.setItem('patty_nick', nick);
  } catch (err) {
    /* приватный режим — не страшно */
  }
  audio.init(); // нужен жест пользователя
  startEl.classList.add('hidden');
  gameEl.classList.remove('hidden');
  buildScene();
  resize();
  game.join(nick);
  updateSoundBtn();
  running = true;
  last = performance.now();
  requestAnimationFrame(frame);
  toast('Тапни по полу, чтобы пойти. Дверь ведёт на балкон 🌃', 3600);
});

// ---------- канвас ----------
function resize() {
  const r = stage.getBoundingClientRect();
  if (!r.width || !r.height) return;
  scale = Math.min(r.width / WORLD.w, r.height / WORLD.h);
  const dpr = Math.min(window.devicePixelRatio || 1, 2.5);
  const cssW = WORLD.w * scale;
  const cssH = WORLD.h * scale;
  cv.style.width = cssW + 'px';
  cv.style.height = cssH + 'px';
  cv.width = Math.round(cssW * dpr);
  cv.height = Math.round(cssH * dpr);
  ctx.setTransform(cv.width / WORLD.w, 0, 0, cv.height / WORLD.h, 0, 0);
}
window.addEventListener('resize', resize);
window.addEventListener('orientationchange', () => setTimeout(resize, 200));

cv.addEventListener('pointerdown', (e) => {
  if (!running) return;
  e.preventDefault();
  const r = cv.getBoundingClientRect();
  const x = ((e.clientX - r.left) / r.width) * WORLD.w;
  const y = ((e.clientY - r.top) / r.height) * WORLD.h;
  closeSay();
  game.tap(x, y);
});

// ---------- цикл ----------
let last = 0;
let coldState = false;
function frame(now) {
  if (!running) return;
  requestAnimationFrame(frame);
  const dt = Math.min(0.05, (now - last) / 1000);
  last = now;
  game.update(dt, now);
  game.draw(ctx, now);
  const cold = game.mood > 0.5;
  if (cold !== coldState) {
    coldState = cold;
    document.body.classList.toggle('cold', cold);
  }
}

// ---------- кнопки ----------
const sayPanel = $('#sayPanel');
const sayInput = $('#sayInput');

function openSay() {
  sayPanel.classList.remove('hidden');
  setTimeout(() => sayInput.focus(), 30);
  setTimeout(resize, 60);
}
function closeSay() {
  if (sayPanel.classList.contains('hidden')) return;
  sayPanel.classList.add('hidden');
  sayInput.blur();
  setTimeout(resize, 60);
}

document.querySelectorAll('#bar button[data-act]').forEach((b) => {
  b.addEventListener('click', () => {
    const act = b.dataset.act;
    if (!running) return;
    if (act === 'say') {
      if (sayPanel.classList.contains('hidden')) openSay();
      else closeSay();
    } else if (act === 'door') {
      closeSay();
      game.toggleZone();
    } else if (act === 'sound') {
      audio.init();
      audio.toggle();
      updateSoundBtn();
    } else {
      closeSay();
      game.perform(act);
    }
  });
});

$('#sayForm').addEventListener('submit', (e) => {
  e.preventDefault();
  if (game.say(sayInput.value)) {
    sayInput.value = '';
    closeSay();
  }
});
$('#sayClose').addEventListener('click', closeSay);

const chips = $('#chips');
QUICK_PHRASES.forEach((p) => {
  const b = document.createElement('button');
  b.type = 'button';
  b.className = 'chip';
  b.textContent = p;
  b.addEventListener('click', () => {
    game.say(p);
    closeSay();
  });
  chips.appendChild(b);
});

function updateSoundBtn() {
  const on = audio.isEnabled();
  const b = $('#soundBtn');
  b.classList.toggle('off', !on);
  b.querySelector('.ico').textContent = on ? '🔊' : '🔇';
  b.querySelector('.lbl').textContent = on ? 'Бит' : 'Тишина';
}

// ---------- HUD ----------
let toastTimer = null;
function toast(text, ms = 2200) {
  const el = $('#toast');
  el.textContent = text;
  el.classList.add('show');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => el.classList.remove('show'), ms);
}

game.onEvent = (type, p) => {
  if (type === 'join') toast(`${p.nick} зашёл(ла) на пати 🎉`);
  else toast(`${p.nick} ушёл(ла)`);
};

setInterval(() => {
  if (!running || !game.me) return;
  const me = game.me;
  $('#zone').textContent = zoneOf(me.y) === 'room' ? '🏠 Комната' : '🌃 Балкон';
  $('#count').textContent = `👥 ${game.count}/${MAX_PLAYERS}`;
  $('#bar [data-act="drink"]').classList.toggle('near', game.near(SPOTS.drinks, 50));
  $('#bar [data-act="smoke"]').classList.toggle('near', zoneOf(me.y) === 'balcony');
}, 250);

window.addEventListener('pagehide', () => game.leave());
document.addEventListener('contextmenu', (e) => {
  if (e.target === cv) e.preventDefault();
});
