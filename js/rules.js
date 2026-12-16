/* 규칙: 카드, 족보(한국식 세븐 포커), 로우(에이스~식스), 판돈 나누기
   카드 번호 = 무늬 * 13 + (숫자 - 2). 무늬 0 스페이드, 1 다이아, 2 하트, 3 클로버 (앞이 높다). 숫자 2~14(A) */

export const rankOf = id => (id % 13) + 2;
export const suitOf = id => Math.floor(id / 13);
export const suitPower = id => 3 - suitOf(id);
export const SUIT_CHAR = ['♠', '♦', '♥', '♣'];
export const SUIT_NAME = ['스페이드', '다이아', '하트', '클로버'];
const RT = { 11: 'J', 12: 'Q', 13: 'K', 14: 'A', 1: 'A' };
export const rankStr = r => RT[r] || String(r);
export const cardStr = id => SUIT_CHAR[suitOf(id)] + rankStr(rankOf(id));
export const isRed = id => suitOf(id) === 1 || suitOf(id) === 2;

export function newDeck() { return Array.from({ length: 52 }, (_, i) => i); }

export const CAT = { TOP: 0, PAIR: 1, TWO: 2, TRIPLE: 3, STRAIGHT: 4, BACK: 5, MOUNTAIN: 6, FLUSH: 7, FULL: 8, FOUR: 9, SF: 10, BACK_SF: 11, ROYAL: 12 };
export const CAT_NAME = ['탑', '원페어', '투페어', '트리플', '스트레이트', '백스트레이트', '마운틴', '플러시', '풀하우스', '포카드', '스트레이트 플러시', '백스트레이트 플러시', '로열 스트레이트 플러시'];

/* 다섯 장의 높은 패 점수 (클수록 강하다) */
function score5(c) {
  const rs = c.map(rankOf).sort((a, b) => b - a);
  const flush = c.every(x => suitOf(x) === suitOf(c[0]));
  const cnt = new Map();
  for (const r of rs) cnt.set(r, (cnt.get(r) || 0) + 1);
  const groups = [...cnt].sort((a, b) => b[1] - a[1] || b[0] - a[0]); // [숫자, 장수]
  const uniq = groups.length === 5;
  const wheel = uniq && rs[0] === 14 && rs[1] === 5 && rs[4] === 2;
  const straight = uniq && (rs[0] - rs[4] === 4 || wheel);
  const bestSuit = r => Math.max(...c.filter(x => rankOf(x) === r).map(suitPower));
  let cat, tb;
  if (straight && flush) { cat = wheel ? CAT.BACK_SF : rs[0] === 14 ? CAT.ROYAL : CAT.SF; tb = [wheel ? 5 : rs[0], 0, 0, 0, 0, suitPower(c[0])]; }
  else if (groups[0][1] === 4) { cat = CAT.FOUR; tb = [groups[0][0], groups[1][0], 0, 0, 0, 0]; }
  else if (groups[0][1] === 3 && groups[1][1] === 2) { cat = CAT.FULL; tb = [groups[0][0], groups[1][0], 0, 0, 0, 0]; }
  else if (flush) { cat = CAT.FLUSH; tb = [...rs, suitPower(c[0])]; }
  else if (straight) { cat = wheel ? CAT.BACK : rs[0] === 14 ? CAT.MOUNTAIN : CAT.STRAIGHT; tb = [wheel ? 5 : rs[0], 0, 0, 0, 0, bestSuit(wheel ? 14 : rs[0])]; }
  else if (groups[0][1] === 3) { cat = CAT.TRIPLE; tb = [groups[0][0], groups[1][0], groups[2][0], 0, 0, 0]; }
  else if (groups[0][1] === 2 && groups[1][1] === 2) { cat = CAT.TWO; tb = [groups[0][0], groups[1][0], groups[2][0], 0, 0, bestSuit(groups[0][0])]; }
  else if (groups[0][1] === 2) { cat = CAT.PAIR; tb = [groups[0][0], groups[1][0], groups[2][0], groups[3][0], 0, bestSuit(groups[0][0])]; }
  else { cat = CAT.TOP; tb = [...rs, bestSuit(rs[0])]; }
  let s = cat;
  for (const v of tb) s = s * 16 + v;
  return { score: s, cat, tb };
}

