/* 상대의 머리: 안 보이는 카드를 여러 번 채워 보고 승률을 어림한 뒤, 성격에 따라 베팅을 고른다 */
import { rankOf, suitOf } from './rules.js';
import { clamp } from './util.js';

/* 일곱 장 이하의 높은 패를 빠르게 어림 (무늬 다툼은 뺀다) */
const rc = new Int8Array(16), sc = new Int8Array(4), sm = new Int32Array(4);
export function fastHigh(cards) {
  rc.fill(0); sc.fill(0); sm.fill(0);
  let mask = 0;
  for (const c of cards) { const r = rankOf(c), s = suitOf(c); rc[r]++; sc[s]++; sm[s] |= 1 << r; mask |= 1 << r; }
  const straightTop = m => { if (m & (1 << 14)) m |= 2; for (let t = 14; t >= 5; t--) if (((m >> (t - 4)) & 31) === 31) return t; return 0; };
  for (let s = 0; s < 4; s++) if (sc[s] >= 5) {
    const st = straightTop(sm[s]);
    if (st) return (st === 14 ? 12 : st === 5 ? 11 : 10) * 1048576 + st * 65536;
    let v = 7 * 1048576, n = 0, sh = 65536;
    for (let r = 14; r >= 2 && n < 5; r--) if (sm[s] & (1 << r)) { v += r * sh; sh /= 16; n++; }
    // 포카드나 풀하우스가 더 높지만 플러시와 함께 나오는 일은 드물어 아래에서 다시 본다
    var flushV = v; break;
  }
  let four = 0, t1 = 0, t2 = 0, p1 = 0, p2 = 0;
  const kick = [];
  for (let r = 14; r >= 2; r--) {
    const n = rc[r];
    if (n === 4) four = r; else if (n === 3) { if (!t1) t1 = r; else if (!t2) t2 = r; } else if (n === 2) { if (!p1) p1 = r; else if (!p2) p2 = r; }
    if (n === 1) kick.push(r);
  }
  if (four) return 9 * 1048576 + four * 65536;
  if (t1 && (t2 || p1)) return 8 * 1048576 + t1 * 65536 + Math.max(t2, p1) * 4096;
  if (typeof flushV === 'number') return flushV;
  const st = straightTop(mask);
  if (st) return (st === 14 ? 6 : st === 5 ? 5 : 4) * 1048576 + st * 65536;
  if (t1) return 3 * 1048576 + t1 * 65536 + (kick[0] || 0) * 4096 + (kick[1] || 0) * 256;
  if (p1 && p2) return 2 * 1048576 + p1 * 65536 + p2 * 4096 + (kick[0] || 0) * 256;
  if (p1) return 1048576 + p1 * 65536 + (kick[0] || 0) * 4096 + (kick[1] || 0) * 256 + (kick[2] || 0) * 16;
  return (kick[0] || 0) * 65536 + (kick[1] || 0) * 4096 + (kick[2] || 0) * 256 + (kick[3] || 0) * 16 + (kick[4] || 0);
}

/* 로우를 빠르게 어림: 서로 다른 낮은 숫자 다섯 장 (작을수록 좋다). 다섯 장이 안 되면 큰 벌점 */
export function fastLow(cards) {
  let mask = 0;
  for (const c of cards) { const r = rankOf(c); mask |= 1 << (r === 14 ? 1 : r); }
  const pick = [];
  for (let r = 1; r <= 13 && pick.length < 6; r++) if (mask & (1 << r)) pick.push(r);
  if (pick.length < 5) return 9e6 + (5 - pick.length) * 1e5;
  let five = pick.slice(0, 5);
  if (five[4] - five[0] === 4) { if (pick.length < 6) return 4 * 1048576 + five[4] * 65536; five = [five[0], five[1], five[2], five[3], pick[5]]; } // 스트레이트는 피한다
  return five[4] * 65536 + five[3] * 4096 + five[2] * 256 + five[1] * 16 + five[0];
}
const lowTop = v => (v >= 4 * 1048576 ? 99 : Math.floor(v / 65536));

