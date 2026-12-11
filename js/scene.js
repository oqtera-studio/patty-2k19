// Сцена: статический слой (кэшируется), мерцающие детали и освещение.
// Порядок кадра: drawBackground -> персонажи/частицы -> drawLighting.

import { WORLD, LAYOUT, TABLE, LAMP, SPEAKER, mulberry32, clamp } from './config.js';

const SS = 2; // суперсэмплинг статического слоя
let layer = null;
const cityWindows = [];
const beacons = [];
const bulbs = [];

const rr = (c, x, y, w, h, r) => {
  c.beginPath();
  if (c.roundRect) c.roundRect(x, y, w, h, r);
  else c.rect(x, y, w, h);
};

function glow(ctx, x, y, r, rgb, a) {
  const g = ctx.createRadialGradient(x, y, 0, x, y, r);
  g.addColorStop(0, `rgba(${rgb[0]},${rgb[1]},${rgb[2]},${a})`);
  g.addColorStop(1, `rgba(${rgb[0]},${rgb[1]},${rgb[2]},0)`);
  ctx.fillStyle = g;
  ctx.fillRect(x - r, y - r, r * 2, r * 2);
}

// ---------- статика ----------
function drawSky(c, rnd) {
  const g = c.createLinearGradient(0, 0, 0, LAYOUT.railingY);
  g.addColorStop(0, '#060921');
  g.addColorStop(0.55, '#1d1250');
  g.addColorStop(1, '#5a2a6a');
  c.fillStyle = g;
  c.fillRect(0, 0, WORLD.w, LAYOUT.railingY);

  for (let i = 0; i < 45; i++) {
    c.fillStyle = `rgba(255,255,255,${0.3 + rnd() * 0.6})`;
    const s = 0.5 + rnd() * 0.9;
    c.fillRect(rnd() * WORLD.w, rnd() * 50, s, s);
  }

  // луна
  glow(c, 304, 24, 40, [190, 210, 255], 0.35);
  c.fillStyle = '#f2f0dc';
  c.beginPath();
  c.arc(304, 24, 9, 0, Math.PI * 2);
  c.fill();
  c.fillStyle = 'rgba(190,190,170,0.5)';
  c.beginPath(); c.arc(301, 22, 2, 0, 7); c.fill();
  c.beginPath(); c.arc(307, 27, 1.5, 0, 7); c.fill();

  // дальние дома
  let x = -10;
  while (x < WORLD.w) {
    const w = 18 + rnd() * 18;
    const h = 14 + rnd() * 22;
    c.fillStyle = '#231a55';
    c.fillRect(x, 90 - h, w, h);
    x += w + 1;
  }
  // ближние дома + окна
  x = -6;
  while (x < WORLD.w) {
    const w = 16 + rnd() * 16;
    const h = 22 + rnd() * 38;
    const top = 90 - h;
    c.fillStyle = '#0d0e2c';
    c.fillRect(x, top, w, h);
    c.fillStyle = '#14163a';
    c.fillRect(x, top, 2, h);
    for (let wy = top + 6; wy < 80; wy += 7) {
      for (let wx = x + 4; wx < x + w - 4; wx += 6) {
        if (rnd() < 0.42) {
          cityWindows.push({
            x: wx, y: wy,
            phase: rnd() * 6.28,
            speed: 0.3 + rnd() * 1.2,
            steady: rnd() < 0.6,
            warm: rnd() < 0.75,
          });
        }
      }
    }
    if (rnd() < 0.25) {
      c.fillStyle = '#0d0e2c';
      c.fillRect(x + w / 2, top - 7, 1, 7);
      beacons.push({ x: x + w / 2 + 0.5, y: top - 7, phase: rnd() * 3 });
    }
    x += w + 2 + rnd() * 3;
  }
}