/* 다섯 장의 로우 점수 (작을수록 좋다). 에이스는 1, 스트레이트와 플러시는 족보로 쳐서 불리하다 */
function low5(c) {
  const rs = c.map(x => (rankOf(x) === 14 ? 1 : rankOf(x))).sort((a, b) => b - a);
  const flush = c.every(x => suitOf(x) === suitOf(c[0]));
  const cnt = new Map();
  for (const r of rs) cnt.set(r, (cnt.get(r) || 0) + 1);
  const groups = [...cnt].sort((a, b) => b[1] - a[1] || b[0] - a[0]);
  const straight = groups.length === 5 && rs[0] - rs[4] === 4;
  let cat;
  if (straight && flush) cat = 8; else if (groups[0][1] === 4) cat = 7; else if (groups[0][1] === 3 && groups[1][1] === 2) cat = 6;
  else if (flush) cat = 5; else if (straight) cat = 4; else if (groups[0][1] === 3) cat = 3;
  else if (groups[0][1] === 2 && groups[1][1] === 2) cat = 2; else if (groups[0][1] === 2) cat = 1; else cat = 0;
  let s = cat;
  const order = cat === 0 || cat === 5 || cat === 4 || cat === 8 ? rs : groups.map(g => g[0]).concat([0, 0, 0]).slice(0, 5);
  for (const v of order) s = s * 16 + v;
  // 숫자가 모두 같으면 가장 높은 카드의 무늬로 가린다. 높은 패와 거꾸로 클로버가 가장 좋다 (♣ > ♥ > ♦ > ♠)
  const topRank = Math.max(...rs);
  s = s * 4 + Math.min(...c.filter(x => (rankOf(x) === 14 ? 1 : rankOf(x)) === topRank).map(suitPower));
  return { score: s, cat, top: rs[0], ranks: rs };
}

const COMBOS = {};
function combos(n) {
  if (COMBOS[n]) return COMBOS[n];
  const out = [];
  const rec = (start, pick) => { if (pick.length === 5) { out.push(pick.slice()); return; } for (let i = start; i < n; i++) { pick.push(i); rec(i + 1, pick); pick.pop(); } };
  rec(0, []);
  return (COMBOS[n] = out);
}

/* 가진 카드(5~7장)에서 가장 높은 다섯 장 */
export function evalHigh(cards) {
  if (cards.length < 5) return { score: 0, cat: 0, tb: [0, 0, 0, 0, 0, 0], five: cards.slice(), name: '' }; // 일찍 끝난 판
  let best = null;
  for (const ix of combos(cards.length)) {
    const five = ix.map(i => cards[i]), r = score5(five);
    if (!best || r.score > best.score) best = { ...r, five };
  }
  best.name = highName(best);
  return best;
}

/* 가진 카드에서 가장 좋은 로우 다섯 장 */
export function evalLow(cards) {
  if (cards.length < 5) return { score: 9e9, cat: 9, top: 99, ranks: [], five: cards.slice(), name: '' };
  let best = null;
  for (const ix of combos(cards.length)) {
    const five = ix.map(i => cards[i]), r = low5(five);
    if (!best || r.score < best.score) best = { ...r, five };
  }
  best.name = lowName(best);
  return best;
}

export function highName(e) {
  const t = e.tb, R = rankStr;
  switch (e.cat) {
    case CAT.TOP: return R(t[0]) + ' 탑';
    case CAT.PAIR: return R(t[0]) + ' 원페어';
    case CAT.TWO: return R(t[0]) + '·' + R(t[1]) + ' 투페어';
    case CAT.TRIPLE: return R(t[0]) + ' 트리플';
    case CAT.STRAIGHT: return R(t[0]) + ' 스트레이트';
    case CAT.FLUSH: return SUIT_NAME[suitOf(e.five[0])] + ' 플러시';
    case CAT.FULL: return R(t[0]) + ' 풀하우스';
    case CAT.FOUR: return R(t[0]) + ' 포카드';
    default: return CAT_NAME[e.cat];
  }
}
export function lowName(e) {
  if (e.cat === 0) return e.top + '탑';
  return ['', '원페어', '투페어', '트리플', '스트레이트', '플러시', '풀하우스', '포카드', '스트레이트 플러시'][e.cat] + ' (로우 약함)';
}

/* 펼쳐진 카드만으로 견주는 힘 (누가 먼저 베팅할지 정한다). 5장 미만이면 같은 숫자 묶음과 높은 카드만 본다 */
export function openScore(cards) {
  if (!cards.length) return 0;
  const cnt = new Map();
  for (const c of cards) cnt.set(rankOf(c), (cnt.get(rankOf(c)) || 0) + 1);
  const groups = [...cnt].sort((a, b) => b[1] - a[1] || b[0] - a[0]);
  const shape = groups[0][1] === 4 ? 4 : groups[0][1] === 3 ? 3 : groups[0][1] === 2 ? (groups[1] && groups[1][1] === 2 ? 2 : 1) : 0;
  let s = shape;
  for (let i = 0; i < 4; i++) s = s * 16 + (groups[i] ? groups[i][0] : 0);
  const top = groups[0][0];
  return s * 4 + Math.max(...cards.filter(c => rankOf(c) === top).map(suitPower));
}