/* 처음 받은 카드에서 버릴 카드와 펼칠 카드를 고른다. 석 장이면 버리지 않는다(discard는 null) */
export function chooseStart(cards, mode, brain, rng = Math.random) {
  const val3 = three => {
    const rs = three.map(rankOf).sort((a, b) => b - a), ss = three.map(suitOf);
    let hi;
    if (rs[0] === rs[2]) hi = 100 + rs[0];
    else if (rs[0] === rs[1] || rs[1] === rs[2]) hi = 40 + rs[1] * 1.6 + (rs[0] === rs[1] ? rs[2] : rs[0]) / 10;
    else {
      const suited = ss[0] === ss[1] && ss[1] === ss[2], two = ss[0] === ss[1] || ss[1] === ss[2] || ss[0] === ss[2];
      const span = rs[0] - rs[2];
      hi = (suited ? 22 : two ? 4 : 0) + (span <= 2 ? 14 : span <= 4 ? 8 : 0) + (rs[0] + rs[1] + rs[2]) / 5;
    }
    if (mode !== 'hilo') return hi;
    const lows = [...new Set(three.map(c => (rankOf(c) === 14 ? 1 : rankOf(c))))].filter(r => r <= 8).sort((a, b) => a - b);
    const lo = lows.length === 3 ? 34 + (8 - lows[2]) * 3 : lows.length === 2 ? 10 : 0;
    return Math.max(hi, lo) + 0.3 * Math.min(hi, lo);
  };
  let best = cards.length > 3 ? null : { discard: null, keep: cards };
  if (!best) for (const d of cards) {
    const keep = cards.filter(c => c !== d), v = val3(keep) + rng() * 2 * (1 - (brain?.skill ?? 0.5));
    if (!best || v > best.v) best = { v, discard: d, keep };
  }
  const keep = best.keep, cnt = new Map();
  for (const c of keep) cnt.set(rankOf(c), (cnt.get(rankOf(c)) || 0) + 1);
  const single = keep.filter(c => cnt.get(rankOf(c)) === 1);
  let open;
  if (single.length === 1) open = single[0];                      // 페어는 숨기고 남는 한 장을 편다
  else if (single.length === 0) open = keep[Math.floor(rng() * 3)];
  else {
    const sorted = keep.slice().sort((a, b) => rankOf(a) - rankOf(b));
    open = (brain?.aggr ?? 0.5) > 0.6 ? sorted[2] : mode === 'hilo' ? sorted[1] : sorted[0]; // 센 척하려면 높은 카드를 편다
  }
  return { discard: best.discard, open };
}

/* 승률 어림.
   ctx: { mode, mine: [내 카드 전부], dead: [내가 버린 카드], opps: [{ open: [펼친 카드] }] (접지 않은 상대만) } */
export function estimate(ctx, samples = 220, rng = Math.random) {
  const used = new Uint8Array(52);
  for (const c of ctx.mine) used[c] = 1;
  for (const c of ctx.dead || []) used[c] = 1;
  for (const o of ctx.opps) for (const c of o.open) used[c] = 1;
  const pool = [];
  for (let i = 0; i < 52; i++) if (!used[i]) pool.push(i);
  const needMe = 7 - ctx.mine.length, hilo = ctx.mode === 'hilo';
  let wH = 0, wL = 0, wS = 0, win = 0;
  const my = ctx.mine.slice(), oc = ctx.opps.map(o => o.open.slice());
  for (let s = 0; s < samples; s++) {
    let n = pool.length;
    const draw = () => { const j = Math.floor(rng() * n); const v = pool[j]; pool[j] = pool[--n]; pool[n] = v; return v; };
    my.length = ctx.mine.length;
    for (let i = 0; i < needMe; i++) my.push(draw());
    const mh = fastHigh(my);
    if (!hilo) {
      let ok = 1;
      for (let o = 0; o < oc.length && ok; o++) {
        const h = oc[o]; h.length = ctx.opps[o].open.length;
        while (h.length < 7) h.push(draw());
        const v = fastHigh(h);
        if (v > mh) ok = 0; else if (v === mh) ok = Math.min(ok, 0.5);
      }
      win += ok;
    } else {
      const ml = fastLow(my);
      let beatH = 1, beatL = 1, anyH = false, anyL = false;
      for (let o = 0; o < oc.length; o++) {
        const h = oc[o]; h.length = ctx.opps[o].open.length;
        while (h.length < 7) h.push(draw());
        const vh = fastHigh(h), vl = fastLow(h);
        const goLow = lowTop(vl) <= 8 && vh < 3 * 1048576; // 8탑 이하이고 높은 패가 약하면 로우로 간다고 본다
        if (goLow) { anyL = true; if (vl < ml) beatL = 0; else if (vl === ml) beatL = Math.min(beatL, 0.5); }
        else { anyH = true; if (vh > mh) beatH = 0; else if (vh === mh) beatH = Math.min(beatH, 0.5); }
      }
      wH += beatH * (anyL ? 0.5 : 1); wL += beatL * (anyH ? 0.5 : 1); wS += beatH === 1 && beatL === 1 && lowTop(ml) < 99 ? 1 : 0;
    }
  }
  if (!hilo) return { win: win / samples };
  const H = wH / samples, L = wL / samples, S = wS / samples;
  return { win: Math.max(H, L, S * 0.95), H, L, S };
}

