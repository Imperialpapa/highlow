/* 한 판의 진행: 판돈 걸기, 카드 돌리기, 베팅, 선언, 승부. 화면과는 io로만 이야기한다.
   io.on(type, data)   일어난 일을 알린다 (화면이 연출을 마치면 풀리는 약속을 돌려줘도 된다)
   io.choose(seat, kind, data)   사람 자리의 결정을 받는다 */
import { newDeck, openScore, settle } from './rules.js';
import { shuffle } from './util.js';
import * as AI from './ai.js';

export const ACTION_NAME = { die: '다이', check: '체크', call: '콜', bbing: '삥', ddadang: '따당', quarter: '쿼터', half: '하프', full: '풀' };
/* 올리는 버릇: 올릴 수 있었던 차례(n)와 올린 차례(up). 오래된 일은 차츰 잊는다. 처음에는 남들만큼 올린다고 본다 */
export const newHabit = () => ({ n: 8, up: 8 * 0.33 });
const MAX_RAISES = 2; // 한 사람이 한 바퀴에 올릴 수 있는 횟수

export class Game {
  /* startCards: 처음 받는 카드 수. 4면 한 장을 버리고 한 장을 펴며, 3이면 버리지 않고 한 장만 편다 */
  constructor({ mode = 'seven', ante = 10, seats, startCards = 4, rng = Math.random }) {
    this.mode = mode; this.ante = ante; this.rng = rng; this.startCards = startCards;
    this.players = seats.map((s, i) => ({ seat: i, name: s.name, chips: s.chips, human: !!s.human, brain: s.brain || null, cards: [], discard: null, folded: false, allIn: false, roundBet: 0, total: 0, raises: 0, acted: false, declare: null, habit: newHabit() }));
    this.handNo = 0; this.first = 0; this.pot = 0; this.street = 0; this.curBet = 0;
    this.hist = []; // 이번 판에 오간 베팅. AI가 남의 패를 짐작할 때 본다
  }

  alive() { return this.players.filter(p => p.inHand && !p.folded); }
  canAct(p) { return p.inHand && !p.folded && !p.allIn; }
  openOf(p) { return p.cards.filter(c => c.up).map(c => c.id); }
  idsOf(p) { return p.cards.map(c => c.id); }

  pay(p, amount) {
    amount = Math.min(amount, p.chips);
    p.chips -= amount; p.roundBet += amount; p.total += amount; this.pot += amount;
    if (p.chips === 0) p.allIn = true;
    return amount;
  }

  /* 지금 이 사람이 할 수 있는 행동 */
  legal(p) {
    const toCall = Math.max(0, this.curBet - p.roundBet), L = [];
    if (toCall > 0) { L.push({ kind: 'die', cost: 0 }); L.push({ kind: 'call', cost: Math.min(toCall, p.chips), allIn: p.chips <= toCall }); }
    else L.push({ kind: 'check', cost: 0 });
    const others = this.players.some(o => o !== p && this.canAct(o));
    if (p.raises < MAX_RAISES && others && p.chips > toCall) {
      const add = (kind, raise) => {
        raise = Math.max(this.ante, Math.floor(raise));
        let cost = toCall + raise; const allIn = cost >= p.chips;
        if (allIn) cost = p.chips;
        if (!L.some(a => a.cost === cost)) L.push({ kind, cost, allIn });
      };
      if (this.curBet === 0) add('bbing', this.ante); else add('ddadang', this.curBet);
      const base = this.pot + toCall;
      add('quarter', base / 4); add('half', base / 2); add('full', base);
    }
    return L;
  }

  /* AI가 보는 것: 자기 카드, 펼친 카드, 오간 베팅. 남의 덮은 카드는 넘기지 않는다 */
  aiCtx(p) {
    const most = p.total + p.chips; // 이번 판에 걸 수 있는 전부. 남이 이보다 많이 걸었으면 그만큼만 내 몫이 된다
    return {
      mode: this.mode, street: this.street, mine: this.idsOf(p), dead: p.discard != null ? [p.discard] : [],
      opps: this.alive().filter(o => o !== p).map(o => ({ seat: o.seat, open: this.openOf(o), chips: o.chips, wild: o.habit.up / o.habit.n })),
      pot: this.players.reduce((v, o) => v + Math.min(o.total, most), 0), toCall: Math.max(0, this.curBet - p.roundBet), chips: p.chips, ante: this.ante, hist: this.hist, table: this.players.filter(o => o.inHand).length,
    };
  }