function drawBalcony(c, rnd) {
  // боковые стены
  c.fillStyle = '#17142b';
  c.fillRect(0, 84, 12, 90);
  c.fillRect(WORLD.w - 12, 84, 12, 90);

  // пол балкона
  c.fillStyle = '#2b3048';
  c.fillRect(12, 100, WORLD.w - 24, 72);
  for (let y = 100; y < 170; y += 12) {
    c.fillStyle = `rgba(0,0,0,${0.12 + rnd() * 0.08})`;
    c.fillRect(12, y, WORLD.w - 24, 1);
    for (let x = 12 + ((y / 12) % 2) * 40; x < WORLD.w - 12; x += 80) {
      c.fillStyle = 'rgba(0,0,0,0.12)';
      c.fillRect(x, y, 1, 12);
    }
  }

  // перила
  c.fillStyle = '#3c4263';
  c.fillRect(12, 84, WORLD.w - 24, 4);
  c.fillStyle = 'rgba(255,255,255,0.18)';
  c.fillRect(12, 84, WORLD.w - 24, 1);
  c.fillStyle = '#2a2f4b';
  for (let x = 16; x < WORLD.w - 14; x += 9) c.fillRect(x, 88, 2, 12);
  c.fillStyle = '#3c4263';
  c.fillRect(12, 99, WORLD.w - 24, 3);

  // растение
  c.fillStyle = '#7a4a3a';
  c.beginPath(); c.arc(44, 142, 11, 0, 7); c.fill();
  c.fillStyle = '#2a1a14';
  c.beginPath(); c.arc(44, 142, 8, 0, 7); c.fill();
  for (let i = 0; i < 7; i++) {
    const a = (i / 7) * Math.PI * 2;
    c.save();
    c.translate(44, 142);
    c.rotate(a);
    c.fillStyle = i % 2 ? '#2f7a4f' : '#3f9a63';
    c.beginPath(); c.ellipse(9, 0, 9, 3.5, 0, 0, 7); c.fill();
    c.restore();
  }

  // складной стул
  c.fillStyle = '#6a4a38';
  rr(c, 92, 128, 30, 26, 3); c.fill();
  c.fillStyle = 'rgba(0,0,0,0.3)';
  for (let y = 133; y < 154; y += 5) c.fillRect(92, y, 30, 1);

  // табурет и пепельница
  c.fillStyle = '#3a3f5f';
  c.beginPath(); c.arc(300, 138, 14, 0, 7); c.fill();
  c.fillStyle = '#4b5278';
  c.beginPath(); c.arc(300, 138, 12, 0, 7); c.fill();
  c.fillStyle = '#9aa0b8';
  c.beginPath(); c.arc(300, 138, 5, 0, 7); c.fill();
  c.fillStyle = '#555a70';
  c.beginPath(); c.arc(300, 138, 3.4, 0, 7); c.fill();
}

function drawWall(c) {
  const { wallTop, wallBottom, doorX1, doorX2 } = LAYOUT;
  c.fillStyle = '#3b2740';
  c.fillRect(0, wallTop, WORLD.w, wallBottom - wallTop);
  c.fillStyle = 'rgba(255,255,255,0.08)';
  c.fillRect(0, wallTop, WORLD.w, 1);
  c.fillStyle = '#2a1a2e';
  c.fillRect(0, wallBottom - 6, WORLD.w, 6);

  // проём двери
  c.fillStyle = '#4a2f28';
  c.fillRect(doorX1, wallTop - 4, doorX2 - doorX1, wallBottom - wallTop + 6);
  c.fillStyle = '#241624';
  c.fillRect(doorX1 - 4, wallTop - 4, 4, wallBottom - wallTop + 6);
  c.fillRect(doorX2, wallTop - 4, 4, wallBottom - wallTop + 6);
  // тюль
  c.fillStyle = 'rgba(235,210,255,0.35)';
  c.fillRect(doorX1 - 18, wallTop, 14, wallBottom - wallTop - 4);
  c.fillStyle = 'rgba(255,255,255,0.18)';
  for (let x = doorX1 - 16; x < doorX1 - 4; x += 4) c.fillRect(x, wallTop, 1, wallBottom - wallTop - 4);

  // постеры
  const poster = (x, w, c1, c2, sun) => {
    c.fillStyle = '#d8d0c4';
    c.fillRect(x - 1, wallTop + 3, w + 2, 18);
    const g = c.createLinearGradient(x, 0, x + w, 0);
    g.addColorStop(0, c1);
    g.addColorStop(1, c2);
    c.fillStyle = g;
    c.fillRect(x, wallTop + 4, w, 16);
    if (sun) {
      c.fillStyle = 'rgba(255,240,200,0.85)';
      c.beginPath(); c.arc(x + w / 2, wallTop + 14, 4, 0, 7); c.fill();
    } else {
      c.fillStyle = 'rgba(255,255,255,0.25)';
      for (let i = 0; i < 4; i++) c.fillRect(x + 2, wallTop + 6 + i * 3.5, w - 4, 1.5);
    }
  };
  poster(30, 24, '#ff6f9c', '#ffb36b', true);
  poster(72, 22, '#4a7dff', '#7ad7ff', false);
  poster(238, 24, '#8a4bff', '#ff72c8', true);
  poster(282, 20, '#2fb98a', '#ffe08a', false);
}

