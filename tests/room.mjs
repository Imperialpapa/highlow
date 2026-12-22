/* 함께하는 방 시험 (화면과 Cloudflare 없이): node tests/room.mjs
   부분마다 프로세스를 나누어 한꺼번에 돌린다. 하나만 돌리려면 이름을 붙인다: node tests/room.mjs broke */
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { Table, START, ANTE, cleanName, cleanRules, sitOrder, CLOSE } from '../server/src/table.js';

let fails = 0;
const ok = (cond, msg) => { if (!cond) { fails++; console.log('  ✗ ' + msg); } };
const sleep = ms => new Promise(r => setTimeout(r, ms));
const FAST = { turn: 60, gone: 25, hold: 80, empty: 30, idle: 60000, flood: Infinity, unseen: { any: 0 } };
const until = async (f, ms = 8000, what = '') => { const t = Date.now(); while (!f()) { if (Date.now() - t > ms) { ok(false, '기다리다 지침: ' + what); return false; } await sleep(2); } return true; };

/* 워커의 칩 주머니(Purse)와 같은 규칙: 마지막에 들어간 방만 적을 수 있다 */
class Bank {
  constructor() { this.all = new Map(); }
  open(token, room) { const p = this.all.get(token); this.all.set(token, { chips: p?.chips ?? null, room }); return { chips: p?.chips ?? null, same: p?.room === room }; }
  put(token, room, chips) { const p = this.all.get(token); if (p?.room === room) p.chips = chips; }
  chips(g) { return this.all.get(g.token)?.chips ?? null; }
}
const makeTable = (o = {}, bank = new Bank()) => {
  const t = new Table({ ...o, timing: { ...FAST, ...o.timing }, purse: (token, chips) => bank.put(token, t, chips) });
  t.bank = bank;
  return t;
};

/* 흉내 낸 손님. 받은 것을 모두 적어 두고, 물으면 곧바로 고른다 */
class Guest {
  constructor(table, name, { token = 'token-' + name + '-0000', answer = true, ack = true } = {}) { Object.assign(this, { table, name, token, answer, ack, log: [], closed: null, seats: null, bad: [] }); }
  join(table = this.table) {
    this.table = table; this.closed = null;
    const conn = this.conn = { send: m => this.got(JSON.parse(JSON.stringify(m))), close: code => { if (this.conn === conn) { this.closed = code; this.me = null; } } };
    this.me = table.join(conn, { token: this.token, name: this.name, ...table.bank.open(this.token, table) });
    return this;
  }
  say(m) { const p = this.me; if (p) setImmediate(() => p.conn && this.table.message(p, m)); else setTimeout(() => this.me && this.table.message(this.me, m), 0); }
  cut() { const p = this.me, c = this.conn; this.me = null; this.table.drop(p, c); }
  got(m) {
    this.log.push(m);
    if (m.t === 'snap') { this.seats = m.seats; this.snap = m; if (m.hand) this.check(m); this.seated = m.seated; }
    if (m.t === 'seats') this.seats = m.seats;
    if (m.t === 'ev') { this.watch(m); if (this.ack) this.say({ t: 'ack', n: m.n }); if (m.type === 'pause' && this.answer) this.say({ t: 'back' }); } // 컴퓨터가 바빠 답이 늦었을 뿐이다
    if (m.t === 'ask' && this.answer) { const v = this.pick(m); if (v !== undefined) this.say({ t: 'act', id: m.id, v }); }
  }
  pick(m) {
    if (m.kind === 'more' || m.kind === 'alone') return true;
    if (m.kind === 'start') return { discard: m.d.cards.length > 3 ? m.d.cards[0] : null, open: m.d.cards[1] };
    if (m.kind === 'declare') return ['high', 'low', 'swing'][Math.floor(Math.random() * 3)];
    const L = m.d.legal, r = Math.random();
    return { kind: (r < 0.08 && L.find(a => a.kind === 'die')) ? 'die' : r < 0.25 ? L[L.length - 1].kind : (L.find(a => a.kind === 'check') || L.find(a => a.kind === 'call')).kind };
  }
  /* 남의 덮은 카드를 알 수 있는 것이 섞여 오지 않는지 본다 */
  watch({ type, d }) {
    const text = JSON.stringify(d);
    if (/"(mind|plan|eq|ratio|strength|brain|token|legal)"/.test(text)) this.bad.push(type + '에 속마음이나 표가 섞임: ' + text.slice(0, 160));
    if (type === 'deal') for (const c of d.cards) if (!c.up && c.seat !== 0 && c.id < 100) this.bad.push('남의 덮은 카드가 보임');
    if (type === 'start') for (const k of d.picks) if (k.seat !== 0 && k.discard !== null && k.discard < 100) this.bad.push('남이 버린 카드가 보임');
    if (type === 'winByFold' && (d.hi.length || d.lo.length || Object.keys(d.reveal).length)) this.bad.push('모두 다이한 판에서 패가 보임');
    if (type === 'handEnd' && d.reason === 'fold' && d.hi.length) this.bad.push('판이 끝날 때 이긴 패가 보임');
  }
  check(m) { m.hand.hid.forEach((list, s) => { if ((s !== 0 || !m.seated) && m.hand.phase !== 'show' && list.some(id => id < 100)) this.bad.push('다시 들어올 때 남의 카드가 보임'); }); }
  evs(type) { return this.log.filter(m => m.t === 'ev' && m.type === type); }
  count(type) { return this.evs(type).length; }
  asked(kind) { return this.log.filter(m => m.t === 'ask' && m.kind === kind).length; }
  get chips() { return this.table.game.players[this.me.seat].chips; }
}
const checkFolds = m => (m.kind === 'bet' ? { kind: m.d.legal[0].kind } : Guest.prototype.pick(m)); // 돈을 걸지 않는 사람 (첫 선택지는 체크 아니면 다이)
const allIn = m => (m.kind === 'bet' ? { kind: m.d.legal.at(-1).kind } : Guest.prototype.pick(m));     // 늘 가장 크게 거는 사람
const stops = async (t, ...gs) => { for (const g of gs) if (g.me?.conn) g.cut(); await until(() => !t.running, 8000, '모두 나가면 멈춤'); };