const gauss = rng => (rng() + rng() + rng() + rng() - 2) / 2;

/* 베팅 고르기.
   ctx: { mode, street, mine, dead, opps, pot, toCall, chips, legal: [{ kind, cost }], nActive, ante }
   돌려주는 값: { kind, mind: { eq, ratio, strength, bluff } } */
export function decide(ctx, brain, rng = Math.random) {
  const est = estimate(ctx, 200, rng);
  const n = ctx.opps.length + 1, tilt = brain.tilt || 0;
  const eq = clamp(est.win + gauss(rng) * (1 - brain.skill) * 0.13, 0, 1);
  const ratio = eq * n;
  const aggr = clamp(brain.aggr + tilt * 0.25, 0, 1), tight = clamp(brain.tight - tilt * 0.3, 0, 1), bluffy = brain.bluff + tilt * 0.12;
  const has = k => ctx.legal.find(a => a.kind === k);
  const strength = ratio > 1.75 ? 'strong' : ratio > 0.95 ? 'medium' : 'weak';
  const out = (kind, bluff = false) => ({ kind: has(kind) ? kind : has('call') ? 'call' : has('check') ? 'check' : 'die', mind: { eq: est.win, ratio, strength, bluff, est } });
  const raiseKind = big => {
    const order = big ? ['full', 'half', 'quarter', 'ddadang', 'bbing'] : ['quarter', 'ddadang', 'half', 'bbing'];
    if (big && !(aggr > 0.8 && rng() < 0.3)) order.shift(); // 풀 베팅은 겁 없는 성격만 가끔
    return order.find(has);
  };
  const late = ctx.street >= 6;
  if (ctx.toCall > 0) {
    const odds = ctx.toCall / (ctx.pot + ctx.toCall);
    const need = odds * (0.9 + tight * 0.7) * (ctx.mode === 'hilo' ? 1.12 : 1) - (7 - ctx.street) * 0.02; // 앞 단계에서는 뒤에 붙을 카드를 기대한다
    const stackRisk = ctx.toCall / Math.max(1, ctx.chips);                 // 가진 돈의 얼마를 걸어야 하나
    if (eq < need + (stackRisk > 0.5 ? 0.08 * tight : 0)) {
      const rk = raiseKind(true);
      if (rk && rng() < bluffy * 0.16 && stackRisk < 0.4) return out(rk, true);                // 허풍 레이즈
      if (rng() < brain.curious * 0.2 && odds < 0.22) return out('call');                       // 궁금해서 따라가 본다
      return out('die');
    }
    const rk = raiseKind(ratio > 2.6);
    if (rk && ratio > 1.7 + (1 - aggr) * 0.9 && rng() < 0.35 + aggr * 0.45) return out(rk);
    return out('call');
  }
  if (ratio > 1.3 + (1 - aggr) * 0.55) {
    if (!late && rng() < 0.2 * (1 - aggr)) return out('check');                                 // 숨기고 기다린다
    const rk = raiseKind(ratio > 2.2 || rng() < aggr * 0.3);
    return rk ? out(rk) : out('check');
  }
  if (ratio > 0.9) return rng() < aggr * 0.55 && has('bbing') ? out('bbing') : out('check');
  const rk = raiseKind(rng() < 0.6);
  if (rk && rng() < bluffy * (late ? 1.25 : 0.75) * (n <= 2 ? 1.5 : 1)) return out(rk, true);   // 허풍 베팅
  return out('check');
}

/* 하이로우의 마지막 선언 */
export function decideDeclare(ctx, brain, rng = Math.random) {
  const est = estimate({ ...ctx, mode: 'hilo' }, 400, rng);
  const noise = () => gauss(rng) * (1 - brain.skill) * 0.08;
  const H = est.H + noise(), L = est.L + noise(), S = est.S;
  let pick = H >= L ? 'high' : 'low';
  if (S > 0.6 && S * 0.95 > Math.max(H, L)) pick = 'swing';
  return { pick, mind: { eq: est.win, est } };
}