function drawRoom(c, rnd) {
  const top = LAYOUT.roomTop;
  c.fillStyle = '#3d2520';
  c.fillRect(0, top, WORLD.w, WORLD.h - top);
  let row = 0;
  for (let y = top; y < WORLD.h; y += 16, row++) {
    let x = -((row * 37) % 90);
    while (x < WORLD.w) {
      c.fillStyle = `hsl(${16 + rnd() * 6}, ${32 + rnd() * 8}%, ${20 + rnd() * 8}%)`;
      c.fillRect(x + 1, y + 1, 88, 14);
      c.fillStyle = 'rgba(255,255,255,0.04)';
      c.fillRect(x + 1, y + 1, 88, 1);
      x += 90;
    }
  }
  // стены по бокам
  c.fillStyle = '#241624';
  c.fillRect(0, LAYOUT.wallBottom, 8, WORLD.h);
  c.fillRect(WORLD.w - 8, LAYOUT.wallBottom, 8, WORLD.h);
  c.fillStyle = 'rgba(255,255,255,0.06)';
  c.fillRect(8, LAYOUT.wallBottom, 1, WORLD.h);

  // ковёр
  const cx = 84, cy = 320, cw = 166, ch = 180;
  c.fillStyle = 'rgba(0,0,0,0.3)';
  rr(c, cx + 3, cy + 4, cw, ch, 8); c.fill();
  c.fillStyle = '#6b2d5c';
  rr(c, cx, cy, cw, ch, 8); c.fill();
  c.strokeStyle = '#e0894a';
  c.lineWidth = 3;
  rr(c, cx + 7, cy + 7, cw - 14, ch - 14, 5); c.stroke();
  c.fillStyle = '#2f1a45';
  rr(c, cx + 15, cy + 15, cw - 30, ch - 30, 4); c.fill();
  for (let gy = cy + 28; gy < cy + ch - 20; gy += 26) {
    for (let gx = cx + 28; gx < cx + cw - 20; gx += 26) {
      const alt = ((gx - cx) / 26 + (gy - cy) / 26) % 2 < 1;
      c.fillStyle = alt ? 'rgba(200,88,127,0.8)' : 'rgba(224,137,74,0.75)';
      c.beginPath();
      c.moveTo(gx, gy - 8); c.lineTo(gx + 8, gy); c.lineTo(gx, gy + 8); c.lineTo(gx - 8, gy);
      c.closePath(); c.fill();
    }
  }
  c.fillStyle = '#d9a15e';
  for (let x = cx + 2; x < cx + cw; x += 4) {
    c.fillRect(x, cy - 5, 1, 5);
    c.fillRect(x, cy + ch, 1, 5);
  }

  // диван (спинка внизу)
  const sx = 70, sy = 520, sw = 220;
  c.fillStyle = 'rgba(0,0,0,0.35)';
  rr(c, sx + 2, sy + 4, sw, 66, 10); c.fill();
  c.fillStyle = '#2f3b66';
  rr(c, sx, sy + 30, sw, 40, 10); c.fill();           // спинка
  c.fillStyle = '#41508a';
  rr(c, sx + 18, sy, sw - 36, 40, 8); c.fill();       // сиденье
  c.fillStyle = '#374478';
  rr(c, sx, sy + 4, 22, 62, 8); c.fill();             // подлокотники
  rr(c, sx + sw - 22, sy + 4, 22, 62, 8); c.fill();
  c.fillStyle = 'rgba(255,255,255,0.08)';
  c.fillRect(sx + 18, sy + 20, sw - 36, 1);
  c.fillStyle = '#ff9a4a';
  rr(c, sx + 28, sy + 36, 30, 22, 5); c.fill();      // подушки
  c.fillStyle = '#3fc7b0';
  rr(c, sx + sw - 62, sy + 34, 30, 22, 5); c.fill();

  // столик с напитками
  const t = TABLE;
  c.fillStyle = 'rgba(0,0,0,0.35)';
  rr(c, t.x + 3, t.y + 4, t.w, t.h, 8); c.fill();
  c.fillStyle = '#5b3a2e';
  rr(c, t.x, t.y, t.w, t.h, 8); c.fill();
  c.fillStyle = '#6d4637';
  rr(c, t.x + 3, t.y + 3, t.w - 6, t.h - 6, 6); c.fill();
  const cup = (x, y, col) => {
    c.fillStyle = 'rgba(0,0,0,0.3)';
    c.beginPath(); c.arc(x + 1, y + 1.5, 5.5, 0, 7); c.fill();
    c.fillStyle = col;
    c.beginPath(); c.arc(x, y, 5, 0, 7); c.fill();
    c.fillStyle = 'rgba(0,0,0,0.35)';
    c.beginPath(); c.arc(x, y, 3.2, 0, 7); c.fill();
  };
  cup(t.x + 16, t.y + 18, '#d8332f');
  cup(t.x + 34, t.y + 46, '#d8332f');
  cup(t.x + 56, t.y + 22, '#e8d34a');
  // бутылка
  c.fillStyle = '#1f6b3f';
  c.beginPath(); c.arc(t.x + 52, t.y + 50, 6, 0, 7); c.fill();
  c.fillStyle = '#2f8f58';
  c.beginPath(); c.arc(t.x + 52, t.y + 50, 2.6, 0, 7); c.fill();
  // чипсы
  c.fillStyle = '#e9b84a';
  c.beginPath(); c.arc(t.x + 20, t.y + 52, 7, 0, 7); c.fill();
  c.fillStyle = '#f6d37a';
  c.beginPath(); c.arc(t.x + 19, t.y + 51, 4.5, 0, 7); c.fill();

  // тумбочка под ночник
  c.fillStyle = 'rgba(0,0,0,0.3)';
  rr(c, 301, 226, 40, 40, 5); c.fill();
  c.fillStyle = '#4a2f28';
  rr(c, 298, 222, 40, 40, 5); c.fill();

  // колонка (корпус)
  const s = SPEAKER;
  c.fillStyle = 'rgba(0,0,0,0.35)';
  rr(c, s.x + 3, s.y + 4, s.w, s.h, 5); c.fill();
  c.fillStyle = '#16131c';
  rr(c, s.x, s.y, s.w, s.h, 5); c.fill();
  c.strokeStyle = 'rgba(255,255,255,0.12)';
  c.lineWidth = 1;
  rr(c, s.x + 0.5, s.y + 0.5, s.w - 1, s.h - 1, 5); c.stroke();

  // растение в углу
  c.fillStyle = '#8a5a44';
  c.beginPath(); c.arc(44, 556, 13, 0, 7); c.fill();
  c.fillStyle = '#2a1a14';
  c.beginPath(); c.arc(44, 556, 10, 0, 7); c.fill();
  for (let i = 0; i < 9; i++) {
    c.save();
    c.translate(44, 556);
    c.rotate((i / 9) * Math.PI * 2);
    c.fillStyle = i % 2 ? '#2f7a4f' : '#46a86c';
    c.beginPath(); c.ellipse(12, 0, 12, 4.5, 0, 0, 7); c.fill();
    c.restore();
  }

  // провод гирлянды + лампочки
  c.strokeStyle = '#12261b';
  c.lineWidth = 1.2;
  const swags = [
    [8, 204, 94, 236, 180, 206],
    [180, 206, 266, 236, 352, 204],
  ];
  for (const [x0, y0, cx1, cy1, x1, y1] of swags) {
    c.beginPath();
    c.moveTo(x0, y0);
    c.quadraticCurveTo(cx1, cy1, x1, y1);
    c.stroke();
    for (let i = 1; i < 9; i++) {
      const u = i / 9;
      const px = (1 - u) * (1 - u) * x0 + 2 * (1 - u) * u * cx1 + u * u * x1;
      const py = (1 - u) * (1 - u) * y0 + 2 * (1 - u) * u * cy1 + u * u * y1;
      bulbs.push({ x: px, y: py + 4, phase: rnd() * 6.28, hue: bulbs.length % 4 });
    }
  }
}

