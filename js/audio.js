// Звук на Web Audio API.
//  - Плейлист: реальные треки из assets/music (js/tracks.js) + запасной синтезированный lo-fi.
//  - Гитара: сэмплы, которые генерируются алгоритмом Карплуса-Стронга, играют с рандомным playbackRate и громкостью.
//  - setMood(0..1): 0 — комната, 1 — балкон (музыка глушится фильтром и тише, добавляется ветер).
// Аудио запускается только после первого действия игрока (init() вызывается из обработчика клика).

import { lerp } from './config.js';
import { TRACKS } from './tracks.js';

let ctx = null;
let master = null;
let musicMix = null;   // вся музыка и гитара: здесь работают фильтр и громкость «улицы»
let muffle = null;
let bus = null;        // вход синтезированного бита
let fileGain = null;   // громкость файлового трека
let sfxBus = null;     // гитара и короткие звуки интерфейса
let windGain = null;
let noiseBuf = null;
let el = null;         // <audio> для файловых треков
let enabled = true;
let mood = 0;
let statusCb = null;

// ---------- плейлист ----------
const list = [
  ...TRACKS.map((t) => ({ ...t, kind: 'file', state: 'unknown' })),
  { kind: 'synth', title: 'Lo-fi 2019', artist: 'OQTERA (синтез)', license: '', state: 'ok' },
];
const SYNTH_INDEX = list.length - 1;
let cur = 0;
let token = 0;
let pending = null;
let wasPlayingFile = false;

export function setStatusHandler(fn) {
  statusCb = fn;
}

function emit(status, track, alt) {
  if (statusCb) statusCb({ status, track, fallback: alt || null });
}

export function getState() {
  const avail = list.filter((t) => t.state !== 'bad');
  const t = list[cur];
  return {
    pos: Math.max(1, avail.indexOf(t) + 1),
    total: avail.length,
    title: t.title,
    artist: t.artist,
    license: t.license,
    enabled,
  };
}

export function debugState() {
  return {
    cur,
    tracks: list.map((t) => ({ title: t.title, state: t.state })),
    synthOn,
    fileTime: el ? el.currentTime : null,
    filePaused: el ? el.paused : null,
    fileGain: fileGain ? fileGain.gain.value : null,
    ctxState: ctx ? ctx.state : null,
  };
}

const MIME = {
  mp3: 'audio/mpeg', ogg: 'audio/ogg', oga: 'audio/ogg', opus: 'audio/ogg; codecs=opus',
  m4a: 'audio/mp4', aac: 'audio/aac', wav: 'audio/wav', flac: 'audio/flac', webm: 'audio/webm',
};
function canPlay(t) {
  const ext = String(t.src).split('?')[0].split('.').pop().toLowerCase();
  const mime = MIME[ext];
  return !mime || !el.canPlayType || el.canPlayType(mime) !== '';
}

// Ждём, пока файл станет готов к воспроизведению (или упадёт с ошибкой / таймаутом)
function attempt(t) {
  return new Promise((resolve) => {
    let done = false;
    const finish = (ok) => {
      if (done) return;
      done = true;
      clearTimeout(to);
      el.removeEventListener('canplay', onOk);
      el.removeEventListener('error', onErr);
      if (pending === finish) pending = null;
      resolve(ok);
    };
    const onOk = () => finish(true);
    const onErr = () => finish(false);
    const to = setTimeout(() => finish(false), 20000);
    pending = finish;
    el.addEventListener('canplay', onOk);
    el.addEventListener('error', onErr);

    let remote = false;
    try {
      remote = new URL(t.src, location.href).origin !== location.origin;
    } catch (e) { /* считаем локальным */ }
    if (remote) el.crossOrigin = 'anonymous';
    else el.removeAttribute('crossorigin');
    el.src = t.src;
    el.load();
  });
}

function fileStop() {
  wasPlayingFile = false;
  if (el) el.pause();
  if (fileGain) fileGain.gain.setTargetAtTime(0, ctx.currentTime, 0.08);
}