/* 판돈 나누기.
   players: [{ idx, total(이번 판에 낸 돈), folded, cards, declare('high' | 'low' | 'swing') }]
   돌려주는 값: { pay: Map(idx → 받는 돈), pots: [{ amount, eligible, shares: [{ idx, amount, side }], note }], hi, lo }
   올인으로 판돈이 여러 덩이가 되면 덩이마다 그 덩이에 돈을 건 사람끼리 따로 겨룬다 */
export function settle(players, mode) {
  const live = players.filter(p => !p.folded);
  const hi = new Map(), lo = new Map();
  for (const p of live) { hi.set(p.idx, evalHigh(p.cards)); if (mode === 'hilo') lo.set(p.idx, evalLow(p.cards)); }
  const levels = [...new Set(live.map(p => p.total))].sort((a, b) => a - b);
  const pay = new Map(players.map(p => [p.idx, 0])), pots = [];
  let prev = 0;
  for (const L of levels) {
    let amount = 0;
    for (const p of players) amount += Math.min(p.total, L) - Math.min(p.total, prev);
    const elig = live.filter(p => p.total >= L);
    prev = L;
    if (amount <= 0 || !elig.length) continue;
    const shares = [];
    let note = '';
    const give = (ids, amt, side) => { // 같은 점수면 똑같이 나누고, 남는 칩은 앞사람부터
      const each = Math.floor(amt / ids.length); let rest = amt - each * ids.length;
      for (const id of ids) { const a = each + (rest-- > 0 ? 1 : 0); shares.push({ idx: id, amount: a, side }); pay.set(id, pay.get(id) + a); }
    };
    const bestHigh = list => { const m = Math.max(...list.map(p => hi.get(p.idx).score)); return list.filter(p => hi.get(p.idx).score === m).map(p => p.idx); };
    const bestLow = list => { const m = Math.min(...list.map(p => lo.get(p.idx).score)); return list.filter(p => lo.get(p.idx).score === m).map(p => p.idx); };
    if (elig.length === 1) give([elig[0].idx], amount, 'back');            // 아무도 받지 않은 돈은 건 사람에게 돌아간다
    else if (mode !== 'hilo') give(bestHigh(elig), amount, 'all');
    else {
      const hs = elig.filter(p => p.declare !== 'low'), ls = elig.filter(p => p.declare !== 'high'); // 하이를 겨루는 사람, 로우를 겨루는 사람 (스윙은 양쪽)
      const sw = elig.filter(p => p.declare === 'swing');
      const split = (H, Lo) => { const half = Math.ceil(amount / 2); give(bestHigh(H), half, 'high'); give(bestLow(Lo), amount - half, 'low'); };
      const scoop = sw.find(p => bestHigh(hs).includes(p.idx) && bestLow(ls).includes(p.idx));
      if (scoop) { note = 'swing-win'; split([scoop], [scoop]); }                 // 스윙이 양쪽을 다 이기면 혼자 다 가진다
      else if (sw.length >= 2) { note = 'swing-none'; split(hs, ls); }            // 스윙이 여럿인데 아무도 못 이기면 가장 좋은 하이와 가장 좋은 로우가 나눈다
      else if (sw.length === 1) {
        // 스윙이 한쪽이라도 지면 승부에서 빠지고, 스윙을 이긴 사람이 판돈을 다 가진다. 양쪽에서 다 졌으면 이긴 두 사람이 반씩
        const s = sw[0], hb = hs.filter(p => hi.get(p.idx).score > hi.get(s.idx).score), lb = ls.filter(p => lo.get(p.idx).score < lo.get(s.idx).score);
        if (hb.length && lb.length) { note = 'swing-lost-both'; split(hb, lb); }
        else if (hb.length) { note = 'swing-lost-high'; give(bestHigh(hb), amount, 'high'); }
        else { note = 'swing-lost-low'; give(bestLow(lb), amount, 'low'); }
      }
      else if (hs.length && ls.length) split(hs, ls);
      else if (hs.length) give(bestHigh(hs), amount, 'high');                     // 한쪽만 선언됐으면 그쪽이 다 가진다
      else give(bestLow(ls), amount, 'low');
    }
    pots.push({ amount, eligible: elig.map(p => p.idx), shares, note });
  }
  return { pay, pots, hi, lo };
}
