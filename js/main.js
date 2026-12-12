// Точка входа: стартовый экран, канвас, управление, кнопки.

import { WORLD, QUICK_PHRASES, MAX_PLAYERS, SPOTS, ALC, zoneOf } from './config.js';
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

// Для отладки: добавь ?debug к адресу, и в консоли появится window.__patty
if (new URLSearchParams(location.search).has('debug')) window.__patty = { game, audio };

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
  audio.setStatusHandler(onAudioStatus);
  audio.init(); // звук стартует только после этого жеста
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
  audio.init(); // на случай, если браузер приостановил звук
  const r = cv.getBoundingClientRect();
  const x = ((e.clientX - r.left) / r.width) * WORLD.w;
  const y = ((e.clientY - r.top) / r.height) * WORLD.h;
  closeSay();
  game.tap(x, y);
});

// ---------- эффект опьянения ----------
let lastFilter = '';
let lastTransform = '';
function applyDrunkFx(f) {
  const filter = f.blur > 0.08
    ? `blur(${f.blur.toFixed(1)}px) saturate(${f.sat.toFixed(2)}) contrast(${f.contrast.toFixed(2)}) brightness(${f.bright.toFixed(2)})`
    : '';
  if (filter !== lastFilter) {
    cv.style.filter = filter;
    lastFilter = filter;
  }
  const tr = f.soap + f.wob > 0.01
    ? `translate(${f.dx.toFixed(1)}px,${f.dy.toFixed(1)}px) rotate(${f.rot.toFixed(2)}deg) scale(${f.scale.toFixed(3)})`
    : '';
  if (tr !== lastTransform) {
    cv.style.transform = tr;
    lastTransform = tr;
  }
}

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
  applyDrunkFx(game.fx(now));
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
  if (b.dataset.act === 'sound') return; // у «Бита» своя логика ниже
  b.addEventListener('click', () => {
    const act = b.dataset.act;
    if (!running) return;
    if (act === 'say') {
      if (sayPanel.classList.contains('hidden')) openSay();
      else closeSay();
    } else if (act === 'door') {
      closeSay();
      game.toggleZone();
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

// ---------- звук: «Бит» ----------
// Тап: следующий трек (если звук выключен, сначала включается). Долгое нажатие: вкл/выкл звук.
const soundBtn = $('#soundBtn');
let pressTimer = null;
let longFired = false;

function beatTap() {
  if (!running) return;
  audio.init();
  if (!audio.isEnabled()) {
    audio.toggle();
    toast(`🔊 Звук включён · ${audio.getState().title}`);
    updateSoundBtn();
    return;
  }
  audio.nextTrack();
  updateSoundBtn();
}

soundBtn.addEventListener('pointerdown', () => {
  longFired = false;
  clearTimeout(pressTimer);
  pressTimer = setTimeout(() => {
    longFired = true;
    audio.init();
    const on = audio.toggle();
    toast(on ? '🔊 Звук включён' : '🔇 Звук выключен');
    updateSoundBtn();
  }, 550);
});
['pointerup', 'pointerleave', 'pointercancel'].forEach((ev) => soundBtn.addEventListener(ev, () => clearTimeout(pressTimer)));
soundBtn.addEventListener('contextmenu', (e) => e.preventDefault());
soundBtn.addEventListener('click', () => {
  if (longFired) {
    longFired = false;
    return;
  }
  beatTap();
});
game.onSpeaker = beatTap;

function updateSoundBtn() {
  const s = audio.getState();
  soundBtn.classList.toggle('off', !s.enabled);
  soundBtn.querySelector('.ico').textContent = s.enabled ? '🔊' : '🔇';
  soundBtn.querySelector('.lbl').textContent = s.enabled ? (s.total > 1 ? `Бит ${s.pos}/${s.total}` : 'Бит') : 'Тишина';
}

function onAudioStatus({ status, track, fallback }) {
  const name = track.artist ? `${track.title} — ${track.artist}` : track.title;
  if (status === 'playing') toast(`🎵 ${name}${track.license ? ' · ' + track.license : ''}`, 3200);
  else if (status === 'loading') toast(`⏳ Загружаю «${track.title}», пока играет синт`, 3200);
  else if (status === 'failed') toast(`⚠️ «${track.title}» не загрузился, играет ${fallback.title}`, 3600);
  else if (status === 'blocked') toast(`⚠️ Браузер не дал включить «${track.title}», играет синт`, 3600);
  updateSoundBtn();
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
  switch (type) {
    case 'join': toast(`${p.nick} зашёл(ла) на пати 🎉`); break;
    case 'leave': toast(`${p.nick} ушёл(ла)`); break;
    case 'tipsy': toast('Немного поплыло… 🥴'); break;
    case 'soap': toast('«Мыльница»: всё плывёт 🫠', 3000); break;
    case 'sober': toast('Отпускает… 🙂'); break;
    case 'hint': toast(p); break;
    default:
  }
};

const alcEl = $('#alc');
const alcFill = $('#alcFill');
const alcLbl = $('#alcLbl');

setInterval(() => {
  if (!running || !game.me) return;
  const me = game.me;
  $('#zone').textContent = zoneOf(me.y) === 'room' ? '🏠 Комната' : '🌃 Балкон';
  $('#count').textContent = `👥 ${game.count}/${MAX_PLAYERS}`;
  $('#bar [data-act="drink"]').classList.toggle('near', game.near(SPOTS.drinks, 50));
  $('#bar [data-act="smoke"]').classList.toggle('near', zoneOf(me.y) === 'balcony');

  const stageNo = game.alcStage();
  alcEl.classList.toggle('hidden', game.alc < 1 && !game.inSoap);
  alcEl.dataset.stage = String(stageNo);
  alcFill.style.width = Math.round((game.alc / ALC.max) * 100) + '%';
  alcLbl.textContent = ['чуть-чуть', 'навеселе', 'мыльница'][stageNo];
  stage.classList.toggle('soap', game.inSoap);
}, 250);

window.addEventListener('pagehide', () => game.leave());
document.addEventListener('contextmenu', (e) => {
  if (e.target === cv) e.preventDefault();
});
