/* 규칙과 진행 시험: node tests/sim.mjs
   부분마다 프로세스를 나누어 한꺼번에 돌린다. 하나만 돌리려면 이름을 붙인다: node tests/sim.mjs rules */
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { evalHigh, evalLow, settle, CAT, openScore, cardStr } from '../js/rules.js';
import { Game } from '../js/engine.js';
import { fastHigh, fastLow, estimate, chooseStart } from '../js/ai.js';
import { seeded } from '../js/util.js';

let fails = 0;
const ok = (cond, msg) => { if (!cond) { fails++; console.log('  ✗ ' + msg); } };
const S = { s: 0, d: 1, h: 2, c: 3 }, R = { J: 11, Q: 12, K: 13, A: 14, T: 10 };
const C = str => str.trim().split(/\s+/).map(t => S[t[0]] * 13 + ((R[t.slice(1)] || +t.slice(1)) - 2));

function rules() {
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
      if (la.cat === 0 && lb.cat === 0 && Math.sign(Math.floor(la.score / 4) - Math.floor(lb.score / 4)) !== Math.sign(ga - gb)) badLow++; // 끝자리(무늬)는 빼고 숫자만 견준다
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
    ok(h.pay.get(0) === 150 && h.pay.get(1) === 150 && h.pay.get(2) === 0 && h.pots[0].note === 'swing-lost-both', '스윙이 양쪽에서 다 지면 이긴 하이와 로우가 반씩: ' + JSON.stringify([...h.pay]));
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
    ok(s.pay.get(0) === 300 && s.pots[0].note === 'swing-win', '스윙이 양쪽을 다 이기면 전부: ' + JSON.stringify([...s.pay]));
    // 스윙이 한쪽에서만 지면 스윙을 이긴 사람이 판돈을 다 가진다 (스윙에게 진 반대쪽은 받지 못한다)
    const SW_HI = 'sK dK hK c9 s8 d7 c2', SW_LO = 's6 d6 h9 c4 s3 d2 cA';   // K 트리플 / K탑,  6 원페어 / 6탑
    const HI_Q = 'sQ dQ h3 c5 h7 dJ cT', HI_K = 'sA dA h3 c5 h7 dJ cT', LO_8 = 'h8 c7 h5 c3 sA dJ cQ'; // Q 원페어, A 원페어, 8탑
    const lowWins = settle([
      { idx: 0, total: 100, folded: false, cards: C(SW_HI), declare: 'swing' },
      { idx: 1, total: 100, folded: false, cards: C(HI_Q), declare: 'high' },
      { idx: 2, total: 100, folded: false, cards: C(LO_8), declare: 'low' },
    ], 'hilo');
    ok(lowWins.pay.get(2) === 300 && lowWins.pay.get(1) === 0 && lowWins.pay.get(0) === 0 && lowWins.pots[0].note === 'swing-lost-low', '스윙이 로우에서만 지면 로우가 다 가진다: ' + JSON.stringify([...lowWins.pay]));
    const highWins = settle([
      { idx: 0, total: 100, folded: false, cards: C(SW_LO), declare: 'swing' },
      { idx: 1, total: 100, folded: false, cards: C(HI_K), declare: 'high' },
      { idx: 2, total: 100, folded: false, cards: C(LO_8), declare: 'low' },
    ], 'hilo');
    ok(highWins.pay.get(1) === 300 && highWins.pay.get(2) === 0 && highWins.pay.get(0) === 0 && highWins.pots[0].note === 'swing-lost-high', '스윙이 하이에서만 지면 하이가 다 가진다: ' + JSON.stringify([...highWins.pay]));
    // 스윙이 둘인데 아무도 양쪽을 못 이기면 가장 좋은 하이와 가장 좋은 로우가 나눈다
    const two = settle([
      { idx: 0, total: 100, folded: false, cards: C(SW_HI), declare: 'swing' },
      { idx: 1, total: 100, folded: false, cards: C(SW_LO), declare: 'swing' },
      { idx: 2, total: 100, folded: false, cards: C(HI_Q), declare: 'high' },
    ], 'hilo');
    ok(two.pay.get(0) === 150 && two.pay.get(1) === 150 && two.pay.get(2) === 0 && two.pots[0].note === 'swing-none', '스윙 둘이 서로 한쪽씩: ' + JSON.stringify([...two.pay]));
    // 올인이 끼면 덩이마다 따로: 적게 건 로우가 스윙을 이기면 자기 몫의 덩이만, 그 위의 덩이는 남은 둘의 승부
    const side = settle([
      { idx: 0, total: 500, folded: false, cards: C(SW_HI), declare: 'swing' },
      { idx: 1, total: 500, folded: false, cards: C(HI_Q), declare: 'high' },
      { idx: 2, total: 120, folded: false, cards: C(LO_8), declare: 'low' },
    ], 'hilo');
    ok(side.pay.get(2) === 360 && side.pay.get(0) === 760 && side.pay.get(1) === 0, '올인한 로우가 스윙을 이긴 판: ' + JSON.stringify([...side.pay]));
    // 내가 적게 걸고 스윙에 성공하면 내 몫의 덩이만 받고, 나머지는 남은 사람끼리
    const short = settle([
      { idx: 0, total: 120, folded: false, cards: C('s6 d6 h6 c4 s3 d2 cA'), declare: 'swing' },
      { idx: 1, total: 500, folded: false, cards: C('sK dK h3 c4 s7 d9 c2'), declare: 'high' },
      { idx: 2, total: 500, folded: false, cards: C('s8 d7 h5 c3 s2 dJ cQ'), declare: 'low' },
    ], 'hilo');
    ok(short.pay.get(0) === 360 && short.pay.get(1) === 380 && short.pay.get(2) === 380, '적게 건 스윙의 성공: ' + JSON.stringify([...short.pay]));
    // 로우 동점은 가장 높은 카드의 무늬로: 클로버가 가장 좋다
    ok(evalLow(C('c9 d7 h5 s3 d2')).score < evalLow(C('s9 h7 d5 c3 h2')).score, '로우 동점: 클로버 9가 스페이드 9를 이긴다');
    ok(evalLow(C('h9 d7 h5 s3 d2')).score < evalLow(C('d9 h7 d5 c3 h2')).score, '로우 동점: 하트 9가 다이아 9를 이긴다');
    ok(evalLow(C('s8 d7 h5 s3 d2')).score < evalLow(C('c9 h7 d5 c3 h2')).score, '로우: 무늬보다 숫자가 먼저다');
    const tie = settle([
      { idx: 0, total: 100, folded: false, cards: C('s9 h7 d5 c3 h2 hK cK'), declare: 'low' },
      { idx: 1, total: 100, folded: false, cards: C('c9 d7 h5 s3 d2 sK dK'), declare: 'low' },
      { idx: 2, total: 100, folded: false, cards: C('sA dA hA c4 s5 dJ cQ'), declare: 'high' },
    ], 'hilo');
    ok(tie.pay.get(1) === 150 && tie.pay.get(0) === 0 && tie.pay.get(2) === 150, '같은 9탑이면 클로버 9 쪽이 로우 절반을 다 가진다: ' + JSON.stringify([...tie.pay]));
  }
  ok(openScore(C('s9 d9')) > openScore(C('sA dK')), '펼친 패: 원페어 > A K');
  ok(openScore(C('sA')) > openScore(C('dA')), '펼친 패: 스페이드 A > 다이아 A');
  console.log('  족보, 로우, 판돈 나누기');
}