function fallback(t, announce, why) {
  cur = SYNTH_INDEX;
  fileStop();
  synthStart();
  if (announce) emit(why || 'failed', t, list[SYNTH_INDEX]);
}

async function play(i, quiet = false) {
  const my = ++token;
  if (pending) pending(false);
  cur = i;
  const t = list[i];

  if (t.kind === 'synth') {
    fileStop();
    synthStart();
    if (!quiet) emit('playing', t);
    return;
  }
  if (!el || t.state === 'bad' || !canPlay(t)) {
    t.state = 'bad';
    fallback(t, !quiet);
    return;
  }

  fileStop();
  // Если файл не успел загрузиться за секунду, пока играет синт
  const standIn = setTimeout(() => {
    if (my === token) {
      synthStart();
      emit('loading', t);
    }
  }, 1200);
  const ok = await attempt(t);
  clearTimeout(standIn);
  if (my !== token) return;
  if (!ok) {
    t.state = 'bad';
    fallback(t, true);
    return;
  }
  try {
    await el.play();
  } catch (e) {
    if (my !== token) return;
    fallback(t, true, 'blocked');
    return;
  }
  if (my !== token) return;
  t.state = 'ok';
  wasPlayingFile = true;
  fileGain.gain.setTargetAtTime(1, ctx.currentTime, 0.15);
  synthStop(0.8);
  if (!quiet) emit('playing', t);
}

export function nextTrack() {
  if (!ctx) return null;
  let i = cur;
  for (let k = 0; k < list.length; k++) {
    i = (i + 1) % list.length;
    if (list[i].state !== 'bad') break;
  }
  play(i);
  return list[i];
}

// ---------- инициализация ----------
export function init() {
  if (ctx) {
    if (ctx.state === 'suspended') ctx.resume();
    return;
  }
  const AC = window.AudioContext || window.webkitAudioContext;
  if (!AC) return;
  ctx = new AC();
  if (ctx.state === 'suspended') ctx.resume();

  master = ctx.createGain();
  master.gain.value = enabled ? 0.8 : 0;
  muffle = ctx.createBiquadFilter();
  muffle.type = 'lowpass';
  muffle.frequency.value = 7500;
  muffle.Q.value = 0.5;
  musicMix = ctx.createGain();
  musicMix.connect(muffle);
  muffle.connect(master);
  master.connect(ctx.destination);

  bus = ctx.createGain();
  bus.gain.value = 0;
  bus.connect(musicMix);
  fileGain = ctx.createGain();
  fileGain.gain.value = 0;
  fileGain.connect(musicMix);
  sfxBus = ctx.createGain();
  sfxBus.gain.value = 0.9;
  sfxBus.connect(musicMix);

  try {
    el = new Audio();
    el.preload = 'auto';
    el.addEventListener('ended', () => nextTrack());
    ctx.createMediaElementSource(el).connect(fileGain);
  } catch (e) {
    el = null; // файловые треки недоступны, играет синт
  }

  noiseBuf = ctx.createBuffer(1, ctx.sampleRate * 2, ctx.sampleRate);
  const d = noiseBuf.getChannelData(0);
  for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;

  // Ветер: шум -> низкие частоты -> порывы (LFO) -> громкость по настроению
  const src = ctx.createBufferSource();
  src.buffer = noiseBuf;
  src.loop = true;
  const lp = ctx.createBiquadFilter();
  lp.type = 'lowpass';
  lp.frequency.value = 520;
  const gust = ctx.createGain();
  gust.gain.value = 0.6;
  const lfo = ctx.createOscillator();
  lfo.frequency.value = 0.17;
  const lfoDepth = ctx.createGain();
  lfoDepth.gain.value = 0.35;
  lfo.connect(lfoDepth);
  lfoDepth.connect(gust.gain);
  windGain = ctx.createGain();
  windGain.gain.value = 0;
  src.connect(lp);
  lp.connect(gust);
  gust.connect(windGain);
  windGain.connect(master);
  src.start();
  lfo.start();

  setMood(mood);
  setInterval(tick, 25);
  play(0, true);

  document.addEventListener('visibilitychange', () => {
    if (!ctx) return;
    if (document.hidden) {
      ctx.suspend();
      if (el && !el.paused) el.pause();
    } else {
      ctx.resume();
      if (el && wasPlayingFile) el.play().catch(() => {});
    }
  });
}

