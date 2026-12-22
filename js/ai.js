/* 상대의 머리: 안 보이는 카드를 여러 번 채워 보고, 남이 건 돈을 보고 그 패를 짐작해, 행동마다 얼마를 벌지 어림한 뒤 성격대로 고른다.
   남의 덮은 카드는 들여다보지 않는다. 쓰는 것은 내 카드와 펼친 카드, 그리고 이번 판에 오간 베팅뿐이다 */
import { rankOf, suitOf } from './rules.js';
import { clamp } from './util.js';

/* ---------- 빠른 패 어림 ----------
   카드를 무늬별 열세 비트(2가 첫 자리, A가 끝자리)로 놓고 표를 찾는다. 무늬 다툼은 뺀다 */
const M = 1048576, BIT = new Int32Array(52), SUIT = new Int32Array(52);
const COUNT = new Uint8Array(8192), RUN = new Uint8Array(8192), TOP = new Int32Array(8192), LOW = new Int32Array(8192);
for (let c = 0; c < 52; c++) { BIT[c] = 1 << (rankOf(c) - 2); SUIT[c] = suitOf(c); }
for (let m = 0; m < 8192; m++) {
  const down = []; for (let r = 14; r >= 2; r--) if (m & (1 << (r - 2))) down.push(r);
  COUNT[m] = down.length;                                                           // 장수
  TOP[m] = down.slice(0, 5).reduce((v, r, i) => v + r * 16 ** (4 - i), 0);          // 높은 쪽 다섯 장
  const run = (m << 2) | (m & 4096 ? 2 : 0);                                        // A는 1로도 쓴다
  for (let t = 14; t >= 5 && !RUN[m]; t--) if (((run >> (t - 4)) & 31) === 31) RUN[m] = t; // 스트레이트의 꼭대기
  let up = down.map(r => (r === 14 ? 1 : r)).sort((x, y) => x - y).slice(0, 6);     // 낮은 쪽부터
  if (up.length < 5) { LOW[m] = 9e6 + (5 - up.length) * 1e5; continue; }            // 다섯 장이 안 되면 큰 벌점
  if (up[4] - up[0] === 4) { if (up.length < 6) { LOW[m] = 4 * M + up[4] * 65536; continue; } up = [...up.slice(0, 4), up[5]]; } // 스트레이트는 피한다
  LOW[m] = up[4] * 65536 + up[3] * 4096 + up[2] * 256 + up[1] * 16 + up[0];         // 작을수록 좋다
}
const top = m => (m ? 33 - Math.clz32(m) : 0); // 가장 높은 숫자 (2~14)
const lowTop = v => (v >= 4 * M ? 99 : Math.floor(v / 65536));
/* 네 무늬의 비트로 높은 패의 세기를 낸다 */
function high4(a, b, c, d) {
  const f = COUNT[a] > 4 ? a : COUNT[b] > 4 ? b : COUNT[c] > 4 ? c : COUNT[d] > 4 ? d : 0;
  if (f && RUN[f]) return (RUN[f] === 14 ? 12 : RUN[f] === 5 ? 11 : 10) * M + RUN[f] * 65536;
  const ab = a & b, cd = c & d, all = a | b | c | d, two = ab | cd | ((a | b) & (c | d)), three = (ab & (c | d)) | (cd & (a | b)), four = ab & cd;
  if (four) return 9 * M + top(four) * 65536;
  if (three) { const t = top(three), pair = two & ~(1 << (t - 2)); if (pair) return 8 * M + t * 65536 + top(pair) * 4096; }
  if (f) return 7 * M + TOP[f];
  const run = RUN[all], one = all & ~two;
  if (run) return (run === 14 ? 6 : run === 5 ? 5 : 4) * M + run * 65536;
  if (three) return 3 * M + top(three) * 65536 + ((TOP[one] >> 12) << 8);
  if (!two) return TOP[one];
  const p = top(two), rest = two & ~(1 << (p - 2));
  return rest ? 2 * M + p * 65536 + top(rest) * 4096 + top(one) * 256 : M + p * 65536 + ((TOP[one] >> 8) << 4);
}
const hand = [0, 0, 0, 0]; // 지금 세고 있는 한 사람의 카드
const masks = cards => { const m = [0, 0, 0, 0]; for (const c of cards) m[SUIT[c]] |= BIT[c]; return m; };
const load = m => { hand[0] = m[0]; hand[1] = m[1]; hand[2] = m[2]; hand[3] = m[3]; }, put = c => { hand[SUIT[c]] |= BIT[c]; };
const high = () => high4(hand[0], hand[1], hand[2], hand[3]), low = () => LOW[hand[0] | hand[1] | hand[2] | hand[3]];
export const fastHigh = cards => { load(masks(cards)); return high(); };
export const fastLow = cards => { load(masks(cards)); return low(); };

