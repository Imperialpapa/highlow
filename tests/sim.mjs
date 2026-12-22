/* 규칙과 진행 시험: node tests/sim.mjs
   부분마다 프로세스를 나누어 한꺼번에 돌린다. 하나만 돌리려면 이름을 붙인다: node tests/sim.mjs rules */
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { evalHigh, evalLow, settle, CAT, openScore, cardStr } from '../js/rules.js';
import { Game } from '../js/engine.js';
import { fastHigh, fastLow, estimate, chooseStart, decide, worth } from '../js/ai.js';
import { CAST, CAST_IDS } from '../js/cast.js';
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

/* AI의 판단. 씨앗이 정해져 있어 같은 코드면 늘 같은 결과가 나온다 */
const L4 = (toCall, pot) => [...(toCall ? [{ kind: 'die', cost: 0 }, { kind: 'call', cost: toCall }] : [{ kind: 'check', cost: 0 }]), { kind: 'half', cost: toCall + Math.floor((pot + toCall) / 2) }, { kind: 'full', cost: toCall + pot + toCall }];
function ai() {
  const base = { mode: 'seven', street: 6, mine: C('sK dK h9 c4 s2 d7'), dead: [], opps: [{ seat: 1, open: C('hQ cT d8 s5'), chips: 20000 }], pot: 3000, toCall: 1000, chips: 20000, ante: 100, legal: L4(1000, 3000), hist: [] };
  const mean = (ctx, i, n = 40) => { let v = 0; for (let k = 0; k < n; k++) v += worth(ctx, seeded(k + 1))[i]; return v / n; }; // i번째 행동의 기대 이익
  const act = (kind, cost, pot, street) => ({ seat: 1, street, kind, cost, pot, live: 2 });
  // 남의 베팅을 읽는다: 같은 카드라도 줄곧 크게 올린 사람에게 콜하는 것은 체크만 한 사람에게 콜하는 것보다 값이 낮다
  const shy = mean({ ...base, hist: [act('check', 0, 1000, 4), act('check', 0, 1000, 5)] }, 1), none = mean(base, 1), wild = mean({ ...base, hist: [act('raise', 1000, 1000, 4), act('raise', 2000, 2000, 5), act('raise', 3000, 3000, 6)] }, 1);
  ok(shy > none && none > wild + 300, `베팅 읽기: 체크한 사람 ${shy.toFixed(0)}, 모를 때 ${none.toFixed(0)}, 크게 올린 사람 ${wild.toFixed(0)}`);
  // 늘 올리는 사람의 올림은 덜 믿고, 좀처럼 안 올리던 사람의 올림은 더 믿는다
  const raised = [act('raise', 2000, 2000, 5), act('raise', 3000, 3000, 6)], [rare, usual, often] = [0.05, 0.33, 0.95].map(w => mean({ ...base, hist: raised, opps: [{ ...base.opps[0], wild: w }] }, 1));
  ok(often > usual + 150 && usual > rare + 50, `올리는 버릇: 드물게 ${rare.toFixed(0)}, 보통 ${usual.toFixed(0)}, 늘 ${often.toFixed(0)}`);
  // 칩이 거의 없는 상대에게는 크게 올려도 그 사람이 낼 수 있는 만큼만 셈한다
  const poor = { ...base, toCall: 0, legal: L4(0, 3000), mine: C('sK dK hK cK s2 d7'), opps: [{ ...base.opps[0], chips: 200 }] };
  ok(Math.abs(mean(poor, 1) - mean(poor, 2)) < 60, `칩이 없는 상대에게는 하프와 풀이 같다: ${mean(poor, 1).toFixed(0)}, ${mean(poor, 2).toFixed(0)}`);
  ok(mean({ ...poor, opps: base.opps }, 2) > mean(poor, 2) + 100, '칩이 많은 상대에게는 크게 걸수록 더 번다');
  // 이길 패는 접지 않고, 질 패로 큰돈을 따라가지 않는다. 느낌은 패와 맞다
  const last = { ...base, street: 7, pot: 6000, toCall: 3000, legal: L4(3000, 6000), hist: [act('raise', 1500, 1500, 5), act('raise', 3000, 3000, 7)] };
  const tally = (ctx, id) => { const n = { die: 0, call: 0, up: 0, strong: 0, weak: 0, bluff: 0 }; for (let k = 0; k < 60; k++) { const d = decide(ctx, { ...CAST[id].play, tilt: 0 }, seeded(k + 7)); n[d.kind === 'die' || d.kind === 'call' ? d.kind : 'up']++; n[d.mind.strength]++; if (d.mind.bluff) n.bluff++; } return n; };
  for (const id of CAST_IDS) {
    const nuts = tally({ ...last, mine: C('sK dK hK cK s2 d7 c3') }, id), junk = tally({ ...last, mine: C('sJ d9 h4 c3 s2 d7 c6') }, id);
    ok(nuts.die === 0 && nuts.strong === 60, `${CAST[id].name}: 포카드로 접거나 약하다고 느꼈다 ${JSON.stringify(nuts)}`);
    ok(junk.die + junk.up === 60 && junk.weak === 60 && junk.bluff === junk.up && junk.die > 30, `${CAST[id].name}: 아무것도 없는 패로 콜하거나 느낌이 다르다 ${JSON.stringify(junk)}`);
  }
  // 가진 것을 다 거는 아슬아슬한 콜: 여럿이 있으면 몸을 사리고, 테이블에 둘만 남으면 과감해진다
  const edge = { ...base, street: 7, mine: C('sK dK h9 c4 s2 d7 h3'), pot: 24000, toCall: 20000, legal: [{ kind: 'die', cost: 0 }, { kind: 'call', cost: 20000 }] }, six = tally({ ...edge, table: 6 }, 'han'), duo = tally({ ...edge, table: 2 }, 'han');
  ok(duo.call > six.call + 15, `아슬아슬한 콜: 여섯일 때 ${six.call}번, 둘일 때 ${duo.call}번 (60번 가운데)`);
  console.log(`  콜의 값: 체크만 한 사람 ${shy.toFixed(0)}, 크게 올린 사람 ${wild.toFixed(0)} · 드물게 올리던 사람 ${rare.toFixed(0)}, 늘 올리던 사람 ${often.toFixed(0)}`);
}