export function setMood(m) {
  mood = m;
  if (!ctx) return;
  const t = ctx.currentTime;
  muffle.frequency.setTargetAtTime(lerp(7500, 900, m), t, 0.25);
  musicMix.gain.setTargetAtTime(lerp(1, 0.62, m), t, 0.3);
  windGain.gain.setTargetAtTime(m * 0.15, t, 0.4);
}

export function toggle() {
  enabled = !enabled;
  if (ctx) master.gain.setTargetAtTime(enabled ? 0.8 : 0, ctx.currentTime, 0.08);
  return enabled;
}

export function isEnabled() {
  return enabled;
}

// ---------- синтезированный lo-fi (запасной вариант) ----------
const BPM = 76;
const SIXTEENTH = 60 / BPM / 4;
const PROG = [
  [53, 57, 60, 64], // Fmaj7
  [52, 55, 59, 62], // Em7
  [50, 53, 57, 60], // Dm7
  [48, 52, 55, 59], // Cmaj7
];
const BASS = [41, 40, 38, 36];
const MELODY = [72, 74, 76, 79, 81];
const mtof = (m) => 440 * Math.pow(2, (m - 69) / 12);

let synthOn = false;
let synthStopTimer = null;
let nextTime = 0;
let step = 0;
let bar = 0;

function synthStart() {
  if (!ctx) return;
  clearTimeout(synthStopTimer);
  const t = ctx.currentTime;
  if (!synthOn) {
    synthOn = true;
    nextTime = t + 0.1;
    step = 0;
    bar = 0;
  }
  bus.gain.cancelScheduledValues(t);
  bus.gain.setValueAtTime(bus.gain.value, t);
  bus.gain.linearRampToValueAtTime(1, t + 0.5);
}

function synthStop(sec = 0.6) {
  if (!ctx || !synthOn) return;
  const t = ctx.currentTime;
  bus.gain.cancelScheduledValues(t);
  bus.gain.setValueAtTime(bus.gain.value, t);
  bus.gain.linearRampToValueAtTime(0, t + sec);
  clearTimeout(synthStopTimer);
  synthStopTimer = setTimeout(() => { synthOn = false; }, sec * 1000 + 100);
}

function kick(t, v = 1) {
  const o = ctx.createOscillator();
  const g = ctx.createGain();
  o.type = 'sine';
  o.frequency.setValueAtTime(130, t);
  o.frequency.exponentialRampToValueAtTime(42, t + 0.12);
  g.gain.setValueAtTime(0.9 * v, t);
  g.gain.exponentialRampToValueAtTime(0.001, t + 0.3);
  o.connect(g);
  g.connect(bus);
  o.start(t);
  o.stop(t + 0.32);
}

function noiseHit(t, type, freq, q, dur, gain) {
  const s = ctx.createBufferSource();
  s.buffer = noiseBuf;
  const f = ctx.createBiquadFilter();
  f.type = type;
  f.frequency.value = freq;
  f.Q.value = q;
  const g = ctx.createGain();
  g.gain.setValueAtTime(gain, t);
  g.gain.exponentialRampToValueAtTime(0.001, t + dur);
  s.connect(f);
  f.connect(g);
  g.connect(bus);
  s.start(t, Math.random() * 1.5);
  s.stop(t + dur + 0.02);
}

function snare(t) {
  noiseHit(t, 'bandpass', 1800, 0.8, 0.18, 0.4);
  const o = ctx.createOscillator();
  const g = ctx.createGain();
  o.type = 'triangle';
  o.frequency.setValueAtTime(200, t);
  o.frequency.exponentialRampToValueAtTime(130, t + 0.08);
  g.gain.setValueAtTime(0.22, t);
  g.gain.exponentialRampToValueAtTime(0.001, t + 0.12);
  o.connect(g);
  g.connect(bus);
  o.start(t);
  o.stop(t + 0.14);
}

