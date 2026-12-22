/* 방의 테이블 하나: 자리, 판의 진행, 제한 시간, 누구에게 무엇을 보여 줄지.
   Cloudflare에 기대지 않으므로 Node에서도 그대로 시험한다 (tests/room.mjs).

   서버가 보내는 것
     snap   지금 테이블의 모습 전부 (들어올 때, 다시 이어질 때)
     ev     일어난 일 하나 { n, type, d, st }. 화면은 연출을 마치고 ack로 답한다
     ask    네가 고를 차례 { id, kind, d, ms }       askEnd  물음이 끝남 (시간이 지났거나, 물을 까닭이 없어짐)
              kind: start 처음 카드, bet 베팅, declare 선언, more 칩이 떨어졌는데 계속할지, alone 상대가 없는데 AI를 부를지
     clock  누가 얼마 동안 고르는 중인지 { seat, ms }
     seats  앉은 사람이 바뀜                          note    짧은 알림      pong  ping의 답
   화면이 보내는 것: ack, act, vis, sync, back, quit, ping (한동안 조용할 때 연결이 살아 있는지 묻는다)

   자리 번호는 보내기 전에 받는 사람이 0번이 되도록 돌린다.
   남의 덮은 카드는 진짜 번호 대신 100부터 시작하는 가짜 번호로 보내고, 승부 때에만 알려 준다.

   칩은 판이 끝날 때마다 사람마다의 주머니(purse)에 적어, 다른 방에서도 다음 접속에서도 이어진다.
   그래서 끊기거나 나간 사람의 칩은 AI가 대신 걸지 않는다: 그 판은 체크나 다이로 마치고 다음 판부터 쉰다. */
import { Game, newHabit } from '../../js/engine.js';
import { CAST } from '../../js/cast.js';
import { lineOf } from '../../js/lines.js';
import * as AI from '../../js/ai.js';
import { tellFor, feelingOf, cardReaction, actKey } from '../../js/tells.js';
import { clamp, shuffle } from '../../js/util.js';

export const MIN_SEATS = 2, MAX_SEATS = 6; // 넉 장으로 시작하면 한 사람이 여덟 장을 쓰므로 52장으로는 여섯 명까지
export const ANTE = 100;
export const START = ANTE * 200;
const CAST_IDS = ['sodam', 'baek', 'han', 'eunha', 'jay', 'seo'];
const NAME_MAX = 10;

/* 시간(밀리초). 시험에서는 줄여서 쓴다 */
export const TIMING = {
  turn: 25000,        // 한 번 고르는 제한 시간
  gone: 8000,         // 연결이 끊긴 사람의 차례는 이만큼만 기다린다
  hold: 180000,       // 연결이 끊긴 사람의 자리를 맡아 두는 시간
  empty: 45000,       // 아무도 연결되어 있지 않을 때 판을 멈추고 기다리는 시간
  idle: 300000,       // 모두 손을 놓고 있으면 방을 쉬게 한다
  unseen: { any: 300, act: 450, showdown: 5000, winByFold: 2500 }, // 연결은 됐지만 보고 있는 화면이 없을 때 한 장면의 길이
  flood: 400,         // 한 사람이 10초 동안 보낼 수 있는 말의 수
  caps: { handStart: 3000, ante: 3000, deal: 8000, start: 7000, boss: 1500, act: 6000, streetEnd: 4000, noBet: 2000, declare: 12000, showdown: 32000, winByFold: 14000, handEnd: 8000, out: 6000, broke: 3000, refill: 5000, enter: 5000, pause: 2000 },
};

export const CLOSE = { idle: 4001, broke: 4002, missing: 4004, slow: 4008, full: 4009, replaced: 4010, left: 4011, flood: 4029 };

/* 방을 만들 때 고르는 것. 빠졌거나 엉뚱한 값은 기본(세븐 포커, 여섯 명, 넉 장)으로 둔다 */
export function cleanRules(o) {
  const size = Number(o?.size);
  return { mode: o?.mode === 'hilo' ? 'hilo' : 'seven', size: Number.isInteger(size) && size >= MIN_SEATS && size <= MAX_SEATS ? size : MAX_SEATS, cards: Number(o?.cards) === 3 ? 3 : 4 };
}