/* 안 보이는 카드 */
function unseen(ctx) {
  const used = new Uint8Array(52), pool = [];
  for (const cs of [ctx.mine, ctx.dead || [], ...ctx.opps.map(o => o.open)]) for (const c of cs) used[c] = 1;
  for (let i = 0; i < 52; i++) if (!used[i]) pool.push(i);
  return pool;
}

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

/* 승률 어림: 남의 숨은 카드를 고르게 채워 본다 (베팅은 보지 않는다).
   ctx: { mode, mine: [내 카드 전부], dead: [내가 버린 카드], opps: [{ open: [펼친 카드] }] (접지 않은 상대만) } */
export function estimate(ctx, samples = 220, rng = Math.random) {
  const pool = unseen(ctx), hilo = ctx.mode === 'hilo', me = masks(ctx.mine), open = ctx.opps.map(o => masks(o.open));
  let wH = 0, wL = 0, wS = 0, win = 0;
  for (let s = 0; s < samples; s++) {
    let n = pool.length;
    const fill = k => { for (; k < 7; k++) { const j = Math.floor(rng() * n), v = pool[j]; pool[j] = pool[--n]; pool[n] = v; put(v); } };
    load(me); fill(ctx.mine.length);
    const mh = high(), ml = low();
    let ok = 1, beatL = 1, anyH = false, anyL = false; // ok: 높은 쪽을 이기는 몫
    for (let o = 0; o < open.length && (hilo || ok); o++) {
      load(open[o]); fill(ctx.opps[o].open.length);
      const vh = high(), vl = hilo ? low() : 0;
      if (hilo && lowTop(vl) <= 8 && vh < 3 * M) { anyL = true; if (vl < ml) beatL = 0; else if (vl === ml) beatL = Math.min(beatL, 0.5); } // 8탑 이하이고 높은 패가 약하면 로우로 간다고 본다
      else { anyH = true; if (vh > mh) ok = 0; else if (vh === mh) ok = Math.min(ok, 0.5); }
    }
    if (!hilo) { win += ok; continue; }
    wH += ok * (anyL ? 0.5 : 1); wL += beatL * (anyH ? 0.5 : 1); wS += ok === 1 && beatL === 1 && lowTop(ml) < 99 ? 1 : 0;
  }
  if (!hilo) return { win: win / samples };
  const H = wH / samples, L = wL / samples, S = wS / samples;
  return { win: Math.max(H, L, S * 0.95), H, L, S };
}

/* ---------- 남의 베팅 읽기 ----------
   패의 세기 q는 그 사람이 가질 수 있는 패들 가운데 몇째인지(0 가장 약함, 1 가장 셈). 하이로우는 높은 쪽과 낮은 쪽 가운데 나은 쪽.
   eps 아무 패로나 올리는 정도 · callF, callW 따라오는 문턱과 그 흐릿함 · rp, rb, rm 올린 사람이 얼마나 센지(기본, 건 크기, 남은 사람) · ck 체크가 약하다는 뜻인 정도
   foldF 내가 올리면 접는 문턱 · mul 여럿이 남았을 때 높아지는 문턱 · grow 뒤에 더 걸릴 돈의 정도.
   예전 AI와 겨루게 해서 찾은 값이고, eps만은 허풍을 자주 치는 사람에게 덜 속도록 조금 올렸다 */
export const READ = {
  seven: { eps: 0.2, wild: 4, callF: 1.055, callW: 0.142, rp: 1.287, rb: 1.843, rm: 0.383, ck: 0.459, foldF: 0.703, mul: 0.364, grow: 0.293 },
  hilo: { eps: 0.2, wild: 4, callF: 1.054, callW: 0.143, rp: 1.35, rb: 1.953, rm: 0.091, ck: 0.516, foldF: 0.791, mul: 0.371, grow: 0.257 },
};
const LATER = [0, 0, 0, 0, 0.8, 0.55, 0.3, 0]; // 거리마다 앞으로 더 걸릴 돈의 비율
const HANDS = 70, WORLDS = 240, SEATS = 5;     // 상대마다 떠올리는 숨은 패, 그려 보는 판의 수, 상대의 수
/* 낼 돈이 x만큼 부담될 때(판돈과 견준 몫) 이만큼은 세야 따라온다. 여럿이 남았을수록 높다 */
const bar = (x, live, R) => Math.pow(Math.min(0.95, x), 1 / (1 + R.mul * Math.max(0, live - 2)));
/* 세기가 q인 사람이 그렇게 했을 법한 정도. e: { kind: check | call | raise, cost, pot: 걸기 전 판돈, live: 그때 남은 사람 } */
function likely(e, q, R, eps) {
  if (e.kind === 'check') return 1 - R.ck * q * q;
  if (e.kind === 'call') return 0.05 + 1 / (1 + Math.exp((bar(R.callF * e.cost / (e.pot + e.cost), e.live, R) - q) / R.callW));
  return eps + Math.pow(q, R.rp + R.rb * Math.min(1, e.cost / Math.max(1, e.pot)) + R.rm * (e.live - 2));
}