function hat(t, v) {
  noiseHit(t, 'highpass', 7000, 0.7, 0.05, 0.12 * v);
}

function pluck(t, midi, dur, vol) {
  const f = mtof(midi);
  const g = ctx.createGain();
  g.gain.setValueAtTime(0.0001, t);
  g.gain.exponentialRampToValueAtTime(vol, t + 0.012);
  g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
  const lp = ctx.createBiquadFilter();
  lp.type = 'lowpass';
  lp.frequency.value = 2400;
  const o1 = ctx.createOscillator();
  o1.type = 'sine';
  o1.frequency.value = f;
  o1.detune.value = (Math.random() - 0.5) * 12;
  const o2 = ctx.createOscillator();
  o2.type = 'triangle';
  o2.frequency.value = f * 2;
  const g2 = ctx.createGain();
  g2.gain.value = 0.22;
  o1.connect(g);
  o2.connect(g2);
  g2.connect(g);
  g.connect(lp);
  lp.connect(bus);
  o1.start(t);
  o2.start(t);
  o1.stop(t + dur + 0.05);
  o2.stop(t + dur + 0.05);
}

function bassNote(t, midi, dur) {
  const o = ctx.createOscillator();
  const g = ctx.createGain();
  o.type = 'sine';
  o.frequency.value = mtof(midi);
  g.gain.setValueAtTime(0.0001, t);
  g.gain.exponentialRampToValueAtTime(0.5, t + 0.015);
  g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
  o.connect(g);
  g.connect(bus);
  o.start(t);
  o.stop(t + dur + 0.05);
}

function scheduleStep(t0, s, b) {
  const t = t0 + (s % 2 ? SIXTEENTH * 0.14 : 0); // свинг

  if (s === 0 || s === 10) kick(t);
  if (s === 7 && b % 2) kick(t, 0.6);
  if (s === 4 || s === 12) snare(t);
  if (s % 2 === 0) hat(t, 0.8);
  else if (Math.random() < 0.4) hat(t, 0.35);

  if (s === 0) PROG[b].forEach((n) => pluck(t, n, SIXTEENTH * 14, 0.06));
  if (s === 6 || (s === 14 && Math.random() < 0.6)) {
    PROG[b].slice(1).forEach((n) => pluck(t, n, 0.5, 0.035));
  }
  if (s === 0) bassNote(t, BASS[b], SIXTEENTH * 6);
  if (s === 10) bassNote(t, BASS[b] + (b % 2 ? 0 : 12), SIXTEENTH * 3);

  if (s % 2 === 0 && s !== 0 && Math.random() < 0.18) {
    pluck(t, MELODY[Math.floor(Math.random() * MELODY.length)], 0.7, 0.03);
  }
  if (Math.random() < 0.12) {
    noiseHit(t + Math.random() * SIXTEENTH, 'highpass', 4000, 0.7, 0.008, 0.05); // шорох винила
  }
}

function tick() {
  if (!ctx || !synthOn) return;
  while (nextTime < ctx.currentTime + 0.12) {
    scheduleStep(nextTime, step, bar);
    nextTime += SIXTEENTH;
    step++;
    if (step === 16) {
      step = 0;
      bar = (bar + 1) % 4;
    }
  }
}

// ---------- короткие звуки ----------
export function pop() {
  if (!ctx || !enabled) return;
  const t = ctx.currentTime;
  const o = ctx.createOscillator();
  const g = ctx.createGain();
  o.type = 'sine';
  o.frequency.setValueAtTime(620, t);
  o.frequency.exponentialRampToValueAtTime(340, t + 0.09);
  g.gain.setValueAtTime(0.18, t);
  g.gain.exponentialRampToValueAtTime(0.001, t + 0.11);
  o.connect(g);
  g.connect(sfxBus);
  o.start(t);
  o.stop(t + 0.12);
}

