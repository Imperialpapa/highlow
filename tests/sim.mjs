/* 규칙과 진행 시험: node tests/sim.mjs */
import { evalHigh, evalLow, settle, CAT, openScore, cardStr } from '../js/rules.js';
import { Game } from '../js/engine.js';
import { fastHigh, fastLow, estimate, chooseStart } from '../js/ai.js';
import { seeded } from '../js/util.js';

let fails = 0;
const ok = (cond, msg) => { if (!cond) { fails++; console.log('  ✗ ' + msg); } };
const S = { s: 0, d: 1, h: 2, c: 3 }, R = { J: 11, Q: 12, K: 13, A: 14, T: 10 };
const C = str => str.trim().split(/\s+/).map(t => S[t[0]] * 13 + ((R[t.slice(1)] || +t.slice(1)) - 2));

// 족보
const cases = [
  ['sA sK sQ sJ sT d2 c3', CAT.ROYAL], ['hA h2 h3 h4 h5 dK cQ', CAT.BACK_SF], ['d9 d8 d7 d6 d5 sA cA', CAT.SF],
  ['s7 d7 h7 c7 sK d2 c3', CAT.FOUR], ['sQ dQ hQ c5 s5 d2 c9', CAT.FULL], ['s2 s9 sJ sK s4 dA cA', CAT.FLUSH],
  ['sA dK hQ cJ sT d2 c3', CAT.MOUNTAIN], ['sA d2 h3 c4 s5 d9 cK', CAT.BACK], ['s9 d8 h7 c6 s5 dK cA', CAT.STRAIGHT],
  ['s9 d9 h9 c6 s5 dK cA', CAT.TRIPLE], ['s9 d9 h6 c6 s5 dK cA', CAT.TWO], ['s9 d9 h7 c6 s4 dK cA', CAT.PAIR], ['s9 d2 h7 c6 s4 dK cA', CAT.TOP],
];
for (const [h, cat] of cases) { const e = evalHigh(C(h)); ok(e.cat === cat, `${h} → ${e.name} (기대 ${cat}, 실제 ${e.cat})`); }
// 순서: 마운틴 > 백스트레이트 > 스트레이트, 무늬 다툼
ok(evalHigh(C('sA dK hQ cJ sT')).score > evalHigh(C('sA d2 h3 c4 s5')).score, '마운틴 > 백스트레이트');
ok(evalHigh(C('cA d2 h3 c4 s5')).score > evalHigh(C('sK dQ hJ cT s9')).score, '백스트레이트 > K 스트레이트');
ok(evalHigh(C('sA d7 h5 c4 s2')).score > evalHigh(C('dA s7 d5 h4 c2')).score, '같은 탑이면 스페이드가 이긴다');
ok(evalHigh(C('sK dK h5 c4 s2')).score > evalHigh(C('hK cK d5 s4 d2')).score, '같은 원페어면 무늬 높은 쪽');
// 로우
ok(evalLow(C('sA d2 h3 c4 s6 dK cK')).name === '6탑', '6탑: ' + evalLow(C('sA d2 h3 c4 s6 dK cK')).name);
ok(evalLow(C('sA d2 h3 c4 s5 d6 cK')).name === '6탑', 'A2345 6 → 스트레이트를 피한 6탑: ' + evalLow(C('sA d2 h3 c4 s5 d6 cK')).name);
ok(evalLow(C('sA d2 h3 c4 s5 dK cK')).top === 13, 'A2345 + KK → K탑(스트레이트는 로우가 아니다): ' + evalLow(C('sA d2 h3 c4 s5 dK cK')).name);
ok(evalLow(C('sA d2 h3 c4 s6')).score < evalLow(C('s2 d3 h4 c5 s7')).score, '6탑 < 7탑');
ok(evalLow(C('s8 d7 h5 c3 s2')).score < evalLow(C('sA dA h3 c4 s5')).score, '8탑이 원페어보다 좋다');
// 빠른 어림이 정확한 평가와 같은 순서를 내는지
{
  const rng = seeded(7); let bad = 0, badLow = 0;
  for (let t = 0; t < 4000; t++) {
    const deck = Array.from({ length: 52 }, (_, i) => i).sort(() => rng() - 0.5), a = deck.slice(0, 7), b = deck.slice(7, 14);
    const ea = evalHigh(a), eb = evalHigh(b), fa = fastHigh(a), fb = fastHigh(b);
    if (ea.cat !== eb.cat && Math.sign(ea.score - eb.score) !== Math.sign(fa - fb)) bad++;
    const la = evalLow(a), lb = evalLow(b), ga = fastLow(a), gb = fastLow(b);
    if (la.cat === 0 && lb.cat === 0 && Math.sign(la.score - lb.score) !== Math.sign(ga - gb)) badLow++;
  }
  ok(bad === 0, '빠른 높은 패 어림이 어긋남: ' + bad); ok(badLow <= 40, '빠른 로우 어림이 많이 어긋남: ' + badLow);
  console.log('  빠른 어림 어긋남 — 높은 패', bad, '/ 로우', badLow, '(4000쌍)');
}
// 판돈 나누기
{
  const r = settle([
    { idx: 0, total: 100, folded: false, cards: C('sA dA hA c4 s5 d9 cK') },
    { idx: 1, total: 300, folded: false, cards: C('sK dK h3 c4 s6 d9 c2') },
    { idx: 2, total: 300, folded: false, cards: C('sQ dQ hQ c8 s7 d2 c3') },
    { idx: 3, total: 50, folded: true, cards: C('s2 d3 h7 c8 sJ dT c9') },
  ], 'seven');
  ok(r.pay.get(0) === 350 && r.pay.get(2) === 400 && r.pay.get(1) === 0, '올인 곁판: ' + JSON.stringify([...r.pay]));
  const h = settle([
    { idx: 0, total: 100, folded: false, cards: C('sA dA hA c4 s5 d9 cK'), declare: 'high' },
    { idx: 1, total: 100, folded: false, cards: C('sA d2 h3 c4 s6 d9 cK'), declare: 'low' },
    { idx: 2, total: 100, folded: false, cards: C('sQ dQ h7 c8 s9 d2 c3'), declare: 'swing' },
  ], 'hilo');
  ok(h.pay.get(0) === 150 && h.pay.get(1) === 150 && h.pay.get(2) === 0, '하이로우 반반, 진 스윙은 빈손: ' + JSON.stringify([...h.pay]));
  const a = settle([
    { idx: 0, total: 100, folded: false, cards: C('sA dA hA c4 s5 d9 cK'), declare: 'high' },
    { idx: 1, total: 100, folded: false, cards: C('sK dK h3 c4 s6 d9 c2'), declare: 'high' },
  ], 'hilo');
  ok(a.pay.get(0) === 200, '모두 하이면 하이가 다 가진다');
  const s = settle([
    { idx: 0, total: 100, folded: false, cards: C('s6 d6 h6 c4 s3 d2 cA'), declare: 'swing' },
    { idx: 1, total: 100, folded: false, cards: C('sK dK h3 c4 s7 d9 c2'), declare: 'high' },
    { idx: 2, total: 100, folded: false, cards: C('s8 d7 h5 c3 s2 dJ cQ'), declare: 'low' },
  ], 'hilo');
  ok(s.pay.get(0) === 300, '스윙이 양쪽을 다 이기면 전부: ' + JSON.stringify([...s.pay]));
}
ok(openScore(C('s9 d9')) > openScore(C('sA dK')), '펼친 패: 원페어 > A K');
ok(openScore(C('sA')) > openScore(C('dA')), '펼친 패: 스페이드 A > 다이아 A');