/* 셈에 쓰는 자리. 부를 때마다 새로 만들지 않는다 */
const guess = Array.from({ length: SEATS }, () => ({ hid: new Int32Array(HANDS * 3), q: new Float64Array(HANDS), sum: new Float64Array(HANDS), v: new Float64Array(HANDS) }));
const myHigh = new Int32Array(WORLDS), myLow = new Int32Array(WORLDS), goLow = new Uint8Array(WORLDS); // goLow: 내가 로우로 갈 판
const his = { q: new Float64Array(WORLDS * SEATS), high: new Int32Array(WORLDS * SEATS), low: new Int32Array(WORLDS * SEATS), goLow: new Uint8Array(WORLDS * SEATS) };
const sorted = new Float64Array(HANDS), allHigh = new Int32Array(WORLDS * (SEATS + 1)), allLow = new Int32Array(WORLDS * (SEATS + 1)), at = new Int32Array(SEATS);
const stamp = new Float64Array(52); let mark = 0, X = 1; // stamp: 이번에 쓴 카드의 표시
const roll = () => { X ^= X << 13; X ^= X >>> 17; X ^= X << 5; return X >>> 0; }, frac = () => roll() / 4294967296; // 값싼 난수
const gauss = rng => (rng() + rng() + rng() + rng() - 2) / 2;

/* 센 순서를 0~1로 매긴다. best면 이미 있는 값과 견주어 나은 쪽 */
function place(g, best) {
  for (let k = 0; k < HANDS; k++) sorted[k] = g.v[k] * 256 + k;
  sorted.sort();
  for (let i = 0; i < HANDS; i++) { const k = sorted[i] % 256, q = (i + 0.5) / HANDS; g.q[k] = best ? Math.max(g.q[k], q) : q; }
}