/* 여섯 명이 함께 치는 긴 흐름 */
async function together(mode) {
  // 여섯 명이 차례로 들어와 함께 친다
  const t = makeTable({ mode }), all = [];
  const a = new Guest(t, '준영').join(); all.push(a);
  ok(a.seated === true, '빈 방의 첫 사람은 바로 앉는다');
  await until(() => a.count('deal') >= 2, 8000, '첫 판의 카드');
  const b = new Guest(t, '준영', { token: 'other-token-1' }).join(); all.push(b);
  ok(b.seated === false, '판이 도는 중에 들어오면 다음 판부터 앉는다');
  ok(b.snap.hand && b.snap.hand.hid.flat().length > 0, '들어오면 지금 판이 보인다');
  ok(a.seats.some(s => s.next === '준영2'), '같은 이름에는 숫자가 붙는다: ' + JSON.stringify(a.seats.map(s => s.next)));
  await until(() => b.log.some(m => m.t === 'ask'), 8000, '다음 판에 앉기');
  for (const n of ['하나', '두리', '세찬', '네모']) all.push(new Guest(t, n).join());
  const seventh = new Guest(t, '일곱').join();
  ok(seventh.closed === CLOSE.full && !t.hasSeat(seventh.token) && t.hasSeat(a.token), '일곱째는 자리가 없다: ' + seventh.closed);
  await until(() => all.every(g => g.seats && g.seats.every(s => s.human)), 8000, '여섯 명이 모두 앉기');
  const h0 = t.game.handNo;
  await until(() => t.game.handNo > h0 + 60, 60000, '예순 판');
  for (const g of all) { ok(!g.bad.length, `${mode} ${g.name}: ${[...new Set(g.bad)].slice(0, 3).join(' / ')}`); ok(g.closed === null, g.name + ' 연결이 닫힘 ' + g.closed); }
  ok(new Set(all.map(g => g.me.seat)).size === 6, '자리가 겹치지 않는다');
  ok(a.count('showdown') > 5, '승부까지 간 판이 있다: ' + a.count('showdown'));
  // 사람마다 자기가 0번으로 보인다
  for (const g of all) ok(g.seats[0].name === g.me.name, '내 자리가 0번: ' + g.seats[0].name);

  // 나가면 AI가 이어받고, 빈자리에 새 사람이 들어온다
  all[2].say({ t: 'quit' }); await sleep(5);
  ok(all[2].closed === CLOSE.left, '나가기');
  await until(() => t.seats.filter(s => s.person).length === 5, 8000, '자리 비우기');
  const late = new Guest(t, '늦깎이').join();
  ok(late.closed === null, '빈자리에 다시 들어온다'); all[2] = late;

  // 끊겼다 돌아오면 같은 자리와 칩
  const c = all[3], seat = c.me.seat; c.cut();
  ok(t.seats[seat].person?.name === '두리', '끊겨도 자리를 맡아 둔다');
  await sleep(10); c.join();
  ok(c.me.seat === seat && c.seated === true, '돌아오면 같은 자리');
  ok(c.snap.hand === null || c.snap.hand.hid[0].every(id => id < 100), '돌아오면 내 카드가 보인다');
  // 오래 끊기면 자리를 내준다
  const d = all[4], dp = d.me; d.cut();
  await until(() => !t.seats.some(s => s.person === dp), 8000, '오래 끊긴 자리 비우기');

  // 두 번 잇달아 고르지 않으면 AI가 대신 두고, 손을 대면 돌아온다
  const e = all[5]; e.answer = false;
  await until(() => e.seats[0].away, 15000, '자리 비움');
  ok(e.log.some(m => m.t === 'askEnd'), '시간이 지나면 알려 준다');
  e.answer = true; e.say({ t: 'back' });
  await until(() => !e.seats[0].away, 3000, '자리로 돌아오기');

  // 규칙에 없는 선택은 받지 않는다
  const f = all[0]; f.pick = m => { f.say({ t: 'act', id: m.id, v: { kind: 'steal', discard: 1, open: 1 } }); f.say({ t: 'act', id: m.id + 1, v: 'x' }); return Guest.prototype.pick(m); };
  const h1 = t.game.handNo; await until(() => t.game.handNo > h1 + 3, 20000, '엉뚱한 선택에도 진행');

  // 답이 없는 화면 하나가 판을 세우지 못한다
  b.ack = false; const cap = t.time.caps; t.time.caps = Object.fromEntries(Object.keys(cap).map(k => [k, 20]));
  const h2 = t.game.handNo; await until(() => t.game.handNo > h2 + 2, 20000, '답이 없는 화면이 있어도 진행'); t.time.caps = cap;

  // 모두 나가면 멈추고, 저장한 것으로 다시 열면 자리와 칩이 그대로
  const shows = a.count('showdown'), folds = a.count('winByFold');
  t.time.hold = 60000; let saved = null; t.save = s => { saved = JSON.parse(JSON.stringify(s)); };
  await stops(t, ...all);
  ok(saved && saved.seats.filter(s => s.token).length >= 4, '멈출 때 저장한다');
  const t2 = makeTable({ saved, timing: { hold: 60000 } }), who = saved.seats.findIndex(s => s.token === a.token);
  a.log = []; a.join(t2);
  ok(t2.mode === mode && a.me.seat === who && Math.abs(t2.game.players[who].chips - saved.seats[who].chips) <= 100, '다시 열어도 자리와 칩이 그대로');
  await stops(t2, a);
  console.log(`  ${mode}: ${t.game.handNo}판, 승부 ${shows}, 모두 다이 ${folds}`);
}

