// Звук на Web Audio API без внешних файлов.
// Lo-fi бит ~76 BPM со свингом, пэд "Rhodes", бас, шорох винила.
// setMood(0..1): 0 — комната, 1 — балкон (бит глушится, добавляется ветер).

import { lerp } from './config.js';

let ctx = null;
let master = null;
let bus = null;
let muffle = null;
let windGain = null;
let noiseBuf = null;
let timer = null;
let enabled = true;
let mood = 0;
let nextTime = 0;
let step = 0;
let bar = 0;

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

export function init() {
  if (ctx) {
    if (ctx.state === 'suspended') ctx.resume();
    return;
  }
  const AC = window.AudioContext || window.webkitAudioContext;
  if (!AC) return;
  ctx = new AC();

  master = ctx.createGain();
  master.gain.value = enabled ? 0.8 : 0;
  muffle = ctx.createBiquadFilter();
  muffle.type = 'lowpass';
  muffle.frequency.value = 7000;
  muffle.Q.value = 0.5;
  bus = ctx.createGain();
  bus.connect(muffle);
  muffle.connect(master);
  master.connect(ctx.destination);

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
  startBeat();

  document.addEventListener('visibilitychange', () => {
    if (!ctx) return;
    if (document.hidden) ctx.suspend();
    else ctx.resume();
  });
}

export function setMood(m) {
  mood = m;
  if (!ctx) return;
  const t = ctx.currentTime;
  muffle.frequency.setTargetAtTime(lerp(7000, 650, m), t, 0.25);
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

// ---------- инструменты ----------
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

// ---------- секвенсор ----------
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
  if (!ctx) return;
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

function startBeat() {
  nextTime = ctx.currentTime + 0.12;
  step = 0;
  bar = 0;
  timer = setInterval(tick, 25);
}

// Короткий звук отправки реплики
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
  g.connect(bus);
  o.start(t);
  o.stop(t + 0.12);
}