/* 그럴듯한 판을 여럿 그린다: 상대마다 숨은 패를 떠올려 베팅과 맞는 만큼 무게를 주고, 무게대로 뽑아 남은 카드까지 채운다. 그린 판의 수를 돌려준다 */
function imagine(ctx, R, read) {
  const hilo = ctx.mode === 'hilo', n = ctx.opps.length, hid = ctx.street >= 7 ? 3 : 2, pool = unseen(ctx), size = pool.length, me = masks(ctx.mine), open = ctx.opps.map(o => masks(o.open));
  const draw = () => { let c; do c = pool[roll() % size]; while (stamp[c] === mark); stamp[c] = mark; put(c); return c; };
  for (let i = 0; i < n; i++) {
    const g = guess[i], did = (ctx.hist || []).filter(e => e.seat === ctx.opps[i].seat), lows = new Float64Array(HANDS), eps = R.eps * Math.exp(R.wild * ((ctx.opps[i].wild ?? 0.33) - 0.33)); // 자주 올리는 사람의 올림은 덜 믿는다
    for (let k = 0; k < HANDS; k++) { mark++; load(open[i]); for (let j = 0; j < hid; j++) g.hid[k * 3 + j] = draw(); g.v[k] = high(); if (hilo) lows[k] = 1e7 - low(); }
    place(g, false); if (hilo) { g.v.set(lows); place(g, true); for (let k = 0; k < HANDS; k++) g.q[k] **= 1.6; }
    let sum = 0; for (let k = 0; k < HANDS; k++) { let w = 1; for (const e of did) w *= likely(e, g.q[k], R, eps); g.sum[k] = sum += read === 1 ? w : w ** read; }
  }
  let N = 0;
  for (let s = 0; s < WORLDS; s++) {
    mark++; let clash = false;
    for (let i = 0; i < n && !clash; i++) {
      const g = guess[i]; let k, tries = 0;
      do {
        const r = frac() * g.sum[HANDS - 1]; let a = 0, b = HANDS - 1; while (a < b) { const c = (a + b) >> 1; if (g.sum[c] < r) a = c + 1; else b = c; }
        k = a; clash = false; for (let j = 0; j < hid; j++) if (stamp[g.hid[k * 3 + j]] === mark) clash = true;
      } while (clash && ++tries < 6);
      if (!clash) { at[i] = k; for (let j = 0; j < hid; j++) stamp[g.hid[k * 3 + j]] = mark; }
    }
    if (clash) continue; // 카드가 겹치는 짝뿐이면 그 판은 버린다
    load(me); for (let j = ctx.mine.length; j < 7; j++) draw(); myHigh[N] = high(); myLow[N] = low();
    for (let i = 0; i < n; i++) {
      const g = guess[i], k = at[i], x = N * SEATS + i;
      load(open[i]); for (let j = 0; j < hid; j++) put(g.hid[k * 3 + j]); for (let j = ctx.opps[i].open.length + hid; j < 7; j++) draw();
      his.q[x] = g.q[k]; his.high[x] = high(); his.low[x] = low(); his.goLow[x] = 0;
    }
    goLow[N++] = 0;
  }
  if (!hilo) return N;
  // 하이로우: 저마다 마지막 패가 더 앞선 쪽으로 간다고 본다
  let t = 0; for (let w = 0; w < N; w++) { allHigh[t] = myHigh[w]; allLow[t++] = myLow[w]; for (let i = 0; i < n; i++) { allHigh[t] = his.high[w * SEATS + i]; allLow[t++] = his.low[w * SEATS + i]; } }
  const hs = allHigh.subarray(0, t).sort(), ls = allLow.subarray(0, t).sort();
  const under = (a, x) => { let p = 0, q = t; while (p < q) { const r = (p + q) >> 1; if (a[r] < x) p = r + 1; else q = r; } return p / t; };
  const side = (h, l) => (lowTop(l) < 99 && 1 - under(ls, l) > under(hs, h) ? 1 : 0);
  for (let w = 0; w < N; w++) { goLow[w] = side(myHigh[w], myLow[w]); for (let i = 0; i < n; i++) { const x = w * SEATS + i; his.goLow[x] = side(his.high[x], his.low[x]); } }
  return N;
}

/* 행동마다 얼마를 벌지(다이는 0). read: 남의 베팅을 얼마나 읽는지 (0이면 전혀, 1이면 다)
   nerve: 배짱. 가진 돈에 견줘 큰돈일수록 잃는 쪽을 더 아프게 셈한다 (1에 가까울수록 조심스럽고, 끝없이 크면 돈을 돈으로만 본다)
   돌려주는 값: ctx.legal과 같은 순서의 기대 이익 */
export function worth(ctx, rng = Math.random, read = 1, nerve = Infinity) {
  const R = READ[ctx.mode], hilo = ctx.mode === 'hilo', n = ctx.opps.length, pot = ctx.pot, grow = R.grow * LATER[ctx.street], bank = ctx.chips * nerve;
  const feel = x => (bank < Infinity ? bank * Math.log1p(x / bank) : x);
  X = (rng() * 4294967296) | 1;
  const N = imagine(ctx, R, read), pay = new Float64Array(n), need = new Float64Array(n).fill(-1);
  let left = 0, more = 0, most = 0; // 남은 사람, 그들이 더 내는 돈, 그 가운데 가장 큰 것
  const share = w => { // need보다 센 상대만 남았을 때 내 몫
    const mh = myHigh[w], ml = myLow[w], down = goLow[w] === 1; let s = 1, other = false; left = more = most = 0;
    for (let i = 0, x = w * SEATS; i < n; i++, x++) {
      if (his.q[x] <= need[i]) continue;
      left++; more += pay[i]; if (pay[i] > most) most = pay[i];
      if ((his.goLow[x] === 1) !== down) { other = true; continue; } // 다른 쪽으로 간 사람과는 판돈을 나눈다
      const a = down ? ml : his.high[x], b = down ? his.low[x] : mh; if (a > b) s = 0; else if (a === b) s *= 0.5;
    }
    return hilo && other ? s * 0.5 : s;
  };
  return ctx.legal.map(a => {
    if (a.kind === 'die') return 0;
    const extra = Math.max(0, a.cost - ctx.toCall); // 남들이 더 내야 하는 돈. 칩이 모자라면 있는 만큼만 낸다
    for (let i = 0; i < n; i++) { pay[i] = Math.min(extra, ctx.opps[i].chips ?? extra); need[i] = pay[i] > 0 ? bar(R.foldF * pay[i] / (pot + a.cost + pay[i]), n + 1, R) : -1; }
    let v = 0;
    for (let w = 0; w < N; w++) {
      const s = share(w); if (!left) { v += feel(pot); continue; }
      const mine = a.cost - extra + most, all = pot + mine + more; // 아무도 받지 못한 돈은 돌아온다
      v += feel(s * all - mine) + grow * (s - 1 / (left + 1)) * all;
    }
    return v / (N || 1);
  });
}