// ---------- гитара ----------
// Струна по Карплусу-Стронгу: шумовой импульс в замкнутой линии задержки с усреднением.
// Буферы создаются лениво при первом использовании, чтобы не нагружать запуск.
function ks(freq, dur, damp) {
  const sr = ctx.sampleRate;
  const N = Math.floor(sr * dur);
  const out = new Float32Array(N);
  const L = Math.max(2, Math.round(sr / freq - 0.5));
  const line = new Float32Array(L);
  let y = 0;
  for (let i = 0; i < L; i++) {
    y += 0.55 * ((Math.random() * 2 - 1) - y); // тёплый, не слишком звонкий щипок
    line[i] = y;
  }
  let idx = 0;
  for (let n = 0; n < N; n++) {
    const a = line[idx];
    const b = line[(idx + 1) % L];
    line[idx] = (a + b) * 0.5 * damp;
    out[n] = a;
    idx = (idx + 1) % L;
  }
  return out;
}

function chord(notes, gap, dur, damp) {
  const sr = ctx.sampleRate;
  const out = new Float32Array(Math.floor(sr * dur));
  notes.forEach((f, i) => {
    const s = ks(f, dur, damp);
    const off = Math.floor(sr * gap * i);
    const gain = 1 - i * 0.04;
    for (let n = 0; n + off < out.length; n++) out[n + off] += s[n] * gain;
  });
  return out;
}

function toBuffer(data, peak = 0.6, fadeMs = 40) {
  let max = 0;
  for (let i = 0; i < data.length; i++) max = Math.max(max, Math.abs(data[i]));
  const k = max > 0 ? peak / max : 1;
  const fade = Math.floor((ctx.sampleRate * fadeMs) / 1000);
  for (let i = 0; i < data.length; i++) {
    let v = data[i] * k;
    const left = data.length - i;
    if (left < fade) v *= left / fade;
    data[i] = v;
  }
  const buf = ctx.createBuffer(1, data.length, ctx.sampleRate);
  buf.getChannelData(0).set(data);
  return buf;
}

const OPEN = [82.41, 110.0, 146.83, 196.0, 246.94, 329.63];
const PLUCK_NOTES = [82.41, 110.0, 146.83, 196.0, 246.94, 329.63, 123.47, 164.81, 220.0, 261.63];
const STRUMS = [
  [82.41, 123.47, 164.81, 196.0, 246.94, 329.63],   // Em
  [110.0, 164.81, 220.0, 261.63, 329.63],           // Am
  [98.0, 123.47, 146.83, 196.0, 246.94, 392.0],     // G
];
const ARPS = [
  [110.0, 164.81, 220.0, 261.63, 329.63],
  [82.41, 123.47, 164.81, 246.94, 329.63],
];
const gcache = new Map();

function sample(kind, idx) {
  const key = kind + idx;
  let b = gcache.get(key);
  if (b) return b;
  if (kind === 'pluck') b = toBuffer(ks(PLUCK_NOTES[idx], 1.8, 0.993));
  else if (kind === 'strum') b = toBuffer(chord(STRUMS[idx], 0.022, 1.9, 0.994));
  else if (kind === 'arp') b = toBuffer(chord(ARPS[idx], 0.085, 1.8, 0.993));
  else b = toBuffer(chord(OPEN, 0.012, 0.32, 0.93), 0.6, 120); // глухой удар по струнам
  gcache.set(key, b);
  return b;
}

// Одиночный щипок, короткий перебор или удар: случайный выбор, высота и громкость слегка плавают
export function guitar(vol = 1) {
  if (!ctx) return null;
  const r = Math.random();
  const kind = r < 0.42 ? 'pluck' : r < 0.7 ? 'strum' : r < 0.88 ? 'arp' : 'chop';
  const count = { pluck: PLUCK_NOTES.length, strum: STRUMS.length, arp: ARPS.length, chop: 1 }[kind];
  const src = ctx.createBufferSource();
  src.buffer = sample(kind, Math.floor(Math.random() * count));
  src.playbackRate.value = 0.96 + Math.random() * 0.08;
  const g = ctx.createGain();
  g.gain.value = vol * (0.55 + Math.random() * 0.4);
  src.connect(g);
  g.connect(sfxBus);
  src.start();
  return kind;
}
