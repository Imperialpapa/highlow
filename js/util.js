/* 작은 도구 모음: 수학, 난수, 시간 흐름에 맞춘 기다림과 움직임 */

export const clamp = (v, a = 0, b = 1) => Math.min(b, Math.max(a, v));
export const lerp = (a, b, t) => a + (b - a) * t;
export const damp = (a, b, lambda, dt) => a + (b - a) * (1 - Math.exp(-lambda * dt));
export const smooth = t => t * t * (3 - 2 * t);
export const rand = (a = 1, b) => (b === undefined ? Math.random() * a : a + Math.random() * (b - a));
export const randInt = (a, b) => Math.floor(rand(a, b + 1));
export const pick = arr => arr[Math.floor(Math.random() * arr.length)];
export const chance = p => Math.random() < p;
export const TAU = Math.PI * 2;

export function shuffle(arr, rng = Math.random) {
  for (let i = arr.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    [arr[i], arr[j]] = [arr[j], arr[i]];
  }
  return arr;
}

/* 씨앗을 주면 늘 같은 순서로 나오는 난수 (시험용) */
export function seeded(seed) {
  let s = seed >>> 0 || 1;
  return () => {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = s;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export const ease = {
  lin: t => t,
  in: t => t * t,
  out: t => 1 - (1 - t) * (1 - t),
  inOut: t => (t < 0.5 ? 2 * t * t : 1 - Math.pow(-2 * t + 2, 2) / 2),
  outCubic: t => 1 - Math.pow(1 - t, 3),
  inCubic: t => t * t * t,
  inOutCubic: t => (t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2),
  outBack: t => 1 + 2.70158 * Math.pow(t - 1, 3) + 1.70158 * Math.pow(t - 1, 2),
  outElastic: t => (t === 0 || t === 1 ? t : Math.pow(2, -10 * t) * Math.sin((t * 10 - 0.75) * (TAU / 3)) + 1),
  outBounce: t => {
    const n = 7.5625, d = 2.75;
    if (t < 1 / d) return n * t * t;
    if (t < 2 / d) return n * (t -= 1.5 / d) * t + 0.75;
    if (t < 2.5 / d) return n * (t -= 2.25 / d) * t + 0.9375;
    return n * (t -= 2.625 / d) * t + 0.984375;
  },
};

/* 게임 시계. scale을 올리면 기다림과 움직임이 함께 빨라진다(빨리 감기). */
export const clock = { t: 0, real: 0, scale: 1, waits: [], tweens: [] };

export function tickClock(dtReal) {
  clock.real += dtReal;
  const dt = dtReal * clock.scale;
  clock.t += dt;
  for (let i = clock.waits.length - 1; i >= 0; i--) {
    const w = clock.waits[i];
    w.t -= dt;
    if (w.t <= 0) { clock.waits.splice(i, 1); w.res(); }
  }
  for (let i = clock.tweens.length - 1; i >= 0; i--) {
    const tw = clock.tweens[i];
    tw.t += dt;
    const k = tw.dur <= 0 ? 1 : clamp(tw.t / tw.dur);
    try { tw.fn(tw.ease(k), k); } catch (e) { console.error(e); }
    if (k >= 1) { clock.tweens.splice(i, 1); tw.res(); }
  }
  return dt;
}

export const wait = sec => new Promise(res => clock.waits.push({ t: sec, res }));
export const tween = (dur, fn, easeFn = ease.inOut) => new Promise(res => clock.tweens.push({ t: 0, dur, fn, ease: easeFn, res }));

/* 숫자를 1,234처럼 */
export const fmt = n => Math.round(n).toLocaleString('ko-KR');
/* 큰 칩 수를 짧게: 12,500 → 1.25만 */
export function fmtShort(n) {
  n = Math.round(n);
  if (n >= 100000000) return (n / 100000000).toFixed(n % 100000000 ? 1 : 0).replace(/\.0$/, '') + '억';
  if (n >= 10000) return (n / 10000).toFixed(n % 10000 ? (n < 1000000 ? 2 : 1) : 0).replace(/\.?0+$/, '') + '만';
  return n.toLocaleString('ko-KR');
}

/* 도화지 만들기 */
export function makeCanvas(w, h) {
  const c = document.createElement('canvas');
  c.width = w; c.height = h;
  return [c, c.getContext('2d')];
}