/* 인물의 성격이 드러나는지, 남의 덮은 카드를 보지 않는지. 여섯 인물이 함께 친다 */
async function cast(mode) {
  const rng = seeded(mode === 'hilo' ? 97 : 91), n = Object.fromEntries(CAST_IDS.map(id => [id, { act: 0, die: 0, up: 0, bluff: 0 }])); let leak = 0, pot = 0, hot = 0;
  const game = new Game({ mode, ante: 100, rng, seats: CAST_IDS.map(id => ({ name: id, chips: 20000, brain: { ...CAST[id].play, tilt: 0 } })) });
  const on = async (type, d) => {
    if (type === 'turn') {
      const p = game.players[d.seat], ctx = game.aiCtx(p), hid = new Set(game.players.filter(o => o !== p).flatMap(o => [...o.cards.filter(c => !c.up).map(c => c.id), ...(o.discard === null ? [] : [o.discard])]));
      if ([...ctx.mine, ...ctx.dead, ...ctx.opps.flatMap(o => o.open)].some(id => hid.has(id)) || ctx.opps.some(o => Object.keys(o).join() !== 'seat,open,chips,wild')) leak++;
      if (ctx.pot !== game.pot) pot++; // 모두 칩이 넉넉하므로 판돈 전체를 겨룬다
    }
    if (type === 'streetEnd' && d.street === 4 && game.players.some(p => p.total > 5000)) hot++;
    if (type === 'act') { const x = n[CAST_IDS[d.seat]]; x.act++; if (d.raised) x.up++; if (d.mind.bluff) x.bluff++; if (d.kind === 'die') x.die++; }
  };
  for (let h = 0; h < 260; h++) { for (const p of game.players) p.chips = 20000; await game.playHand({ on }); }
  const wild = id => { const h = game.players[CAST_IDS.indexOf(id)].habit; return h.up / h.n; }; ok(wild('jay') > wild('han') + 0.15 && wild('baek') > wild('sodam') + 0.15, `${mode}: 자주 올리는 사람의 버릇이 기억되지 않는다`);
  ok(leak === 0, `${mode}: AI에게 남의 덮은 카드가 넘어갔다 (${leak}번)`); ok(pot === 0, `${mode}: 겨룰 수 있는 판돈이 다르다 (${pot}번)`);
  ok(hot < 260 * 0.06, `${mode}: 첫 베팅에 칩의 4분의 1 넘게 거는 사람이 나온 판이 많다 (260판에 ${hot}판)`);
  const p = (id, k) => n[id][k] / n[id].act, both = (k, f, ...ids) => f(...ids.map(id => p(id, k)));
  ok(both('up', Math.min, 'jay', 'baek') > both('up', Math.max, 'han', 'sodam') * 1.5, `${mode}: 제이와 백 사장이 한 선생과 소담보다 자주 올린다`);
  ok(p('han', 'die') > both('die', Math.max, 'jay', 'baek'), `${mode}: 한 선생이 제이와 백 사장보다 자주 접는다`);
  ok(both('bluff', Math.min, 'jay', 'baek') > both('bluff', Math.max, 'han', 'sodam') * 3, `${mode}: 허풍은 제이와 백 사장의 버릇이다`);
  console.log(`  ${mode} 인물별 올림·다이·허풍(%): ` + CAST_IDS.map(id => `${CAST[id].name} ${['up', 'die', 'bluff'].map(k => (100 * p(id, k)).toFixed(0)).join('/')}`).join(' · '));
}

/* 무조건 따라오는 사람에게서 돈을 따는지. 여기서 지면 크게 잘못된 것이다 */
async function caller() {
  let net = 0; const hands = 500, rng = seeded(5);
  const game = new Game({ mode: 'seven', ante: 100, rng, seats: CAST_IDS.map((id, i) => ({ name: id, chips: 20000, human: i === 0, brain: { ...CAST[id].play, tilt: 0 } })) });
  for (let h = 0; h < hands; h++) {
    for (const p of game.players) p.chips = 20000;
    const res = await game.playHand({ on: async () => {}, choose: async (seat, kind, d) => (kind === 'start' ? chooseStart(d.cards, 'seven', { skill: 0.6, aggr: 0.5 }, rng) : { kind: d.toCall > 0 ? 'call' : 'check' }) }); net += res.net[0];
  }
  ok(net < 0, `무조건 따라오는 사람이 AI에게서 땄다: 한 판에 ${(net / hands / 100).toFixed(1)}배`);
  console.log(`  무조건 따라오는 사람: 한 판에 참가비의 ${(net / hands / 100).toFixed(1)}배`);
}

const sizes = async (mode, startCards, seed) => { for (const size of [2, 3, 5, 6]) await play({ mode, size, startCards, count: 120, seed: seed + size, rest: size > 2 }); };
const PARTS = {
  rules, ai, castSeven: () => cast('seven'), castHilo: () => cast('hilo'), caller,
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