/* 인원 2–6, 처음 받는 카드 3장과 4장 */
async function shapes() {
  ok(cleanName('  <b>준영</b>​ ') === 'b준영/b', '이름에서 꺾쇠와 안 보이는 글자를 뺀다: ' + cleanName('  <b>준영</b>​ '));
  ok(cleanName('') === '손님' && [...cleanName('가나다라마바사아자차카타')].length === 10, '빈 이름과 긴 이름');
  const R = o => JSON.stringify(Object.values(cleanRules(o)));
  ok(R() === '["seven",6,4]' && R({ mode: 'hilo', size: 3, cards: 3 }) === '["hilo",3,3]' && R({ mode: 'x', size: 7, cards: 5 }) === '["seven",6,4]' && R({ size: 1 }) === '["seven",6,4]' && R({ size: '2', cards: '3' }) === '["seven",2,3]' && R({ size: 2.5 }) === '["seven",6,4]', '방 규칙의 기본값: ' + R({ size: 2.5 }));
  ok([2, 3, 4, 5, 6].map(n => sitOrder(n).join('')).join(' ') === '01 021 0213 03142 031425', '앉는 차례: ' + [2, 3, 4, 5, 6].map(n => sitOrder(n).join('')).join(' '));

  await Promise.all(['seven', 'hilo'].flatMap(mode => [2, 3, 4, 5, 6].flatMap(size => [3, 4].map(async cards => {
    const id = `${mode} ${size}명 ${cards}장`, t = makeTable({ mode, size, cards, timing: { turn: 1000 } });
    const gs = Array.from({ length: size > 3 ? 2 : 1 }, (_, i) => new Guest(t, '손' + i, { token: `shape-${i}-token` }).join());
    const g = gs[0];
    ok(g.snap.seats.length === size && g.snap.cards === cards, id + ': 방의 모습 ' + g.snap.seats.length + '/' + g.snap.cards);
    await until(() => t.game.handNo > 12, 40000, id + ' 열두 판');
    for (const x of gs) ok(!x.bad.length && x.closed === null, `${id}: ${x.bad[0] || '닫힘 ' + x.closed}`);
    const first = g.log.findIndex(m => m.t === 'ev' && m.type === 'deal'), deal = g.log[first].d, start = g.evs('start')[0].d, in0 = new Set(deal.cards.map(c => c.seat)).size;
    ok(deal.cards.length === in0 * cards && deal.cards.every(c => !c.up), `${id}: 처음 카드 ${deal.cards.length}장, ${in0}명`);
    ok(start.picks.every(k => (cards === 3) === (k.discard === null)), id + ': 버린 카드 ' + JSON.stringify(start.picks[0]));
    const ask = g.log.find(m => m.t === 'ask' && m.kind === 'start');
    ok(ask.d.cards.length === cards, id + ': 물음의 카드 수 ' + ask.d.cards.length);
    const by = {}; let show = null; // 승부까지 간 판에서는 모두 일곱 장
    for (const m of g.log) if (m.t === 'ev') { if (m.type === 'handStart') for (const k in by) delete by[k]; if (m.type === 'deal') for (const c of m.d.cards) by[c.seat] = (by[c.seat] || 0) + 1; if (m.type === 'showdown') show = m.d.shown.map(s => by[s] - (cards - 3)); }
    ok(show === null || show.every(n => n === 7), `${id}: 승부 때 카드 수 ${show}`);
    await stops(t, ...gs);
  }))));

  // 석 장으로 시작하는 방에서는 버릴 카드를 받지 않고, 넉 장이면 꼭 받는다
  for (const cards of [3, 4]) {
    const t = makeTable({ cards }), a = { kind: 'start', d: { cards: [1, 2, 3, 4].slice(0, cards) } };
    ok(JSON.stringify(t.valid(a, { discard: 1, open: 2 })) === (cards === 3 ? '{"discard":null,"open":2}' : '{"discard":1,"open":2}'), cards + '장: 고른 것 ' + JSON.stringify(t.valid(a, { discard: 1, open: 2 })));
    ok((t.valid(a, { open: 2 }) === null) === (cards === 4) && t.valid(a, { discard: 2, open: 2 })?.discard === (cards === 3 ? null : undefined) && t.valid(a, { discard: 1, open: 9 }) === null, cards + '장: 잘못 고른 것');
  }

  // 예전에 저장한 방(여섯 자리, 넉 장)도 그대로 열린다
  const old = { mode: 'hilo', handNo: 7, first: 2, seats: ['sodam', 'baek', 'han', 'eunha', 'jay', 'seo'].map((cast, i) => ({ cast, chips: 15000 + i, ...(i === 3 ? { token: 'token-옛사람-0000', name: '옛사람', leftAt: Date.now() } : {}) })) };
  const t = makeTable({ saved: old }), g = new Guest(t, '옛사람').join();
  ok(t.size === 6 && t.cards === 4 && t.start === START && g.me.seat === 3 && g.chips === 15003, `예전 방: ${t.size}명 ${t.cards}장, ${g.me.seat}번 자리, ${g.chips}`);
  await until(() => t.game.handNo > 9, 8000, '예전 방의 진행'); await stops(t, g);
  console.log('  인원과 처음 카드: 스무 가지');
}