/* ---------- 성격 ----------
   기대 이익 위에 취향을 판돈의 몫으로 얹는다. 이익이 비슷한 갈림길에서만 성격대로 가므로 실력을 가장 덜 잃는다.
   여섯 인물이 저마다 뚜렷하고, 한 판이 길어지지 않으면서, 예전 AI보다 강하도록 재어 가며 맞춘 값이다 */
export const TASTE = {
  read: 1.3, noise: 0.1,                                // 계산력: 남의 베팅을 얼마나 읽는지, 셈이 얼마나 흔들리는지
  call: 0.2, loose: 0.75, early: 0.05, curious: 0.08,   // 따라가기: 조이지 않을수록, 앞 단계일수록, 값이 쌀 때는 궁금할수록 더
  raise: 0.04, raiseShy: 0.4, bet: 0.05, betShy: 0.12,  // 올리기와 먼저 걸기: 공격성이 낮으면 급히 꺼린다
  slow: 1,                                              // 앞 단계일수록 크게 올리기를 꺼린다. 첫 베팅부터 판이 터지지 않는다
  full: 1, bluff: 0.1, honest: 0.22,                    // 풀은 겁 없는 사람만 즐긴다. 허풍은 honest보다 큰 사람이 즐긴다
  half: 0.5,                                            // 하이로우는 판돈을 나누어 가지므로 취향도 반으로 줄인다
  nerve: { seven: [1.3, 1.5], hilo: [2, 2.5] },         // 배짱: 바탕, 공격성에 따라 붙는 몫
  last: 3,                                              // 테이블에 둘만 남으면 물러설 곳이 없으니 배짱이 이만큼 커진다
};
/* 베팅 고르기.
   ctx: { mode, street, mine, dead, opps: [{ seat, open, chips, wild: 올리는 버릇 }], pot, toCall, chips, legal: [{ kind, cost }], hist: 이번 판에 오간 베팅, table: 카드를 받은 사람 수 }
   돌려주는 값: { kind, mind: { strength, bluff } }. mind는 베팅을 읽은 셈이 아니라 자기 패만 보고 드는 느낌이고, 얼굴과 말에 새어 나온다 */
export function decide(ctx, brain, rng = Math.random) {
  const T = TASTE, [calm, bold] = T.nerve[ctx.mode], ev = worth(ctx, rng, Math.min(1, brain.skill * T.read), (calm + bold * brain.aggr ** 2) * (ctx.table === 2 ? T.last : 1));
  const n = ctx.opps.length + 1, ratio = estimate(ctx, 120, frac).win * n, strength = ratio > 1.2 + n * 0.13 ? 'strong' : ratio > 0.95 ? 'medium' : 'weak';
  const tilt = brain.tilt || 0, tight = brain.tight - tilt * 0.3, bluff = brain.bluff + tilt * 0.12, shy = (1 - brain.aggr - tilt * 0.25) ** 2; // 크게 잃으면 한동안 거칠어진다
  const early = (7 - ctx.street) / 3, facing = ctx.toCall > 0, unit = ctx.pot * (ctx.mode === 'hilo' ? T.half : 1);
  const call = facing ? (T.loose - tight) * T.call + T.early * early + (ctx.toCall < ctx.pot * 0.3 ? brain.curious * T.curious : 0) : 0;
  const raise = (facing ? T.raise - shy * T.raiseShy : T.bet - shy * T.betShy) + (strength === 'weak' ? (bluff - T.honest) * T.bluff : 0);
  let best = 0, bv = -Infinity;
  ctx.legal.forEach((a, i) => {
    const v = a.kind === 'die' ? 0 : ev[i] + unit * (call + (a.cost > ctx.toCall ? raise - T.slow * early * (a.cost - ctx.toCall) / ctx.pot : 0) - (a.kind === 'full' ? shy * T.full : 0) + gauss(frac) * (1 - brain.skill) * T.noise);
    if (v > bv) { bv = v; best = i; }
  });
  const a = ctx.legal[best];
  return { kind: a.kind, mind: { strength, bluff: a.cost > ctx.toCall && strength === 'weak' } };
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