/* 이름: 앞뒤 빈칸과 화면을 깨뜨릴 수 있는 글자를 뺀다 */
export function cleanName(raw) {
  const s = String(raw ?? '').normalize('NFC').replace(/[\p{C}<>&"'`\\]/gu, '').replace(/\s+/g, ' ').trim();
  return [...s].slice(0, NAME_MAX).join('') || '손님';
}

/* 자리를 채우는 차례: 사람끼리 떨어져 앉게 한 칸씩 건너뛴다 (여섯 자리면 0 3 1 4 2 5) */
export function sitOrder(n) {
  const half = Math.ceil(n / 2), out = [];
  for (let i = 0; i < half; i++) { out.push(i); if (i + half < n) out.push(i + half); }
  return out;
}

const sleep = ms => new Promise(r => setTimeout(r, ms));

export class Table {
  /* saved: 지난번에 save로 넘긴 것. 없으면 rules대로 새 방을 연다.
     purse(token, chips): 그 사람의 칩을 주머니에 적는다.  start: 시작 칩 (시험에서는 줄여서 쓴다) */
  constructor({ mode, size, cards, saved = null, save = () => {}, purse = () => {}, rng = Math.random, timing = {}, start = START, onRest = () => {} } = {}) {
    this.time = { ...TIMING, ...timing };
    const rules = saved ? cleanRules({ mode: saved.mode, size: saved.seats.length, cards: saved.cards }) : cleanRules({ mode, size, cards });
    this.mode = rules.mode; this.size = rules.size; this.cards = rules.cards; this.start = saved?.start || start;
    this.save = save; this.purse = purse; this.onRest = onRest;
    const cast = saved ? saved.seats.map((s, i) => s.cast || CAST_IDS[i]) : shuffle(CAST_IDS.slice(), rng).slice(0, this.size);
    this.seats = cast.map(id => ({ cast: id, person: null, out: false })); // out: 칩이 떨어져 AI가 떠난 빈자리
    this.game = new Game({ mode: this.mode, ante: ANTE, rng, startCards: this.cards, seats: cast.map(id => ({ name: CAST[id].name, chips: this.start, brain: { ...CAST[id].play, tilt: 0 } })) });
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
      this.game.players[i].chips = x.chips; this.seats[i].out = !!x.out;
      if (!x.token) return;
      const p = this.person(x.token, x.name); p.seat = i; p.seated = true; p.leftAt = x.leftAt || Date.now(); p.away = true;
      this.seats[i].person = p; this.people.set(p.token, p); this.game.players[i].name = p.name;
    });
  }
  snapshotForSave() {
    return {
      mode: this.mode, cards: this.cards, start: this.start, handNo: this.game.handNo, first: this.game.first,
      seats: this.seats.map((s, i) => ({ cast: s.cast, chips: this.game.players[i].chips, out: s.out, ...(s.person?.seated ? { token: s.person.token, name: s.person.name, leftAt: s.person.conn ? 0 : s.person.leftAt } : {}) })),
    };
  }

  /* ---------- 사람 ---------- */
  /* bring: 들고 온 칩. 판과 판 사이에 자리 앞에 놓고 나면 null */
  person(token, name) { return { token, name, seat: -1, seated: false, bring: null, conn: null, visible: true, lag: false, acked: 0, misses: 0, away: false, quit: false, leftAt: 0, hits: 0, hitAt: 0 }; }
  connected() { return [...this.people.values()].filter(p => p.conn); }
  watching() { return this.connected().filter(p => p.visible && !p.lag); }
  uniqueName(name, token) {
    const used = new Set([...this.people.values()].filter(p => p.token !== token).map(p => p.name).concat(CAST_IDS.map(id => CAST[id].name)));
    if (!used.has(name)) return name;
    for (let i = 2; ; i++) { const n = [...name].slice(0, NAME_MAX - String(i).length).join('') + i; if (!used.has(n)) return n; }
  }

  /* 이 사람이 앉을 자리가 있는지 */
  hasSeat(token) { if (this.people.has(token)) return true; this.releaseExpired(); return this.seats.some(s => !s.person); }

  /* 들어온다. conn = { send(객체), close(코드, 까닭) }. 자리가 없으면 null.
     chips: 주머니에 있던 칩 (처음이면 null).  same: 그 칩이 이 방에서 이어지던 것이면 참
     auto: 사람은 한동안 아무것도 만지지 않았는데 화면이 저절로 다시 이은 것이면 참. 사람이 돌아온 것으로 치지 않는다.
           그러지 않으면 켜 둔 채 떠난 창 하나가 방을 끝없이 깨워 둔다 */
  join(conn, { token, name, chips = null, same = false, auto = false }) {
    token = String(token || '').slice(0, 64);
    if (token.length < 8) { conn.close(CLOSE.missing, 'token'); return null; }
    let p = this.people.get(token);
    const back = !!p; // 나간 사람도 치던 판이 끝나기 전에 돌아오면 그 자리에 그대로 앉는다
    if (back) {
      if (p.conn) { const old = p.conn; p.conn = null; old.close(CLOSE.replaced, 'replaced'); }
      name = cleanName(name); if (name !== p.name) p.name = this.uniqueName(name, token);
      if (chips != null && !same) p.bring = chips; // 자리를 맡아 둔 사이 다른 방에서 쳤다
    } else {
      this.releaseExpired();
      const free = sitOrder(this.size).filter(k => !this.seats[k].person), i = free.find(k => this.seats[k].out) ?? free[0]; // 빈자리부터, 없으면 AI 대신
      if (i === undefined) { conn.close(CLOSE.full, 'full'); return null; }
      p = this.person(token, this.uniqueName(cleanName(name), token)); p.seat = i; p.bring = chips ?? this.start;
      this.seats[i].person = p; this.people.set(token, p);
    }
    Object.assign(p, { conn, visible: true, lag: false, misses: auto ? p.misses : 0, leftAt: 0, quit: false });
    if (!auto) this.touch();
    this.setAway(p, p.misses >= 2, true);
    const a = this.askOf(p); if (a) a.renew(auto);
    if (!this.running) this.settleSeats();
    this.sendSnap(p);
    this.tellSeats(p);
    for (const o of this.connected()) if (o !== p) o.conn.send({ t: 'note', text: back ? `${p.name}님이 돌아왔습니다` : `${p.name}님이 들어왔습니다${p.seated ? '' : '. 다음 판부터 앉습니다'}` });
    for (const x of [...this.asks.values()]) if (x.kind === 'alone' && x.p !== p) x.end(null, true); // 상대가 생겼으니 AI를 부를지 묻던 것을 거둔다
    this.wake();
    this.run().catch(e => console.error(e));
    return p;
  }

  /* 연결이 끊겼다. 자리는 한동안 맡아 둔다 */
  drop(p, conn) {
    if (p.conn !== conn) return; // 이미 다른 연결로 바뀌었다
    p.conn = null; p.leftAt = Date.now();
    this.keepChips(p); this.syncHuman(p);
    const a = this.askOf(p);
    if (a) a.shorten(this.time.gone);
    for (const o of this.connected()) o.conn.send({ t: 'note', text: `${p.name}님의 연결이 끊겼습니다` });
    this.tellSeats();
    this.checkGate(); this.wake();
  }

  /* 나간다. 도는 판은 칩을 더 걸지 않고 마친다 */
  quit(p, code = CLOSE.left, why = 'left') {
    const conn = p.conn;
    p.conn = null; p.quit = true; p.leftAt = 1;
    this.keepChips(p); this.syncHuman(p);
    const a = this.askOf(p); if (a) a.end(null);
    for (const o of this.connected()) o.conn.send({ t: 'note', text: `${p.name}님이 나갔습니다` });
    if (!this.running || !p.seated) this.release(p);
    this.tellSeats();
    if (conn) conn.close(code, why);
    this.checkGate(); this.wake();
  }

  release(p) {
    const g = this.game.players[p.seat], s = this.seats[p.seat];
    s.person = null; this.people.delete(p.token);
    if (!p.seated) return; // 앉기 전이면 AI가 하던 그대로 둔다
    s.out = g.chips <= 0;  // 칩을 다 잃고 떠난 자리는 비워 두고, 그렇지 않으면 AI가 새 칩으로 앉는다
    Object.assign(g, { human: false, name: CAST[s.cast].name, chips: s.out ? 0 : this.start, brain: { ...CAST[s.cast].play, tilt: 0 }, habit: newHabit() });
  }
  releaseExpired() {
    if (this.running && this.hand) { // 판이 도는 동안에는 앉아 있던 자리를 비우지 않는다
      for (const p of [...this.people.values()]) if (!p.seated && !p.conn && Date.now() - p.leftAt > this.time.hold) this.release(p);
      return;
    }
    for (const s of this.seats) { const p = s.person; if (p && (p.quit || (!p.conn && Date.now() - p.leftAt > this.time.hold))) this.release(p); }
  }

  /* 판과 판 사이: 떠난 자리를 비우고, 기다리던 사람을 앉히고, 들고 온 칩을 놓는다 */
  settleSeats() {
    this.hand = null;
    this.releaseExpired();
    for (const p of this.people.values()) {
      const x = this.game.players[p.seat];
      if (!p.seated) { p.seated = true; this.seats[p.seat].out = false; Object.assign(x, { name: p.name, habit: newHabit() }); } // 앞사람의 버릇은 잊는다
      if (p.bring != null) { x.chips = p.bring > 0 ? p.bring : this.start; p.bring = null; } // 지난번에 다 잃고 갔으면 새 칩으로
      this.syncHuman(p);
    }
  }

  /* 엔진이 누구에게 물을지. 보고는 있지만 손을 놓은 사람은 AI가 두고, 끊겼거나 나간 사람은 choose가 칩을 지킨다 */
  syncHuman(p) { if (p.seated) this.game.players[p.seat].human = !(p.away && p.conn); }
  setAway(p, away, quiet = false) {
    const was = p.away; p.away = away;
    this.syncHuman(p);
    if (was !== away && !quiet) this.tellSeats();
  }
  /* 지금 앞에 놓인 칩을 주머니에 적는다 */
  keepChips(p) { if (p.seated && p.bring == null) this.purse(p.token, this.game.players[p.seat].chips); }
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
      case 'back': p.misses = 0; this.touch(); this.setAway(p, false); this.wake(); break;
      case 'quit': this.quit(p); break;
      case 'ping': p.conn?.send({ t: 'pong' }); break;
      default: break;
    }
  }

  /* 고른 것이 규칙에 맞는지. 맞지 않으면 null */
  valid(a, v) {
    if (a.kind === 'more' || a.kind === 'alone') return v === true ? true : null;
    if (a.kind === 'bet') return a.d.legal.some(x => x.kind === v?.kind) ? { kind: v.kind } : null;
    if (a.kind === 'declare') return ['high', 'low', 'swing'].includes(v) ? v : null;
    if (!v || !a.d.cards.includes(v.open)) return null;
    if (this.cards === 3) return { discard: null, open: v.open };
    return v.discard === v.open || !a.d.cards.includes(v.discard) ? null : { discard: v.discard, open: v.open };
  }

  /* ---------- 보내기 ---------- */
  turnTo(p) { return s => (s - p.seat + this.size) % this.size; }
  known(p, owner) { return p.seated && p.seat === owner; }
  face(p, owner, id, up) { return id == null ? null : up || this.known(p, owner) ? id : this.fake.get(id); }
  rotate(p, arr) { return Array.from({ length: this.size }, (_, i) => arr[(i + p.seat) % this.size]); }

  /* 누구에게나 보이는 숫자들 */
  state(p) {
    const g = this.game;
    return { handNo: g.handNo, street: g.street, pot: g.pot, curBet: g.curBet, p: this.rotate(p, g.players).map(x => [x.chips, !!x.inHand, !!x.folded, !!x.allIn]) };
  }
  seatList(p) {
    return this.rotate(p, this.seats.map((s, i) => ({ s, i }))).map(({ s, i }) => {
      const q = s.person;
      return { cast: s.cast, name: q?.seated ? q.name : CAST[s.cast].name, human: !!q?.seated && !q.quit, away: !!q?.seated && (q.away || !q.conn), out: s.out, next: q && !q.seated ? q.name : '', chips: this.game.players[i].chips };
    });
  }
  tellSeats(except = null) { for (const p of this.connected()) if (p !== except) p.conn.send({ t: 'seats', seats: this.seatList(p) }); }

  sendSnap(p) {
    const g = this.game, h = this.hand, r = this.turnTo(p);
    p.acked = this.seq; p.lag = false;
    const m = { t: 'snap', n: this.seq, mode: this.mode, cards: this.cards, ante: ANTE, start: this.start, bring: p.bring, seated: p.seated, seats: this.seatList(p), st: this.state(p), hand: null };
    if (h) {
      m.hand = {
        phase: h.phase, turn: h.turn < 0 ? -1 : r(h.turn), boss: h.boss < 0 ? -1 : r(h.boss), bets: this.rotate(p, h.bets), declares: this.rotate(p, h.declares),
        hid: this.rotate(p, g.players).map(x => (x.folded || !x.inHand ? [] : x.cards.filter(c => !c.up).map(c => this.face(p, x.seat, c.id, h.shown)))),
        open: this.rotate(p, g.players).map(x => (x.folded || !x.inHand ? [] : x.cards.filter(c => c.up).map(c => c.id))),
      };
    }
    p.conn.send(m);
    for (const a of this.asks.values()) this.sendAsk(a, p); // 고르는 중이던 것을 다시 묻는다
  }
  /* 고를 사람에게는 물음을, 모두에게는 남은 시간을 보낸다 */
  sendAsk(a, to) {
    const ms = a.until - Date.now();
    if (ms <= this.time.turn) to.conn.send({ t: 'clock', seat: this.turnTo(to)(a.seat), ms });
    if (a.p !== to) return;
    const d = a.kind === 'bet' ? { legal: a.d.legal, toCall: a.d.toCall, pot: a.d.pot, street: a.d.street } : a.d;
    to.conn.send({ t: 'ask', id: a.id, kind: a.kind, d, ms });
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
      case 'turn': return { seat: r(d.seat), ai: d.ai, tell: d.tell };
      case 'act': return { seat: r(d.seat), kind: d.kind, cost: d.cost, allIn: d.allIn, raised: d.raised, roundBet: d.roundBet, pot: d.pot, chips: d.chips, street: d.street, line: d.line };
      case 'streetEnd': return { street: d.street, pot: d.pot };
      case 'declare': return { declares: d.declares.map(x => ({ seat: r(x.seat), pick: x.pick })) };
      case 'out': case 'broke': case 'refill': case 'enter': return { seats: d.seats.map(r), line: d.line && { ...d.line, seat: r(d.line.seat) } };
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

  /* 모두에게 알리고, 보고 있는 화면들이 연출을 마칠 때까지 기다린다. hold가 거짓이면 알리기만 하고 곧바로 넘어간다 */
  async tell(type, d, hold = true) {
    const n = ++this.seq;
    for (const p of this.connected()) p.conn.send({ t: 'ev', n, type, d: this.dress(p, type, d), st: this.state(p) });
    if (!hold) return;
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
  /* 무언가 달라질 때까지 (들어옴, 돌아옴, 나감, 끊김). 오래 걸리면 거짓 */
  change(ms) { return new Promise(res => { const t = setTimeout(() => res(false), Math.max(0, ms)); this.wakers.push(() => { clearTimeout(t); res(true); }); }); }
  wake() { this.wakers.splice(0).forEach(f => f()); }
  /* 누군가 이어질 때까지 (너무 오래 걸리면 그냥 진행해서 판을 마친다) */
  async someone() {
    const end = Date.now() + this.time.empty;
    while (!this.connected().length && !this.gaveUp) if (!(await this.change(end - Date.now()))) this.gaveUp = true;
  }

  /* ---------- 고르기와 제한 시간 ---------- */
  askOf(p) { for (const a of this.asks.values()) if (a.p === p) return a; return null; }

  /* 한 사람에게 묻는다. 시간이 지나거나 그사이 나가면 null */
  ask(p, kind, d, ms) {
    return new Promise(res => {
      const a = { id: ++this.askNo, p, seat: p.seat, kind, d, until: 0 }, full = Math.max(ms, this.time.turn), last = Date.now() + full + this.time.turn;
      let t = 0;
      const set = left => { clearTimeout(t); a.until = Date.now() + left; t = setTimeout(() => a.end(null, true), left); };
      a.shorten = left => { if (a.until - Date.now() > left) set(left); };
      a.renew = auto => set(auto ? Math.max(1, Math.min(full, last - Date.now())) : full); // 끊겼다 돌아오면 처음부터 다시 센다. 저절로 이어지기만 되풀이하면 한 차례만큼만 늘려 준다
      a.end = (v, tellHim = false) => { if (!this.asks.delete(a.id)) return; clearTimeout(t); if (tellHim && p.conn) p.conn.send({ t: 'askEnd', id: a.id, kind }); res(v); };
      this.asks.set(a.id, a); set(ms);
      for (const o of this.connected()) this.sendAsk(a, o);
    });
  }

  /* 손을 놓은 사람 대신 AI가 고른다 */
  substitute(seat, kind, d) {
    const x = this.game.players[seat];
    if (kind === 'start') return AI.chooseStart(d.cards, this.mode, x.brain);
    if (kind === 'declare') return AI.decideDeclare(this.game.aiCtx(x), x.brain).pick;
    return { kind: AI.decide({ ...this.game.aiCtx(x), legal: d.legal }, x.brain).kind };
  }
  /* 시간이 지났거나, 끊겼거나, 나간 사람: 칩을 더 걸지 않는다. 낼 돈이 없으면 체크, 있으면 다이 */
  pass(seat, kind, d) { return kind === 'bet' ? { kind: d.legal.some(x => x.kind === 'check') ? 'check' : 'die' } : this.substitute(seat, kind, d); }

  async choose(seat, kind, d) {
    const p = this.seats[seat].person;
    if (!p || (p.away && p.conn)) return this.substitute(seat, kind, d);
    if (p.quit || p.away) return this.pass(seat, kind, d);
    const v = await this.ask(p, kind, d, p.conn ? this.time.turn : this.time.gone);
    if (v !== null) return v;
    if (!p.quit) { if (p.conn) p.misses++; if (!p.conn || p.misses >= 2) this.setAway(p, true); } // 끊겨서 못 고른 것은 세지 않는다
    return this.pass(seat, kind, d);
  }

  /* ---------- 판의 진행 ---------- */
  /* 엔진이 알리는 일을 겉모습으로 바꿔 내보낸다 */
  async on(type, d) {
    const g = this.game, h = this.hand, isAI = s => !this.seats[s].person?.seated;
    switch (type) {
      case 'handStart':
        this.hand = { phase: 'deal', turn: -1, boss: -1, bets: Array(this.size).fill(0), declares: Array(this.size).fill(null), shown: false };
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
      case 'turn': { // 물음이나 행동이 곧바로 뒤따르므로 화면을 기다리지 않는다
        h.phase = 'bet'; h.turn = d.seat;
        const f = isAI(d.seat) && d.mind ? feelingOf(d.mind) : null; // 자리를 비운 사람 대신 두는 AI는 버릇을 보이지 않는다
        return this.tell(type, { seat: d.seat, ai: !!d.mind, tell: f ? tellFor(this.seats[d.seat].cast, f) : null }, false);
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
        for (const p of this.people.values()) this.keepChips(p);
        break;
      default: break;
    }
    await this.tell(type, d);
  }

  /* 자리들에 생긴 일을 알린다. AI 한 명이 한마디 한다 */
  seatNews(type, seats, key = null) {
    const s = key && seats[0], text = key && lineOf(this.seats[s].cast, key);
    return this.tell(type, { seats, line: text && { seat: s, text } });
  }

  /* 칩이 떨어진 AI는 아웃된다. 자리는 비고, 새로 오는 사람이 먼저 앉는다 */
  async knockOut() {
    const seats = this.game.players.filter(x => !this.seats[x.seat].person && !this.seats[x.seat].out && x.chips <= 0).map(x => x.seat);
    if (!seats.length) return;
    for (const i of seats) this.seats[i].out = true;
    await this.seatNews('out', seats, 'out');
    this.tellSeats();
  }

  /* 칩이 떨어진 사람에게 새 칩으로 계속할지 묻는다. 답이 없으면 자리에서 일어난 것으로 본다 */
  async askMore() {
    const broke = this.connected().filter(p => p.seated && this.game.players[p.seat].chips <= 0);
    if (!broke.length) return;
    await this.tell('broke', { seats: broke.map(p => p.seat) });
    const others = this.connected().some(p => !p.away && !broke.includes(p)); // 기다리는 사람이 없으면 넉넉히 준다
    const seats = [];
    await Promise.all(broke.map(async p => {
      if (!p.conn || p.quit) return;
      const v = await this.ask(p, 'more', { chips: this.start }, others ? this.time.turn : this.time.idle);
      if (p.quit) return;
      if (v) { this.game.players[p.seat].chips = this.start; this.keepChips(p); this.setAway(p, false); seats.push(p.seat); } else if (p.conn) this.quit(p, CLOSE.broke, 'broke'); // 끊긴 사람은 돌아오면 다시 묻는다
    }));
    if (seats.length) await this.tell('refill', { seats });
  }

  /* 다음 판을 칠 사람이 모였는지. 아니면 무언가 달라지기를 기다렸다가 거짓을 돌려준다 */
  async ready() {
    const left = () => this.lastTouch + this.time.idle - Date.now() + 5, here = this.connected();
    if (!here.length) return false;
    if (here.every(p => p.away)) { await this.tell('pause', {}); if (this.connected().every(p => p.away)) await this.change(left()); return false; } // 모두 손을 놓았으면 AI끼리 돌리지 않고 멈춘다
    for (const x of this.game.players) { const p = this.seats[x.seat].person; x.rest = !!p && (!p.conn || (p.away && !p.visible)); }
    if (this.game.players.filter(x => x.chips > 0 && !x.rest).length >= 2) return true;
    // 혼자 남았다: 모두 이겼거나, 다른 사람이 끊겨 있다
    const p = here.find(q => !q.away), waiting = [...this.people.values()].filter(q => q !== p).map(q => q.name);
    if (await this.ask(p, 'alone', { waiting }, left())) await this.callAI(p);
    return false;
  }

  /* 혼자 남은 p가 새 상대를 부른다: 빈자리에 AI가 새 칩으로 앉는다. 빈자리가 없으면 자리만 지키던 사람들의 자리를 내준다 (그들의 칩은 주머니에 있다) */
  async callAI(p) {
    let seats = this.seats.map((s, i) => i).filter(i => this.seats[i].out && !this.seats[i].person);
    if (!seats.length) for (const q of [...this.people.values()]) if (q !== p) {
      if (q.conn) this.quit(q, CLOSE.idle, 'idle');
      if (this.seats[q.seat].person === q) this.release(q);
      seats.push(q.seat);
    }
    for (const i of seats) { const x = this.game.players[i]; this.seats[i].out = false; x.chips = this.start; x.brain.tilt = 0; x.habit = newHabit(); }
    this.tellSeats();
    if (seats.length) await this.seatNews('enter', seats, 'back');
  }

  /* 모두 내보낸다 */
  closeAll(why) { for (const p of this.connected()) { const c = p.conn; p.conn = null; p.leftAt = Date.now(); c.close(CLOSE.idle, why); } }

  async run() {
    if (this.running) return;
    this.running = true; this.gaveUp = false;
    let errors = 0;
    const io = { on: (type, d) => this.on(type, d), choose: (s, kind, d) => this.choose(s, kind, d) };
    try {
      while (this.connected().length) {
        if (Date.now() - this.lastTouch > this.time.idle) { this.closeAll('idle'); break; }
        this.settleSeats();
        this.tellSeats();
        await this.knockOut();
        await this.askMore();
        this.settleSeats(); // 묻는 사이에 들어오거나 나간 사람
        if (!(await this.ready())) continue;
        await this.save(this.snapshotForSave());
        this.gaveUp = false;
        const before = this.game.players.map(x => x.chips);
        try { await this.game.playHand(io); errors = 0; } catch (e) { // 판이 깨지면 낸 돈을 돌려주고 새 판을 연다
          console.error(e);
          this.game.players.forEach((x, i) => { x.chips = before[i]; });
          for (const a of [...this.asks.values()]) a.end(null);
          for (const p of this.people.values()) this.keepChips(p);
          if (++errors >= 3) { this.closeAll('error'); break; }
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