/* 칩이 떨어졌을 때 */
async function broke() {
  const total = t => t.game.players.reduce((a, p) => a + p.chips, 0) + t.game.pot;
  // 칩이 새거나 생기지 않는다: 새 칩을 받은 만큼만 는다. AI는 0이 되면 아웃되어 돌아오지 않는다
  for (const mode of ['seven', 'hilo']) {
    const t = makeTable({ mode, start: 3000 }), tell = t.tell.bind(t), on = t.on.bind(t); let had = 6 * 3000, outs = 0, enters = 0;
    t.on = async (type, d) => { if (type === 'handEnd' && t.game.handNo > 60 && !enters) { const me = t.game.players[g.me.seat]; for (const p of t.game.players) if (p !== me) { me.chips += p.chips; p.chips = 0; } } return on(type, d); }; // 예순 판이 지나면 내가 모두 딴 것으로 한다
    t.tell = (type, d, hold) => {
      if (type === 'refill' || type === 'enter') { had += 3000 * d.seats.length; if (type === 'enter') enters += d.seats.length; }
      if (type === 'out') { outs += d.seats.length; for (const s of d.seats) ok(t.game.players[s].chips === 0 && t.seats[s].out, '아웃된 자리의 칩 ' + t.game.players[s].chips); }
      if (type === 'handStart') { ok(total(t) === had, `${mode}: 칩이 ${had}에서 ${total(t)}로 바뀜`); had = total(t); for (const s of t.seats) if (s.out) ok(!t.game.players[t.seats.indexOf(s)].inHand, '아웃된 자리에 카드가 간다'); }
      return tell(type, d, hold);
    };
    const g = new Guest(t, '혼자').join();
    await until(() => t.game.handNo > 80 && enters > 0, 40000, '여든 판과 새 상대');
    ok(!g.bad.length, '혼자 있는 방: ' + g.bad[0]);
    ok(outs >= 5 && enters >= 5 && g.count('out') > 0 && g.asked('alone') > 0, `${mode}: AI 아웃 ${outs}, 새 상대를 부를지 물음 ${g.asked('alone')}`);
    const line = g.evs('out').find(m => m.d.line); ok(line && line.d.line.text.length > 3 && line.d.seats.includes(line.d.line.seat), '떠나는 AI의 한마디');
    console.log(`  ${mode}: ${t.game.handNo}판에 AI 아웃 ${outs}, 새로 온 AI ${enters}, 내가 새 칩을 받은 횟수 ${g.count('refill')}`);
    await stops(t, g);
  }

  // 칩이 떨어진 사람에게 물어본다: 계속하면 새 칩
  const bust = async (t, g) => { await until(() => !t.hand || t.hand.phase === 'show', 8000, '판의 끝'); };
  {
    const t = makeTable({ size: 3 }), a = new Guest(t, '갑').join(), b = new Guest(t, '을').join(); a.pick = b.pick = checkFolds;
    await until(() => b.seated !== false || t.seats.every(s => s.person?.seated || !s.person), 8000, '둘이 앉기'); await until(() => t.people.size === 2 && [...t.people.values()].every(p => p.seated), 8000, '둘 다 앉기');
    let asked = null; b.pick = m => { if (m.kind === 'more') { asked = m; return true; } return checkFolds(m); };
    const zero = async g => { const end = t.on.bind(t); await new Promise(res => { t.on = async (type, d) => { if (type === 'handEnd') { t.game.players[g.me.seat].chips = 0; t.on = end; res(); } return end(type, d); }; }); };
    await zero(b);
    await until(() => asked, 8000, '계속할지 물음');
    ok(asked.d.chips === START && a.log.some(m => m.t === 'clock' && m.seat === (b.me.seat - a.me.seat + 3) % 3), '남들에게도 누가 고르는 중인지 보인다');
    await until(() => a.count('refill') > 0, 8000, '새 칩');
    const got = b.evs('refill')[0].st.p[0][0]; ok(a.count('broke') === 1 && got === START, `새 칩으로 계속: ${got}`);
    ok(t.bank.chips(b) > START / 2, '새 칩이 주머니에도 적힌다: ' + t.bank.chips(b)); // 그사이 몇 판이 지나 참가비가 나갔을 수 있다

    // 그만하면 자리가 비고, 다음 사람이 그 자리에 앉는다
    b.pick = m => { if (m.kind === 'more') { b.say({ t: 'quit' }); return undefined; } return checkFolds(m); };
    const seat = b.me.seat; await zero(b);
    await until(() => b.closed === CLOSE.left, 8000, '그만하기');
    await until(() => t.seats[seat].out && !t.seats[seat].person, 8000, '떠난 자리는 빈다');
    ok(t.game.players[seat].chips === 0, '빈자리의 칩 ' + t.game.players[seat].chips);
    const c = new Guest(t, '병').join(); ok(c.me.seat === seat, `새로 온 사람은 AI 자리보다 빈자리에 먼저 앉는다: ${c.me.seat} (빈자리 ${seat})`); c.pick = checkFolds;
    await until(() => t.game.players[seat].chips >= START - ANTE * 2 && !t.seats[seat].out, 8000, '빈자리에 앉기');

    // 답이 없으면 자리에서 일어난 것으로 본다
    c.pick = m => (m.kind === 'more' ? undefined : checkFolds(m)); await zero(c);
    await until(() => c.closed === CLOSE.broke, 8000, '답이 없음'); ok(t.bank.chips(c) === 0, '주머니도 비었다: ' + t.bank.chips(c));
    c.pick = checkFolds; c.join(); await until(() => c.me && t.game.players[c.me.seat].name === '병' && c.chips >= START - ANTE * 2, 8000, '빈 주머니로 다시 오면 새 칩');
    // 끊긴 사이에 칩이 떨어졌으면 돌아왔을 때 묻는다
    t.time.hold = 60000; let late = 0; await zero(c); c.cut(); c.pick = m => { if (m.kind === 'more') { late++; return true; } return checkFolds(m); };
    const h = t.game.handNo; await until(() => t.game.handNo > h + 2, 8000, '끊긴 사람 없이 진행'); ok(!t.game.players[t.people.get(c.token).seat].inHand, '칩이 없는 사람은 카드를 받지 않는다');
    c.join(); await until(() => late === 1, 8000, '돌아온 뒤의 물음'); await until(() => c.chips >= START - ANTE * 2, 8000, '돌아온 뒤 새 칩');
    await stops(t, a, c);
  }

  // 혼자 남으면 AI를 부를지 묻고, 그사이 누가 들어오면 물음을 거두고 함께 친다
  {
    const t = makeTable({ size: 2 }), a = new Guest(t, '갑').join(); a.pick = checkFolds;
    t.seats.forEach((s, i) => { if (!s.person) t.game.players[i].chips = 0; });
    let asked = 0; a.pick = m => { if (m.kind === 'alone') { asked++; return undefined; } return checkFolds(m); };
    const kill = t.on.bind(t); t.on = async (type, d) => { if (type === 'handEnd') t.game.players[1 - a.me.seat].chips = 0; return kill(type, d); };
    await until(() => asked === 1, 8000, 'AI를 부를지 물음'); t.on = kill;
    const h = t.game.handNo; await sleep(40); ok(t.game.handNo === h, '혼자서는 판을 돌리지 않는다');
    const b = new Guest(t, '을').join(); b.pick = checkFolds;
    await until(() => t.game.handNo > h + 1, 8000, '들어온 사람과 진행'); ok(a.log.some(m => m.t === 'askEnd' && m.kind === 'alone'), '묻던 것을 거둔다');
    ok(t.seats.every(s => s.person?.seated && !s.out), '둘이 마주 앉는다');
    // 상대의 연결이 끊기면 그 판은 다이하고, 다음 판부터는 혼자 남아 다시 묻는다. 부르면 AI가 그 자리에 앉는다
    t.time.hold = 60000; const bp = b.me; b.cut(); await until(() => asked === 2, 8000, '상대가 끊기면 물음');
    const m = a.log.findLast(x => x.t === 'ask' && x.kind === 'alone'); ok(m.d.waiting[0] === '을', '누구를 기다리는지 알려 준다: ' + JSON.stringify(m.d));
    const keep = t.bank.chips(b); a.say({ t: 'act', id: m.id, v: true });
    await until(() => a.count('enter') === 1 && !t.seats[bp.seat].person, 8000, '새 상대'); ok(t.bank.chips(b) === keep && keep > 0, '자리를 내준 사람의 칩은 주머니에 있다: ' + keep);
    const h2 = t.game.handNo; await until(() => t.game.handNo > h2 + 1, 8000, '새 상대와 진행');
    b.join(); await until(() => b.me && t.people.get(b.token)?.seated, 8000, '돌아온 사람은 AI 자리에 앉는다'); ok(Math.abs(b.chips - keep) <= ANTE * 2, `칩도 그대로: ${keep} → ${b.chips}`);
    await stops(t, a, b);
  }

  // 모두 손을 놓으면 AI끼리 돌리지 않고 멈춘다. 누가 돌아오면 이어진다
  {
    const t = makeTable({ size: 4 }), a = new Guest(t, '갑', { answer: false }).join();
    await until(() => a.count('pause') > 0, 8000, '멈춤'); const h = t.game.handNo; await sleep(60); ok(t.game.handNo === h && a.seats[0].away, '모두 자리를 비우면 판이 멈춘다');
    a.answer = true; a.say({ t: 'back' }); await until(() => t.game.handNo > h + 1, 8000, '돌아오면 이어진다');
    t.time.idle = 100; a.answer = false; await until(() => a.closed === CLOSE.idle, 8000, '오래 비우면 방을 쉬게 한다'); await until(() => !t.running, 8000, '방이 멈춤');
  }
  console.log('  칩이 떨어진 사람과 AI, 혼자 남은 사람');
}