  async playHand(io) {
    const P = this.players, rng = this.rng;
    this.handNo++; this.pot = 0; this.street = 3; this.curBet = 0; this.hist = [];
    for (const p of P) Object.assign(p, { cards: [], discard: null, folded: false, allIn: false, roundBet: 0, total: 0, raises: 0, acted: false, declare: null, inHand: p.chips > 0 && !p.rest, startChips: p.chips }); // rest: 자리는 있지만 이번 판은 쉰다
    const inHand = P.filter(p => p.inHand);
    const order = []; // 시계 방향으로, 이번 판의 첫 자리부터
    for (let k = 0; k < P.length; k++) { const p = P[(this.first + k) % P.length]; if (p.inHand) order.push(p); }
    const deck = shuffle(newDeck(), rng);
    await io.on('handStart', { handNo: this.handNo, first: order[0].seat });

    for (const p of inHand) this.pay(p, this.ante);
    await io.on('ante', { pot: this.pot, ante: this.ante });
    for (const p of inHand) p.roundBet = 0;

    // 넉 장씩 (또는 석 장씩)
    const dealt = [];
    for (let r = 0; r < this.startCards; r++) for (const p of order) { const id = deck.pop(); p.cards.push({ id, up: false }); dealt.push({ seat: p.seat, id, up: false }); }
    await io.on('deal', { street: 3, cards: dealt });

    // 한 장 버리고(넉 장일 때만) 한 장 펴기
    const picks = await Promise.all(order.map(async p => {
      const ids = this.idsOf(p);
      const pick = p.human ? await io.choose(p.seat, 'start', { cards: ids }) : AI.chooseStart(ids, this.mode, p.brain, rng);
      return { seat: p.seat, ...pick };
    }));
    for (const k of picks) {
      const p = P[k.seat];
      if (k.discard != null) { p.discard = k.discard; p.cards = p.cards.filter(c => c.id !== k.discard); }
      p.cards.find(c => c.id === k.open).up = true;
    }
    await io.on('start', { picks });

    let reason = 'showdown';
    for (const street of [4, 5, 6, 7]) {
      this.street = street;
      const cards = [];
      for (const p of order) if (!p.folded) { const id = deck.pop(), up = street < 7; p.cards.push({ id, up }); cards.push({ seat: p.seat, id, up }); }
      await io.on('deal', { street, cards });
      await this.bettingRound(io, street);
      if (this.alive().length === 1) { reason = 'fold'; break; }
    }

    if (reason === 'showdown' && this.mode === 'hilo') {
      const live = this.alive();
      const decl = await Promise.all(live.map(async p => {
        if (p.human) return { seat: p.seat, pick: await io.choose(p.seat, 'declare', { cards: this.idsOf(p) }) };
        const d = AI.decideDeclare(this.aiCtx(p), p.brain, rng);
        return { seat: p.seat, pick: d.pick, mind: d.mind };
      }));
      for (const d of decl) P[d.seat].declare = d.pick;
      await io.on('declare', { declares: decl });
    }

    const res = settle(inHand.map(p => ({ idx: p.seat, total: p.total, folded: p.folded, cards: this.idsOf(p), declare: p.declare })), this.mode);
    for (const p of inHand) p.chips += res.pay.get(p.seat) || 0;
    const result = {
      reason, pot: this.pot, pots: res.pots, hi: res.hi, lo: res.lo,
      pay: Object.fromEntries(res.pay), net: Object.fromEntries(inHand.map(p => [p.seat, p.chips - p.startChips])),
      winners: [...res.pay].filter(([, v]) => v > 0).map(([k]) => k),
      shown: reason === 'showdown' ? this.alive().map(p => p.seat) : [],
      declares: Object.fromEntries(inHand.filter(p => p.declare).map(p => [p.seat, p.declare])),
    };
    await io.on(reason === 'fold' ? 'winByFold' : 'showdown', result);
    this.pot = 0;
    this.first = (this.first + 1) % P.length;
    await io.on('handEnd', result);
    return result;
  }

  async bettingRound(io, street) {
    const P = this.players;
    for (const p of P) { p.roundBet = 0; p.raises = 0; p.acted = false; }
    this.curBet = 0;
    const live = this.alive();
    if (live.filter(p => this.canAct(p)).length < 2) { await io.on('noBet', { street }); return; }
    // 펼친 패가 가장 높은 사람(보스)부터
    let boss = live[0], best = -1;
    for (const p of live) { const s = openScore(this.openOf(p)); if (s > best) { best = s; boss = p; } }
    await io.on('boss', { seat: boss.seat, street });
    let i = boss.seat, guard = 0;
    while (guard++ < 200) {
      const p = P[i];
      if (this.canAct(p) && (!p.acted || p.roundBet < this.curBet)) {
        const legal = this.legal(p), toCall = Math.max(0, this.curBet - p.roundBet), human = p.human; // 함께하는 방에서는 차례 도중에 사람과 AI가 바뀔 수 있다
        let pick, mind = null;
        if (!human) {
          const ctx = { ...this.aiCtx(p), legal };
          const d = AI.decide(ctx, p.brain, this.rng); pick = d.kind; mind = d.mind;
        }
        await io.on('turn', { seat: p.seat, legal, toCall, pot: this.pot, street, mind, plan: pick });
        if (human) pick = (await io.choose(p.seat, 'bet', { legal, toCall, pot: this.pot, street })).kind;
        const act = legal.find(a => a.kind === pick) || legal.find(a => a.kind === 'check') || legal.find(a => a.kind === 'call') || legal[0];
        const before = this.curBet, count = this.alive().length;
        if (act.kind === 'die') p.folded = true;
        else if (act.cost > 0) {
          this.pay(p, act.cost);
          if (p.roundBet > this.curBet) { this.curBet = p.roundBet; p.raises++; }
        }
        p.acted = true;
        if (legal.some(a => a.cost > toCall)) { const h = p.habit; h.n = h.n * 0.97 + 1; h.up = h.up * 0.97 + (this.curBet > before ? 1 : 0); }
        if (act.kind !== 'die') this.hist.push({ seat: p.seat, street, kind: this.curBet > before ? 'raise' : act.cost > 0 ? 'call' : 'check', cost: act.cost, pot: this.pot - act.cost, live: count });
        await io.on('act', { seat: p.seat, kind: act.kind, cost: act.cost, allIn: p.allIn, raised: this.curBet > before, roundBet: p.roundBet, pot: this.pot, chips: p.chips, street, mind });
        if (this.alive().length === 1) break;
      }
      const pending = P.some(q => this.canAct(q) && (!q.acted || q.roundBet < this.curBet));
      if (!pending) break;
      i = (i + 1) % P.length;
    }
    await io.on('streetEnd', { street, pot: this.pot });
  }
}
