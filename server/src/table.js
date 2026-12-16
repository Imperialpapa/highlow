/* 함께하는 방의 테이블 하나: 자리, 판의 진행, 제한 시간, 누구에게 무엇을 보여 줄지.
   Cloudflare에 기대지 않으므로 Node에서도 그대로 시험한다 (tests/room.mjs).

   서버가 보내는 것
     snap   지금 테이블의 모습 전부 (들어올 때, 다시 이어질 때)
     ev     일어난 일 하나 { n, type, d, st }. 화면은 연출을 마치고 ack로 답한다
     ask    네가 고를 차례 { id, kind, d, ms }       askEnd  시간이 지나 취소됨
     clock  누가 얼마 동안 고르는 중인지 { seat, ms }
     seats  앉은 사람이 바뀜                          note    짧은 알림
   화면이 보내는 것: ack, act, vis, sync, back, quit

   자리 번호는 보내기 전에 받는 사람이 0번이 되도록 돌린다.
   남의 덮은 카드는 진짜 번호 대신 100부터 시작하는 가짜 번호로 보내고, 승부 때에만 알려 준다. */
import { Game } from '../../js/engine.js';
import { CAST } from '../../js/cast.js';
import { lineOf } from '../../js/lines.js';
import * as AI from '../../js/ai.js';
import { tellFor, feelingOf, cardReaction, thinkTime, actKey } from '../../js/tells.js';
import { clamp } from '../../js/util.js';

export const SEATS = 6;          // 한 사람이 여덟 장(버리는 한 장 포함)을 받으므로 52장으로는 여섯 명까지
export const ANTE = 100;
export const START = ANTE * 200;
const ORDER = ['sodam', 'baek', 'han', 'eunha', 'jay', 'seo']; // 자리마다 앉아 있는 인물
const SIT_ORDER = [0, 3, 1, 4, 2, 5];                         // 사람끼리 떨어져 앉게 채우는 차례
const NAME_MAX = 10;

/* 시간(밀리초). 시험에서는 줄여서 쓴다 */
export const TIMING = {
  turn: 20000,        // 한 번 고르는 제한 시간
  gone: 8000,         // 연결이 끊긴 사람의 차례는 이만큼만 기다린다
  hold: 180000,       // 연결이 끊긴 사람의 자리를 맡아 두는 시간
  empty: 45000,       // 아무도 연결되어 있지 않을 때 판을 멈추고 기다리는 시간
  idle: 300000,       // 모두 손을 놓고 있으면 방을 쉬게 한다
  unseen: { any: 500, act: 900, showdown: 6000, winByFold: 3000 }, // 연결은 됐지만 보고 있는 화면이 없을 때 한 장면의 길이
  flood: 400,         // 한 사람이 10초 동안 보낼 수 있는 말의 수
  caps: { handStart: 3000, ante: 3000, deal: 8000, start: 7000, boss: 1500, turn: 6000, act: 6000, streetEnd: 4000, noBet: 2000, declare: 12000, showdown: 32000, winByFold: 14000, handEnd: 8000, refill: 5000 },
};

export const CLOSE = { idle: 4001, missing: 4004, full: 4009, replaced: 4010, left: 4011, flood: 4029 };

