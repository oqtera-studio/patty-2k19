// Patty 2K19 — общие константы и геометрия мира.
// Мир логический: 360 x 600. Канвас масштабируется под экран в main.js.

export const WORLD = { w: 360, h: 600 };
export const MAX_PLAYERS = 7;
export const WALK_SPEED = 95; // логических пикселей в секунду

// Вертикальная раскладка (сверху вниз):
//   0..84     ночной город за перилами
//   84..170   балкон
//   170..196  стена с дверью
//   196..600  комната
export const LAYOUT = {
  railingY: 88,
  balconyTop: 96,
  balconyBottom: 166,
  wallTop: 170,
  wallBottom: 196,
  roomTop: 196,
  doorX1: 148,
  doorX2: 212,
};

export const ZONES = {
  balcony: { x1: 26, x2: 334, y1: 104, y2: 160 },
  room: { x1: 26, x2: 334, y1: 214, y2: 584 },
  door: { x1: 164, x2: 196, y1: 160, y2: 214 },
};

// Точки интереса
export const SPOTS = {
  drinks: { x: 236, y: 398, label: 'столик' },       // где стоит игрок у стола
  smoke: { x: 276, y: 118, label: 'балкон' },        // у перил, справа
  doorRoom: { x: 180, y: 220 },
  doorBalcony: { x: 180, y: 152 },
  guitar: { x: 292, y: 498 },                        // где стоит игрок у гитары
};

export const TABLE = { x: 262, y: 360, w: 76, h: 72 };
export const LAMP = { x: 318, y: 236 };
export const SPEAKER = { x: 22, y: 236, w: 32, h: 62 };
// Гитара стоит в правом нижнем углу комнаты (гриф вверх, корпус внизу)
export const GUITAR = { x: 322, top: 452, bottom: 580 };

// Реплики-подсказки в чате
export const QUICK_PHRASES = [
  'Это мой трек! 🔥',
  'Кто за добавкой?',
  'Пойдём на балкон?',
];

// Длительности (мс)
export const DUR = {
  dance: 6000,
  laugh: 3200,
  vibe: 9000,
  drinkHold: 9000,
  smokeHold: 11000,
  bubble: 5200,
  strum: 700,
};

// Опьянение: шкала 0..100. Каждый глоток добавляет sip, со временем шкала падает.
//   wobbleAt — «лёгкое расплывание» на несколько секунд после глотка
//   soapAt   — «мыльница»: сильное размытие, проходит через soapMs после последнего глотка
export const ALC = {
  sip: 10,
  decay: 1.0,        // единиц в секунду
  wobbleAt: 30,
  soapAt: 70,
  wobbleMs: 4500,
  soapMs: 60000,
  max: 100,
};

export function zoneOf(y) {
  return y < (LAYOUT.wallTop + LAYOUT.wallBottom) / 2 ? 'balcony' : 'room';
}

export const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
export const lerp = (a, b, t) => a + (b - a) * t;
export const smooth = (t) => t * t * (3 - 2 * t);

// Детерминированный генератор по строке (для внешности по нику)
export function hashStr(s) {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

export function mulberry32(seed) {
  let a = seed >>> 0;
  return function () {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