/* 칩이 다음 접속으로 이어지는지 */
async function purse() {
  const bank = new Bank(), room = o => makeTable({ size: 4, ...o }, bank);
  // 다른 방으로 옮겨도 칩이 그대로다
  const t1 = room({ mode: 'seven' }), g = new Guest(t1, '나그네').join();
  await until(() => t1.game.handNo > 6, 20000, '여섯 판');
  g.say({ t: 'quit' }); await until(() => !t1.running, 8000, '방이 멈춤');
  const kept = bank.chips(g); ok(kept !== null && !t1.people.size, '나가면 칩이 주머니에 남는다: ' + kept);
  const t2 = room({ mode: 'hilo', size: 6, cards: 3 }); g.join(t2);
  ok(g.chips === (kept || START) || g.chips === (kept || START) - ANTE, `다른 방에서 이어 쓴다: ${kept} → ${g.chips}`);
  // 치던 판이 있는 방에 들어가 기다릴 때도, 앉는 순간 그 칩이 놓인다
  const t3 = room({ mode: 'seven' }), h = new Guest(t3, '주인').join(); await until(() => h.count('deal') >= 1, 8000, '주인의 판');
  await stops(t2, g); const mine = bank.chips(g); g.join(t3);
  ok(g.seated === false && g.snap.bring === (mine ?? START), `기다리는 동안 가져온 칩을 알려 준다: ${g.snap.bring} (${mine})`);
  const on3 = t3.on.bind(t3); let sat = null; t3.on = (type, d) => { if (type === 'handStart' && sat === null && t3.people.get(g.token)?.seated) sat = t3.game.players[g.me.seat].chips; return on3(type, d); };
  await until(() => sat !== null, 8000, '앉기'); ok(sat === (mine || START), `앉을 때의 칩: ${sat} (${mine})`);

  // 두 방에 걸쳐 있으면 나중 방만 칩을 적는다. 먼저 방에 돌아오면 나중 방의 칩을 들고 온다
  const twin = new Guest(t3, '나그네', { token: g.token }), t4 = room({ mode: 'seven' }); twin.join(t4);
  await until(() => t4.game.handNo > 4, 20000, '나중 방의 판'); await stops(t4, twin); const now = bank.chips(g);
  const n3 = t3.game.handNo; await until(() => t3.game.handNo > n3 + 3, 20000, '먼저 방의 판'); ok(bank.chips(g) === now, `먼저 방은 칩을 덮어쓰지 못한다: ${now} → ${bank.chips(g)}`);
  g.cut(); g.join(t3); sat = null; await until(() => sat !== null, 8000, '먼저 방에 다시 앉기'); ok(sat === (now || START), `나중 방에서 쓰던 칩을 들고 온다: ${sat} (${now})`);
  await stops(t3, g, h);

  // 끊기거나 나간 사람의 칩은 더 걸리지 않고, 자리를 맡아 두는 동안 쉰다
  for (const how of ['cut', 'quit']) for (let k = 0; k < 12; k++) {
    const t = makeTable({ mode: k % 2 ? 'hilo' : 'seven', size: 4, timing: { hold: 60000 } }), a = new Guest(t, '남은이').join(), b = new Guest(t, '떠난이').join(); a.pick = checkFolds;
    await until(() => t.people.size === 2 && [...t.people.values()].every(p => p.seated), 8000, '둘이 앉기');
    const n = t.game.handNo; let bet = null; const seat = b.me.seat;
    b.pick = m => { if (m.kind === 'bet' && t.game.handNo > n && m.d.street >= 4 + (k % 4)) { bet = t.game.players[seat].total; if (how === 'cut') setImmediate(() => b.me && b.cut()); else b.say({ t: 'quit' }); return undefined; } return m.kind === 'bet' ? { kind: (m.d.legal.find(x => x.kind === 'check') || m.d.legal.find(x => x.kind === 'call')).kind } : Guest.prototype.pick(m); };
    let end = null, next = null; const on = t.on.bind(t), x = t.game.players[seat], st = t.seats[seat];
    t.on = (type, d) => { if (type === 'handEnd' && bet !== null && !end) end = { total: x.total, chips: x.chips, hand: t.game.handNo }; else if (end && !next && type === 'handStart') next = { person: !!st.person, out: st.out, chips: x.chips, habit: x.habit.n }; return on(type, d); };
    await until(() => end, 20000, '떠난 판의 끝'); if (!end) break;
    ok(end.total === bet, `${how}: 떠난 뒤에 칩이 더 걸렸다 ${bet} → ${end.total}`);
    await until(() => t.game.handNo > end.hand + 2, 8000, '다음 판들');
    ok(bank.chips(b) === null && t.bank.chips(b) === end.chips, `${how}: 주머니의 칩 ${t.bank.chips(b)} (${end.chips})`);
    if (how === 'cut') { ok(t.game.players[seat].chips === end.chips && !t.game.players[seat].inHand, `끊긴 동안 쉰다: ${end.chips} → ${t.game.players[seat].chips}`); b.pick = checkFolds; b.join(); ok(b.me.seat === seat && b.chips === end.chips, '돌아오면 그 자리, 그 칩'); await until(() => t.game.players[seat].inHand, 8000, '돌아오면 다시 친다'); }
    else ok(!next.person && next.out === (end.chips === 0) && next.chips === (next.out ? 0 : START) && next.habit === 8, '나간 자리는 바로 다음 판부터 AI가 새 칩으로 잇는다: ' + JSON.stringify({ end, next }));
    await stops(t, a, b);
  }

  // 나갔다가 치던 판이 끝나기 전에 돌아오면 그 자리에 그대로 앉는다
  {
    const t = makeTable({ size: 2, timing: { hold: 60000 } }), a = new Guest(t, '갑').join(), b = new Guest(t, '을').join();
    await until(() => [...t.people.values()].every(p => p.seated) && t.people.size === 2, 8000, '둘이 앉기');
    let back = false; const seat = b.me.seat; a.pick = m => { if (m.kind === 'bet' && !back && b.me) { back = true; b.pick = Guest.prototype.pick; b.table.quit(b.me); b.join(); ok(b.me?.seat === seat && b.closed === null, '곧바로 돌아온 사람의 자리 ' + b.me?.seat); } return Guest.prototype.pick(m); };
    await until(() => back, 8000, '나갔다 돌아오기'); const n = t.game.handNo; await until(() => t.game.handNo > n + 2, 8000, '돌아온 뒤의 진행'); ok(t.people.size === 2, '사람 수 ' + t.people.size);
    await stops(t, a, b);
  }
  console.log('  칩 이어 쓰기');
}