export function buildScene() {
  cityWindows.length = 0;
  beacons.length = 0;
  bulbs.length = 0;
  layer = document.createElement('canvas');
  layer.width = WORLD.w * SS;
  layer.height = WORLD.h * SS;
  const c = layer.getContext('2d');
  c.scale(SS, SS);
  const rnd = mulberry32(2019);
  drawSky(c, rnd);
  drawBalcony(c, rnd);
  drawRoom(c, rnd);
  drawWall(c);
}

// ---------- динамика ----------
const BULB_COLORS = [
  [255, 214, 130],
  [255, 120, 190],
  [120, 220, 255],
  [255, 160, 80],
];
const BEAT_HZ = 76 / 60;

export function drawBackground(ctx, t) {
  ctx.drawImage(layer, 0, 0, WORLD.w, WORLD.h);

  // окна города
  for (const w of cityWindows) {
    const a = w.steady ? 0.85 : 0.2 + 0.8 * (0.5 + 0.5 * Math.sin(t * w.speed + w.phase));
    ctx.fillStyle = w.warm ? `rgba(255,217,138,${a})` : `rgba(159,208,255,${a})`;
    ctx.fillRect(w.x, w.y, 3, 4);
  }
  for (const b of beacons) {
    const a = Math.max(0, Math.sin((t + b.phase) * 4.4)) ** 3;
    ctx.fillStyle = `rgba(255,60,60,${a})`;
    ctx.fillRect(b.x - 1, b.y - 1, 2, 2);
  }

  const beat = Math.max(0, Math.cos(t * Math.PI * 2 * BEAT_HZ)) ** 6;

  // колонка: динамики пульсируют в такт
  const s = SPEAKER;
  const cx = s.x + s.w / 2;
  const drawCone = (y, r) => {
    ctx.fillStyle = '#262235';
    ctx.beginPath(); ctx.arc(cx, y, r, 0, 7); ctx.fill();
    ctx.strokeStyle = '#6b6585';
    ctx.lineWidth = 1.2;
    ctx.stroke();
    ctx.fillStyle = '#3a354f';
    ctx.beginPath(); ctx.arc(cx, y, r * 0.4, 0, 7); ctx.fill();
  };
  drawCone(s.y + 16, 5.5 + beat * 0.6);
  drawCone(s.y + 42, 10.5 + beat * 1.4);

  // ночник: колба
  ctx.fillStyle = '#7a4a2c';
  rr(ctx, LAMP.x - 7, LAMP.y + 4, 14, 8, 2); ctx.fill();
  ctx.fillStyle = 'rgba(255,214,150,0.95)';
  ctx.beginPath(); ctx.arc(LAMP.x, LAMP.y, 7, 0, 7); ctx.fill();

  // гирлянда
  ctx.save();
  ctx.globalCompositeOperation = 'lighter';
  for (const b of bulbs) {
    const col = BULB_COLORS[b.hue];
    const tw = 0.55 + 0.45 * Math.sin(t * 2.2 + b.phase);
    glow(ctx, b.x, b.y, 11, col, 0.45 * tw);
  }
  ctx.restore();
  for (const b of bulbs) {
    const col = BULB_COLORS[b.hue];
    const tw = 0.6 + 0.4 * Math.sin(t * 2.2 + b.phase);
    ctx.fillStyle = `rgba(${col[0]},${col[1]},${col[2]},${0.55 + 0.45 * tw})`;
    ctx.beginPath(); ctx.arc(b.x, b.y, 2.3, 0, 7); ctx.fill();
  }
}

