// Простая система частиц: дым, ноты, искры, всплывающий текст.

const list = [];
const MAX = 260;

export function spawn(kind, x, y, o = {}) {
  if (list.length >= MAX) list.shift();
  const p = { kind, x, y, age: 0, ...o };
  switch (kind) {
    case 'smoke':
      p.life = o.life || 2.8 + Math.random() * 1.2;
      p.vx = o.vx ?? (Math.random() - 0.4) * 6;
      p.vy = o.vy ?? -(12 + Math.random() * 10);
      p.r0 = o.r0 || 2;
      p.r1 = o.r1 || 9 + Math.random() * 4;
      p.alpha = o.alpha ?? 0.34;
      p.seed = Math.random() * 6.28;
      break;
    case 'note':
      p.life = 1.7;
      p.vx = (Math.random() - 0.5) * 14;
      p.vy = -(20 + Math.random() * 10);
      p.text = o.text || (Math.random() < 0.5 ? '♪' : '♫');
      p.color = o.color || (Math.random() < 0.5 ? '#ff7ad9' : '#7de8ff');
      p.size = 13;
      p.seed = Math.random() * 6.28;
      break;
    case 'spark':
      p.life = 1.5;
      p.vx = (Math.random() - 0.5) * 18;
      p.vy = -(10 + Math.random() * 14);
      p.text = o.text || '✦';
      p.color = o.color || '#ffe9a8';
      p.size = 12;
      p.seed = Math.random() * 6.28;
      break;
    case 'ember':
      p.life = 0.8 + Math.random() * 0.7;
      p.vx = (Math.random() - 0.5) * 16;
      p.vy = -4 + Math.random() * 14;
      p.seed = Math.random() * 6.28;
      break;
    case 'text':
      p.life = o.life || 1.3;
      p.vx = o.vx ?? (Math.random() - 0.5) * 10;
      p.vy = o.vy ?? -22;
      p.color = o.color || '#fff6c9';
      p.size = o.size || 12;
      p.seed = Math.random() * 6.28;
      break;
    default:
      p.life = 1;
      p.vx = 0;
      p.vy = -10;
  }
  list.push(p);
}

export function update(dt) {
  for (let i = list.length - 1; i >= 0; i--) {
    const p = list[i];
    p.age += dt;
    if (p.age >= p.life) {
      list.splice(i, 1);
      continue;
    }
    p.x += (p.vx + Math.sin(p.age * 2.2 + p.seed) * 5) * dt;
    p.y += p.vy * dt;
    if (p.kind === 'smoke') p.vx += 1.6 * dt; // лёгкий ветерок
  }
}

export function draw(ctx) {
  for (const p of list) {
    const k = p.age / p.life;
    if (p.kind === 'smoke') {
      const r = p.r0 + (p.r1 - p.r0) * k;
      const a = p.alpha * (1 - k) * Math.min(1, k * 6);
      const g = ctx.createRadialGradient(p.x, p.y, 0, p.x, p.y, r);
      g.addColorStop(0, `rgba(205,215,235,${a})`);
      g.addColorStop(1, 'rgba(205,215,235,0)');
      ctx.fillStyle = g;
      ctx.beginPath();
      ctx.arc(p.x, p.y, r, 0, Math.PI * 2);
      ctx.fill();
    } else if (p.kind === 'ember') {
      ctx.save();
      ctx.globalCompositeOperation = 'lighter';
      ctx.globalAlpha = 1 - k;
      ctx.fillStyle = '#ff9a3c';
      ctx.beginPath();
      ctx.arc(p.x, p.y, 1.1, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    } else {
      ctx.save();
      ctx.globalAlpha = Math.max(0, 1 - k * k);
      ctx.fillStyle = p.color;
      ctx.font = `bold ${p.size}px system-ui, sans-serif`;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.shadowColor = 'rgba(0,0,0,0.6)';
      ctx.shadowBlur = 3;
      ctx.fillText(p.text, p.x, p.y);
      ctx.restore();
    }
  }
}

export function clear() {
  list.length = 0;
}