/* 이름: 앞뒤 빈칸과 화면을 깨뜨릴 수 있는 글자를 뺀다 */
export function cleanName(raw) {
  const s = String(raw ?? '').normalize('NFC').replace(/[\p{C}<>&"'`\\]/gu, '').replace(/\s+/g, ' ').trim();
  return [...s].slice(0, NAME_MAX).join('') || '손님';
}

const sleep = ms => new Promise(r => setTimeout(r, ms));

export class Table {
  /* saved: 지난번에 save로 넘긴 것. 없으면 새 방 */
  constructor({ mode = 'seven', saved = null, save = () => {}, rng = Math.random, timing = {}, onRest = () => {} }) {
    this.time = { ...TIMING, ...timing };
    this.mode = saved?.mode || mode; this.save = save; this.onRest = onRest;
    this.seats = ORDER.map(cast => ({ cast, person: null }));
    this.game = new Game({ mode: this.mode, ante: ANTE, rng, seats: ORDER.map(id => ({ name: CAST[id].name, chips: START, brain: { ...CAST[id].play, tilt: 0 } })) });
    this.people = new Map(); // 표(token) → 사람
    this.seq = 0; this.askNo = 0; this.asks = new Map(); this.gate = null; this.running = false; this.wakers = []; this.lastTouch = Date.now();
    this.hand = null;        // 판의 겉모습: { phase, turn, boss, bets, declares }
    this.fake = new Map();   // 진짜 카드 번호 → 가짜 번호
    this.ratio = [];
    if (saved) this.load(saved);
  }

  /* ---------- 저장 ---------- */
  load(s) {
    this.game.handNo = s.handNo || 0; this.game.first = s.first || 0;
    s.seats.forEach((x, i) => {
      if (!this.seats[i]) return;
      this.game.players[i].chips = x.chips;
      if (!x.token) return;
      const p = this.person(x.token, x.name); p.seat = i; p.seated = true; p.leftAt = x.leftAt || Date.now(); p.away = true;
      this.seats[i].person = p; this.people.set(p.token, p); this.game.players[i].name = p.name;
    });
  }
  snapshotForSave() {
    return { mode: this.mode, handNo: this.game.handNo, first: this.game.first, seats: this.seats.map((s, i) => ({ chips: this.game.players[i].chips, ...(s.person?.seated ? { token: s.person.token, name: s.person.name, leftAt: s.person.conn ? 0 : s.person.leftAt } : {}) })) };
  }

  /* ---------- 사람 ---------- */
  person(token, name) { return { token, name, seat: -1, seated: false, conn: null, visible: true, lag: false, acked: 0, misses: 0, away: false, quit: false, leftAt: 0, hits: 0, hitAt: 0 }; }
  connected() { return [...this.people.values()].filter(p => p.conn); }
  watching() { return this.connected().filter(p => p.visible && !p.lag); }
  uniqueName(name, token) {
    const used = new Set([...this.people.values()].filter(p => p.token !== token).map(p => p.name).concat(ORDER.map(id => CAST[id].name)));
    if (!used.has(name)) return name;
    for (let i = 2; ; i++) { const n = [...name].slice(0, NAME_MAX - String(i).length).join('') + i; if (!used.has(n)) return n; }
  }

  /* 들어온다. conn = { send(객체), close(코드, 까닭) }. 자리가 없으면 null */
  join(conn, { token, name }) {
    token = String(token || '').slice(0, 64);
    if (token.length < 8) { conn.close(CLOSE.missing, 'token'); return null; }
    let p = this.people.get(token);
    const back = !!p && !p.quit;
    if (back) {
      if (p.conn) { const old = p.conn; p.conn = null; old.close(CLOSE.replaced, 'replaced'); }
      name = cleanName(name); if (name !== p.name) p.name = this.uniqueName(name, token);
    } else {
      this.releaseExpired();
      const i = SIT_ORDER.find(k => !this.seats[k].person);
      if (i === undefined) { conn.close(CLOSE.full, 'full'); return null; }
      p = this.person(token, this.uniqueName(cleanName(name), token)); p.seat = i;
      this.seats[i].person = p; this.people.set(token, p);
    }
    Object.assign(p, { conn, visible: true, lag: false, misses: 0, leftAt: 0, quit: false });
    this.touch();
    this.setAway(p, false, true);
    const a = this.askOf(p); if (a) a.renew(this.time.turn);
    if (!this.running) this.settleSeats();
    this.sendSnap(p);
    this.tellSeats(p);
    for (const o of this.connected()) if (o !== p) o.conn.send({ t: 'note', text: back ? `${p.name}님이 돌아왔습니다` : `${p.name}님이 들어왔습니다${p.seated ? '' : '. 다음 판부터 앉습니다'}` });
    this.wakers.splice(0).forEach(f => f());
    this.run().catch(e => console.error(e));
    return p;
  }

  /* 연결이 끊겼다. 자리는 한동안 맡아 둔다 */
  drop(p, conn) {
    if (p.conn !== conn) return; // 이미 다른 연결로 바뀌었다
    p.conn = null; p.leftAt = Date.now();
    const a = this.askOf(p);
    if (a) a.shorten(this.time.gone);
    for (const o of this.connected()) o.conn.send({ t: 'note', text: `${p.name}님의 연결이 끊겼습니다` });
    this.tellSeats();
    this.checkGate();
  }

  /* 스스로 나간다. 남은 판은 AI가 이어서 둔다 */
  quit(p) {
    const conn = p.conn;
    p.conn = null; p.quit = true; p.leftAt = 1;
    this.game.players[p.seat].human = false;
    const a = this.askOf(p); if (a) a.end(null);
    for (const o of this.connected()) o.conn.send({ t: 'note', text: `${p.name}님이 나갔습니다` });
    if (!this.running || !p.seated) this.release(p);
    this.tellSeats();
    if (conn) conn.close(CLOSE.left, 'left');
    this.checkGate();
  }

  release(p) {
    const g = this.game.players[p.seat], cast = this.seats[p.seat].cast;
    this.seats[p.seat].person = null; if (this.people.get(p.token) === p) this.people.delete(p.token); // 나갔다가 바로 다시 들어온 사람은 새 자리에 있다
    if (!p.seated) return; // 앉기 전이면 AI가 하던 그대로 둔다
    Object.assign(g, { human: false, name: CAST[cast].name, chips: START, brain: { ...CAST[cast].play, tilt: 0 } });
  }
  releaseExpired() {
    if (this.running && this.hand) { // 판이 도는 동안에는 앉아 있던 자리를 비우지 않는다
      for (const p of [...this.people.values()]) if (!p.seated && !p.conn && Date.now() - p.leftAt > this.time.hold) this.release(p);
      return;
    }
    for (const p of [...this.people.values()]) if (p.quit || (!p.conn && Date.now() - p.leftAt > this.time.hold)) this.release(p);
  }

  /* 판과 판 사이: 떠난 자리를 비우고, 기다리던 사람을 앉힌다 */
  settleSeats() {
    this.hand = null;
    this.releaseExpired();
    for (const p of this.people.values()) if (!p.seated) {
      p.seated = true;
      Object.assign(this.game.players[p.seat], { name: p.name, chips: START, human: !p.away });
    }
  }

  setAway(p, away, quiet = false) {
    const was = p.away; p.away = away;
    if (p.seated) this.game.players[p.seat].human = !away && !p.quit;
    if (was !== away && !quiet) this.tellSeats();
  }
  touch() { this.lastTouch = Date.now(); }

  /* ---------- 화면에서 온 말 ---------- */
  message(p, m) {
    const now = Date.now();
    if (now - p.hitAt > 10000) { p.hitAt = now; p.hits = 0; }
    if (++p.hits > this.time.flood) { p.conn?.close(CLOSE.flood, 'flood'); return; }
    if (!m || typeof m !== 'object') return;
    switch (m.t) {
      case 'ack': if (m.n > p.acked && m.n <= this.seq) { p.acked = m.n; if (p.acked === this.seq) p.lag = false; this.checkGate(); } break;
      case 'act': {
        const a = this.asks.get(m.id);
        if (!a || a.p !== p) return;
        const v = this.valid(a, m.v);
        if (v === null) return;
        p.misses = 0; this.touch(); a.end(v);
        break;
      }
      case 'vis': p.visible = !!m.v; if (p.visible) { p.lag = false; this.touch(); } this.checkGate(); break;
      case 'sync': this.sendSnap(p); this.checkGate(); break;
      case 'back': p.misses = 0; this.touch(); this.setAway(p, false); break;
      case 'quit': this.quit(p); break;
      default: break;
    }
  }

  /* 고른 것이 규칙에 맞는지. 맞지 않으면 null */
  valid(a, v) {
    if (a.kind === 'bet') return a.d.legal.some(x => x.kind === v?.kind) ? { kind: v.kind } : null;
    if (a.kind === 'declare') return ['high', 'low', 'swing'].includes(v) ? v : null;
    if (!v || v.discard === v.open || !a.d.cards.includes(v.discard) || !a.d.cards.includes(v.open)) return null;
    return { discard: v.discard, open: v.open };
  }

  /* ---------- 보내기 ---------- */
  turnTo(p) { return s => (s - p.seat + SEATS) % SEATS; }
  known(p, owner) { return p.seated && p.seat === owner; }
  face(p, owner, id, up) { return up || this.known(p, owner) ? id : this.fake.get(id); }
  rotate(p, arr) { return Array.from({ length: SEATS }, (_, i) => arr[(i + p.seat) % SEATS]); }

  /* 누구에게나 보이는 숫자들 */
  state(p) {
    const g = this.game;
    return { handNo: g.handNo, street: g.street, pot: g.pot, curBet: g.curBet, p: this.rotate(p, g.players).map(x => [x.chips, !!x.inHand, !!x.folded, !!x.allIn]) };
  }
  seatList(p) {
    return this.rotate(p, this.seats.map((s, i) => ({ s, i }))).map(({ s, i }) => {
      const q = s.person;
      return { cast: s.cast, name: q?.seated ? q.name : CAST[s.cast].name, human: !!q?.seated && !q.quit, away: !!q?.seated && (q.away || !q.conn), next: q && !q.seated ? q.name : '', chips: this.game.players[i].chips };
    });
  }
  tellSeats(except = null) { for (const p of this.connected()) if (p !== except) p.conn.send({ t: 'seats', seats: this.seatList(p) }); }

  sendSnap(p) {
    const g = this.game, h = this.hand, r = this.turnTo(p);
    p.acked = this.seq; p.lag = false;
    const m = { t: 'snap', n: this.seq, mode: this.mode, ante: ANTE, start: START, seated: p.seated, seats: this.seatList(p), st: this.state(p), hand: null };
    if (h) {
      m.hand = {
        phase: h.phase, turn: h.turn < 0 ? -1 : r(h.turn), boss: h.boss < 0 ? -1 : r(h.boss), bets: this.rotate(p, h.bets), declares: this.rotate(p, h.declares),
        hid: this.rotate(p, g.players).map(x => (x.folded ? [] : x.cards.filter(c => !c.up).map(c => this.face(p, x.seat, c.id, h.shown)))),
        open: this.rotate(p, g.players).map(x => (x.folded ? [] : x.cards.filter(c => c.up).map(c => c.id))),
      };
    }
    p.conn.send(m);
    for (const a of this.asks.values()) { // 고르는 중이던 것을 다시 묻는다
      const ms = a.until - Date.now();
      p.conn.send({ t: 'clock', seat: r(a.seat), ms });
      if (a.p === p) p.conn.send({ t: 'ask', id: a.id, kind: a.kind, d: a.d, ms });
    }
  }

  /* 일어난 일을 받는 사람의 눈에 맞게 바꾼다 */
  dress(p, type, d) {
    const r = this.turnTo(p), byId = {};
    const keyed = o => Object.fromEntries(Object.entries(o).map(([k, v]) => [r(+k), v]));
    switch (type) {
      case 'handStart': return { handNo: d.handNo, first: r(d.first) };
      case 'ante': return { pot: d.pot, ante: d.ante };
      case 'deal': return { street: d.street, cards: d.cards.map(c => ({ seat: r(c.seat), id: this.face(p, c.seat, c.id, c.up), up: c.up })), react: d.react.map(x => ({ ...x, seat: r(x.seat) })) };
      case 'start': return { picks: d.picks.map(k => ({ seat: r(k.seat), discard: this.face(p, k.seat, k.discard, false), open: k.open, was: this.face(p, k.seat, k.open, false) })) };
      case 'boss': return { seat: r(d.seat), street: d.street };
      case 'turn': return { seat: r(d.seat), ai: d.ai, think: d.think, tell: d.tell, stare: d.stare };
      case 'act': return { seat: r(d.seat), kind: d.kind, cost: d.cost, allIn: d.allIn, raised: d.raised, roundBet: d.roundBet, pot: d.pot, chips: d.chips, street: d.street, line: d.line };
      case 'streetEnd': return { street: d.street, pot: d.pot };
      case 'declare': return { declares: d.declares.map(x => ({ seat: r(x.seat), pick: x.pick })) };
      case 'refill': return { seats: d.seats.map(r) };
      case 'showdown': case 'winByFold': case 'handEnd': {
        const open = d.shown.length > 0; // 모두 다이한 판에서는 이긴 사람의 패를 알리지 않는다
        for (const s of d.shown) for (const c of this.game.players[s].cards) if (!c.up && !this.known(p, s)) byId[this.fake.get(c.id)] = c.id;
        const evals = m => (open && m ? [...m].filter(([s]) => d.shown.includes(s)).map(([s, e]) => [r(s), e]) : []);
        return {
          reveal: type === 'showdown' ? byId : {}, reason: d.reason, pot: d.pot, hi: evals(d.hi), lo: evals(d.lo), pay: keyed(d.pay), net: keyed(d.net), winners: d.winners.map(r), shown: d.shown.map(r), declares: keyed(d.declares),
          pots: d.pots.map(x => ({ amount: x.amount, note: x.note, shares: x.shares.map(s => ({ ...s, idx: r(s.idx) })) })),
        };
      }
      default: return {};
    }
  }

  /* 모두에게 알리고, 보고 있는 화면들이 연출을 마칠 때까지 기다린다 */
  async tell(type, d) {
    const n = ++this.seq;
    for (const p of this.connected()) p.conn.send({ t: 'ev', n, type, d: this.dress(p, type, d), st: this.state(p) });
    if (!this.connected().length) await this.someone();
    const here = this.watching().length;
    if (!here) { await sleep(this.connected().length ? this.time.unseen[type] ?? this.time.unseen.any : 0); return; }
    await new Promise(res => {
      const done = () => { clearTimeout(t); this.gate = null; res(); };
      const t = setTimeout(() => { for (const p of this.watching()) if (p.acked < n) p.lag = true; done(); }, this.time.caps[type] || 5000);
      this.gate = () => { if (this.watching().every(p => p.acked >= n)) done(); };
      this.gate();
    });
  }
  checkGate() { if (this.gate) this.gate(); }
  /* 누군가 이어질 때까지 (너무 오래 걸리면 그냥 진행해서 판을 마친다) */
  someone() {
    if (this.connected().length) return Promise.resolve();
    if (this.gaveUp) return Promise.resolve();
    return new Promise(res => { const t = setTimeout(() => { this.gaveUp = true; res(); }, this.time.empty); this.wakers.push(() => { clearTimeout(t); res(); }); });
  }

  /* ---------- 고르기와 제한 시간 ---------- */
  askOf(p) { for (const a of this.asks.values()) if (a.p === p) return a; return null; }

  /* 사람 대신 고른다 */
  substitute(seat, kind, d) {
    const x = this.game.players[seat];
    if (kind === 'start') return AI.chooseStart(d.cards, this.mode, x.brain);
    if (kind === 'declare') return AI.decideDeclare(this.game.aiCtx(x), x.brain).pick;
    return { kind: AI.decide({ ...this.game.aiCtx(x), legal: d.legal }, x.brain).kind };
  }

  choose(seat, kind, d) {
    const p = this.seats[seat].person;
    if (!p || p.away || p.quit) return Promise.resolve(this.substitute(seat, kind, d));
    return new Promise(res => {
      const ms = p.conn ? this.time.turn : this.time.gone;
      const a = { id: ++this.askNo, p, seat, kind, d, until: Date.now() + ms };
      const expire = () => {
        p.misses++;
        const gone = !p.conn;
        if (gone || p.misses >= 2) this.setAway(p, true);
        if (p.conn) p.conn.send({ t: 'askEnd', id: a.id });
        // 시간이 지나면: 낼 돈이 없으면 체크, 있으면 다이. 자리를 비운 사람과 카드 고르기, 선언은 AI가 대신한다
        a.end(gone || kind !== 'bet' ? null : { kind: d.legal.some(x => x.kind === 'check') ? 'check' : 'die' });
      };
      let t = setTimeout(expire, ms);
      a.shorten = left => { if (a.until - Date.now() > left) { clearTimeout(t); a.until = Date.now() + left; t = setTimeout(expire, left); } };
      a.renew = left => { clearTimeout(t); a.until = Date.now() + left; t = setTimeout(expire, left); };
      a.end = v => { if (!this.asks.delete(a.id)) return; clearTimeout(t); res(v ?? this.substitute(seat, kind, d)); };
      this.asks.set(a.id, a);
      for (const o of this.connected()) o.conn.send({ t: 'clock', seat: this.turnTo(o)(seat), ms });
      if (p.conn) p.conn.send({ t: 'ask', id: a.id, kind, d: kind === 'bet' ? { legal: d.legal, toCall: d.toCall, pot: d.pot, street: d.street } : { cards: d.cards }, ms });
    });
  }

  /* ---------- 판의 진행 ---------- */
  /* 엔진이 알리는 일을 겉모습으로 바꿔 내보낸다 */
  async on(type, d) {
    const g = this.game, h = this.hand, isAI = s => !this.seats[s].person?.seated;
    switch (type) {
      case 'handStart':
        this.hand = { phase: 'deal', turn: -1, boss: -1, bets: Array(SEATS).fill(0), declares: Array(SEATS).fill(null), shown: false };
        this.fake.clear(); this.ratio = [];
        break;
      case 'deal': {
        h.phase = 'deal'; h.turn = -1;
        for (const c of d.cards) this.fake.set(c.id, 100 + this.fake.size);
        const react = [];
        if (d.street > 3) for (const x of g.alive()) {
          if (!isAI(x.seat)) continue;
          const ctx = g.aiCtx(x), ratio = AI.estimate(ctx, 70).win * (ctx.opps.length + 1), was = this.ratio[x.seat]; this.ratio[x.seat] = ratio;
          if (was === undefined) continue;
          const c = cardReaction(this.seats[x.seat].cast, ratio - was);
          if (c) react.push({ seat: x.seat, steps: c.steps, line: c.say && lineOf(this.seats[x.seat].cast, c.say) });
        }
        d = { ...d, react };
        break;
      }
      case 'boss': h.boss = d.seat; break;
      case 'turn': {
        h.phase = 'bet'; h.turn = d.seat;
        const ai = !this.seats[d.seat].person?.seated; // 자리를 비운 사람 대신 두는 AI는 버릇을 보이지 않는다
        const f = ai && d.mind ? feelingOf(d.mind) : null, cast = this.seats[d.seat].cast;
        d = { seat: d.seat, ai: !!d.mind, think: d.mind ? thinkTime(d) : 0, tell: f ? tellFor(cast, f) : null, stare: f ? tellFor(cast, f) : null };
        break;
      }
      case 'act': {
        h.turn = -1; h.bets[d.seat] = d.roundBet;
        const cast = this.seats[d.seat].cast, key = isAI(d.seat) && d.cost > 0 ? actKey(cast, d, d.mind || {}) : null;
        d = { ...d, line: key && lineOf(cast, key) };
        break;
      }
      case 'streetEnd': h.turn = -1; h.phase = 'deal'; h.bets.fill(0); break;
      case 'declare': h.phase = 'declare'; for (const x of d.declares) h.declares[x.seat] = x.pick; break;
      case 'showdown': h.phase = 'show'; h.shown = true; h.bets.fill(0); break;
      case 'winByFold': h.phase = 'show'; h.bets.fill(0); break;
      case 'handEnd':
        for (const x of g.players) if (isAI(x.seat)) { const net = d.net[x.seat] || 0; x.brain.tilt = clamp((x.brain.tilt || 0) + (net < -ANTE * 40 ? 0.3 : net > 0 ? -0.2 : -0.04), 0, 1); }
        break;
      default: break;
    }
    await this.tell(type, d);
  }

  async run() {
    if (this.running) return;
    this.running = true; this.gaveUp = false;
    let errors = 0;
    const io = { on: (type, d) => this.on(type, d), choose: (s, kind, d) => this.choose(s, kind, d) };
    try {
      while (this.connected().length) {
        if (Date.now() - this.lastTouch > this.time.idle) { for (const p of this.connected()) { const c = p.conn; p.conn = null; p.leftAt = Date.now(); c.close(CLOSE.idle, 'idle'); } break; }
        this.settleSeats();
        this.tellSeats();
        const poor = this.game.players.filter(x => (this.seats[x.seat].person ? x.chips <= 0 : x.chips < ANTE * 2)).map(x => x.seat);
        if (poor.length) { for (const s of poor) this.game.players[s].chips = START; await this.tell('refill', { seats: poor }); }
        await this.save(this.snapshotForSave());
        this.gaveUp = false;
        const before = this.game.players.map(x => x.chips);
        try { await this.game.playHand(io); errors = 0; } catch (e) { // 판이 깨지면 낸 돈을 돌려주고 새 판을 연다
          console.error(e);
          this.game.players.forEach((x, i) => { x.chips = before[i]; });
          for (const a of [...this.asks.values()]) a.end(null);
          if (++errors >= 3) { for (const p of this.connected()) { const c = p.conn; p.conn = null; p.leftAt = Date.now(); c.close(CLOSE.idle, 'error'); } break; }
        }
      }
    } finally {
      this.running = false; this.hand = null;
      this.settleSeats();
      await this.save(this.snapshotForSave());
      this.onRest();
    }
  }
}