// 여러 판을 돌려 칩이 새지 않는지, 멈추지 않는지. 사람 한 명과 AI들이 치고, 가끔 한 사람은 자리를 지키며 쉰다
const brains = [{ tight: 0.28, aggr: 0.75, bluff: 0.34, skill: 0.45, curious: 0.5 }, { tight: 0.62, aggr: 0.66, bluff: 0.14, skill: 0.85, curious: 0.25 }, { tight: 0.15, aggr: 0.9, bluff: 0.42, skill: 0.5, curious: 0.7 }];
async function play({ mode, size = 4, startCards = 4, count, seed, rest = false }) {
  const rng = seeded(seed), t0 = Date.now(), acts = {}, declares = {}, id = `${mode} ${size}명 ${startCards}장`;
  let hands = 0, folds = 0, shows = 0, rebuys = 0, maxPot = 0, bank = size * 2000;
  const game = new Game({ mode, ante: 10, rng, startCards, seats: Array.from({ length: size }, (_, i) => (i ? { name: 'AI' + i, chips: 2000, brain: { ...brains[(i - 1) % 3] } } : { name: '나', chips: 2000, human: true })) });
  const io = {
    on: async (type, d) => {
      if (type === 'act') acts[d.kind] = (acts[d.kind] || 0) + 1;
      if (type === 'declare') for (const x of d.declares) declares[x.pick] = (declares[x.pick] || 0) + 1;
      if (type === 'winByFold') folds++; if (type === 'showdown') shows++;
      if (type === 'start') for (const p of game.players) if (p.inHand) ok(p.cards.length === 3 && (p.discard === null) === (startCards === 3), `${id}: 고른 뒤 ${p.cards.length}장, 버린 카드 ${p.discard}`);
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
  for (let h = 0; h < count; h++) {
    for (const p of game.players) if (p.chips < game.ante) { bank += 2000 - p.chips; p.chips = 2000; rebuys++; }
    if (rest) game.players.forEach((p, i) => { p.rest = i === h % (size + 2); });
    const off = rest && game.players.find(p => p.rest), had = off && off.chips, res = await game.playHand(io);
    hands++;
    if (off && (off.inHand || off.cards.length || off.chips !== had || off.seat in res.net)) { ok(false, `${id} ${h}번째 판에서 쉬는 사람이 끼었다`); break; }
    const seen = game.players.flatMap(p => [...p.cards.map(c => c.id), ...(p.discard === null ? [] : [p.discard])]);
    if (new Set(seen).size !== seen.length || (res.reason === 'showdown' && res.shown.some(s => game.players[s].cards.length !== 7))) { ok(false, `${id} ${h}번째 판의 카드가 겹치거나 모자란다`); break; }
    const sum = game.players.reduce((a, p) => a + p.chips, 0);
    if (sum !== bank) { ok(false, `${id} ${h}번째 판에서 칩 합이 다르다: ${sum} ≠ ${bank}`); break; }
    const net = Object.values(res.net).reduce((a, b) => a + b, 0);
    if (net !== 0) { ok(false, `${id} ${h}번째 판 손익 합이 0이 아니다: ${net}`); break; }
  }
  console.log(`  ${id}: ${hands}판, 다이로 끝남 ${folds}, 승부 ${shows}, 다시 채움 ${rebuys}, 가장 큰 판 ${maxPot}, ${Date.now() - t0}ms\n    행동 ${JSON.stringify(acts)}${mode === 'hilo' ? ' 선언 ' + JSON.stringify(declares) : ''}`);
}

const sizes = async (mode, startCards, seed) => { for (const size of [2, 3, 5, 6]) await play({ mode, size, startCards, count: 120, seed: seed + size, rest: size > 2 }); };
const PARTS = {
  rules,
  seven: () => play({ mode: 'seven', count: 1500, seed: 11 }), hilo: () => play({ mode: 'hilo', count: 1500, seed: 23 }),
  seven3: () => play({ mode: 'seven', startCards: 3, count: 800, seed: 31 }), hilo3: () => play({ mode: 'hilo', startCards: 3, count: 800, seed: 43 }),
  sizesSeven: () => sizes('seven', 4, 51), sizesHilo: () => sizes('hilo', 4, 61), sizesSeven3: () => sizes('seven', 3, 71), sizesHilo3: () => sizes('hilo', 3, 81),
};
const names = process.argv.slice(2);
if (names.length) {
  for (const n of names) await PARTS[n]();
  if (fails) console.log(`실패 ${fails}건`);
  process.exit(fails ? 1 : 0);
} else {
  const codes = await Promise.all(Object.keys(PARTS).map(n => new Promise(res => spawn(process.execPath, [fileURLToPath(import.meta.url), n], { stdio: 'inherit' }).on('close', res))));
  console.log(codes.some(c => c) ? '실패한 부분: ' + Object.keys(PARTS).filter((_, i) => codes[i]).join(', ') : '모두 통과');
  process.exit(codes.some(c => c) ? 1 : 0);
}