export function drawLighting(ctx, t, mood) {
  const { w, h } = WORLD;
  const flicker = 0.92 + 0.08 * Math.sin(t * 3.1) * Math.sin(t * 1.3);
  const beat = Math.max(0, Math.cos(t * Math.PI * 2 * BEAT_HZ)) ** 6;

  // --- комната: тёплый полумрак ---
  ctx.save();
  ctx.beginPath();
  ctx.rect(0, LAYOUT.wallTop, w, h - LAYOUT.wallTop);
  ctx.clip();
  ctx.fillStyle = 'rgba(30,10,36,0.40)';
  ctx.fillRect(0, LAYOUT.wallTop, w, h);
  ctx.globalCompositeOperation = 'screen';
  glow(ctx, LAMP.x, LAMP.y, 230, [255, 170, 90], 0.44 * flicker);
  glow(ctx, 180, 214, 190, [255, 140, 170], 0.16);
  glow(ctx, SPEAKER.x + 16, SPEAKER.y + 30, 100, [160, 120, 255], 0.10 + 0.08 * beat);
  glow(ctx, TABLE.x + 38, TABLE.y + 36, 90, [255, 190, 120], 0.10);
  glow(ctx, 170, 420, 150, [255, 120, 90], 0.06);
  ctx.globalCompositeOperation = 'source-over';
  const v = ctx.createRadialGradient(180, 400, 120, 180, 400, 400);
  v.addColorStop(0, 'rgba(10,4,20,0)');
  v.addColorStop(1, 'rgba(10,4,20,0.55)');
  ctx.fillStyle = v;
  ctx.fillRect(0, LAYOUT.wallTop, w, h);
  // холодный свет из двери
  const cold = ctx.createLinearGradient(0, LAYOUT.wallBottom, 0, LAYOUT.wallBottom + 70);
  cold.addColorStop(0, 'rgba(90,140,255,0.18)');
  cold.addColorStop(1, 'rgba(90,140,255,0)');
  ctx.globalCompositeOperation = 'screen';
  ctx.fillStyle = cold;
  ctx.beginPath();
  ctx.moveTo(LAYOUT.doorX1, LAYOUT.wallBottom);
  ctx.lineTo(LAYOUT.doorX2, LAYOUT.wallBottom);
  ctx.lineTo(LAYOUT.doorX2 + 50, LAYOUT.wallBottom + 70);
  ctx.lineTo(LAYOUT.doorX1 - 50, LAYOUT.wallBottom + 70);
  ctx.closePath();
  ctx.fill();
  ctx.restore();

  // --- балкон: холодная ночь ---
  ctx.save();
  ctx.beginPath();
  ctx.rect(0, 0, w, LAYOUT.wallTop);
  ctx.clip();
  ctx.fillStyle = 'rgba(14,28,90,0.26)';
  ctx.fillRect(0, 0, w, LAYOUT.wallTop);
  ctx.globalCompositeOperation = 'screen';
  glow(ctx, 304, 60, 190, [150, 190, 255], 0.16);
  // тёплый свет из двери на пол балкона
  const warm = ctx.createLinearGradient(0, LAYOUT.wallTop, 0, 108);
  warm.addColorStop(0, 'rgba(255,170,90,0.30)');
  warm.addColorStop(1, 'rgba(255,170,90,0)');
  ctx.fillStyle = warm;
  ctx.beginPath();
  ctx.moveTo(LAYOUT.doorX1, LAYOUT.wallTop);
  ctx.lineTo(LAYOUT.doorX2, LAYOUT.wallTop);
  ctx.lineTo(LAYOUT.doorX2 + 46, 108);
  ctx.lineTo(LAYOUT.doorX1 - 46, 108);
  ctx.closePath();
  ctx.fill();
  ctx.restore();

  // общий оттенок по настроению (плавно меняется при переходе)
  const m = clamp(mood, 0, 1);
  ctx.fillStyle = `rgba(30,60,160,${0.08 * m})`;
  ctx.fillRect(0, 0, w, h);
  ctx.fillStyle = `rgba(255,120,60,${0.035 * (1 - m)})`;
  ctx.fillRect(0, 0, w, h);
}

// Что лежит под точкой касания (для интерактива по тапу)
export function objectAt(x, y) {
  if (x >= TABLE.x - 12 && x <= TABLE.x + TABLE.w + 12 && y >= TABLE.y - 12 && y <= TABLE.y + TABLE.h + 12) {
    return 'drinks';
  }
  if (x >= 262 && x <= 340 && y >= 104 && y <= 160 && Math.hypot(x - 300, y - 138) < 22) return 'smoke';
  return null;
}