/* 켜 둔 채 떠난 창이 방을 붙들지 않는지. 화면의 진짜 연결 코드(js/room.js)와 진짜 시간표를 쓰고, 이 프로세스의 시계만 100배 빨리 돌린다.
   deaf: 조용할 때 묻는 말(ping)의 답이 오지 않는 경우. 화면은 끊긴 줄 알고 45초마다 다시 잇는다 */
async function forgotten() {
  const X = 100, now = performance.now.bind(performance), later = setTimeout, every = setInterval, t0 = Date.now(), nothing = () => {};
  performance.now = () => now() * X; Date.now = () => Math.round(t0 + now() * X);
  Object.assign(globalThis, { setTimeout: (f, ms) => later(f, ms / X), setInterval: (f, ms) => every(f, ms / X), location: { hostname: '127.0.0.1', search: '' }, document: { hidden: false, addEventListener: nothing, removeEventListener: nothing }, addEventListener: nothing, removeEventListener: nothing });
  const rooms = new Map();
  globalThis.WebSocket = class {
    constructor(url) {
      const t = (this.t = rooms.get(url.split('/')[4])); t.opened++; this.readyState = 0;
      this.conn = { send: m => setImmediate(() => { if (this.readyState === 1 && !(t.deaf && m.t === 'pong')) this.onmessage?.({ data: JSON.stringify(m) }); }), close: code => this.end(code) };
      setImmediate(() => { this.readyState = 1; this.onopen?.(); });
    }
    send(text) { const m = JSON.parse(text); setImmediate(() => { if (this.readyState !== 1) return; if (m.t === 'hello') this.p = this.t.join(this.conn, { ...m, auto: !!m.auto, ...this.t.bank.open(m.token, this.t) }); else if (this.p) this.t.message(this.p, m); }); }
    close() { this.end(1005); }
    end(code) { if (this.readyState > 1) return; this.readyState = 3; if (this.p) this.t.drop(this.p, this.conn); setImmediate(() => this.onclose?.({ code })); }
  };
  const { Room } = await import('../js/room.js');
  /* pick대로 두다가 어느 물음에서 손을 놓는다(undefined). 마지막으로 고른 뒤 방이 닫힐 때까지 몇 초가 걸렸는지 본다 */
  const leaveAt = async (name, deaf, rules, pick) => {
    const bank = new Bank(), t = new Table({ cards: 3, ...rules, purse: (token, chips) => bank.put(token, t, chips) }); Object.assign(t, { bank, opened: 0, deaf }); rooms.set(name, t);
    const s = { asks: [], closed: null, last: performance.now(), end: 0 };
    const room = new Room(name, { name: '준영', token: 'token-' + name + '-000000' }, { snap: nothing, seats: nothing, clock: nothing, note: nothing, lost: nothing, behind: nothing, reset: nothing, hail: nothing, askEnd: nothing, event: () => sleep(300), closed: why => { s.closed = why; s.end = performance.now(); },
      ask: m => { s.asks.push(m.kind); const v = pick(m); if (v !== undefined) { room.send({ t: 'act', id: m.id, v }); s.last = performance.now(); } } });
    await until(() => s.closed, 1500000, `${name}: 방이 닫힘`); await until(() => !t.running, 60000, '방이 멈춤');
    return { ...s, secs: s.closed && Math.round((s.end - s.last) / 1000), opened: t.opened };
  };
  const bets = kind => m => (m.kind === kind ? undefined : m.kind === 'start' ? { discard: null, open: m.d.cards[0] } : m.kind === 'bet' ? { kind: m.d.legal.at(-1).kind } : m.kind === 'declare' ? 'high' : true);
  const cases = [['nohands', '아무것도 고르지 않음', 'idle', { size: 4 }, () => undefined], ['nochips', '칩이 떨어졌다는 물음 앞', 'broke', { size: 2, start: ANTE }, bets('more')], ['nobody', '혼자 남았다는 물음 앞', 'idle', { size: 2, start: ANTE }, bets('alone')]];
  await Promise.all(cases.flatMap(([id, what, why, rules, pick]) => [false, true].map(async deaf => {
    const r = await leaveAt(id + (deaf ? 'x' : ''), deaf, rules, pick), text = `${what}${deaf ? ', 답 없는 연결' : ''}: ${r.closed}, ${r.secs}초 뒤, 연결 ${r.opened}번, 물음 ${r.asks.length}번`;
    ok((r.closed === why || (deaf && r.closed === 'idle')) && r.secs > 200 && r.secs < 900, '떠난 창이 방을 붙든다 · ' + text); // 끊긴 사이에 물음이 끝나면 까닭은 idle이 된다. 컴퓨터가 바쁘면 빨리 돌린 시계가 튀므로 위쪽은 넉넉히 둔다
    ok(deaf ? r.opened > 2 : r.opened === 1, '연결 횟수 · ' + text);
    if (id === 'nohands') ok(r.asks.length === 2, '손을 놓은 사람에게 다시 묻는다 · ' + text);
    console.log('  떠난 창: ' + text);
  })));
}

const PARTS = { seven: () => together('seven'), hilo: () => together('hilo'), shapes, broke, purse, forgotten };
const names = process.argv.slice(2);
if (names.length) {
  for (const n of names) await PARTS[n]();
  if (fails) console.log(`실패 ${fails}`);
  process.exit(fails ? 1 : 0);
} else {
  const codes = await Promise.all(Object.keys(PARTS).map(n => new Promise(res => spawn(process.execPath, [fileURLToPath(import.meta.url), n], { stdio: 'inherit' }).on('close', res))));
  console.log(codes.some(c => c) ? '실패한 부분: ' + Object.keys(PARTS).filter((_, i) => codes[i]).join(', ') : '모두 통과');
  process.exit(codes.some(c => c) ? 1 : 0);
}