// 여러 판을 돌려 칩이 새지 않는지, 멈추지 않는지
const brains = [{ tight: 0.28, aggr: 0.75, bluff: 0.34, skill: 0.45, curious: 0.5 }, { tight: 0.62, aggr: 0.66, bluff: 0.14, skill: 0.85, curious: 0.25 }, { tight: 0.15, aggr: 0.9, bluff: 0.42, skill: 0.5, curious: 0.7 }];
for (const mode of ['seven', 'hilo']) {
  const rng = seeded(mode === 'seven' ? 11 : 23);
  let hands = 0, folds = 0, shows = 0, rebuys = 0, maxPot = 0, acts = {}, t0 = Date.now(), declares = {};
  const game = new Game({ mode, ante: 10, rng, seats: [{ name: '나', chips: 2000, human: true }, ...brains.map((b, i) => ({ name: 'AI' + i, chips: 2000, brain: { ...b } }))] });
  let bank = 8000;
  const io = {
    on: async (type, d) => {
      if (type === 'act') acts[d.kind] = (acts[d.kind] || 0) + 1;
      if (type === 'declare') for (const x of d.declares) declares[x.pick] = (declares[x.pick] || 0) + 1;
      if (type === 'winByFold') folds++; if (type === 'showdown') shows++;
      if (type === 'handEnd') maxPot = Math.max(maxPot, d.pot);
    },
    choose: async (seat, kind, d) => {
      if (kind === 'start') return chooseStart(d.cards, mode, { skill: 0.6, aggr: 0.5 }, rng);
      if (kind === 'declare') return ['high', 'low', 'swing'][Math.floor(rng() * 2.2)];
      const L = d.legal, r = rng();
      if (d.toCall > 0) return r < 0.25 ? L.find(a => a.kind === 'die') : r < 0.85 ? L.find(a => a.kind === 'call') : L[L.length - 1];
      return r < 0.6 ? L[0] : L[Math.min(L.length - 1, 1 + Math.floor(rng() * (L.length - 1)))];
    },
  };
  for (let h = 0; h < 1500; h++) {
    for (const p of game.players) if (p.chips < game.ante) { bank += 2000 - p.chips; p.chips = 2000; rebuys++; }
    const res = await game.playHand(io);
    hands++;
    const sum = game.players.reduce((a, p) => a + p.chips, 0);
    if (sum !== bank) { ok(false, `${mode} ${h}번째 판에서 칩 합이 다르다: ${sum} ≠ ${bank}`); break; }
    const net = Object.values(res.net).reduce((a, b) => a + b, 0);
    if (net !== 0) { ok(false, `${mode} ${h}번째 판 손익 합이 0이 아니다: ${net}`); break; }
  }
  console.log(`  ${mode}: ${hands}판, 다이로 끝남 ${folds}, 승부 ${shows}, 다시 채움 ${rebuys}, 가장 큰 판 ${maxPot}, ${Date.now() - t0}ms`);
  console.log('    행동', JSON.stringify(acts), mode === 'hilo' ? '선언 ' + JSON.stringify(declares) : '');
  console.log('    남은 칩', game.players.map(p => p.name + ' ' + p.chips).join(', '));
}
console.log(fails ? `실패 ${fails}건` : '모두 통과');
process.exit(fails ? 1 : 0);
