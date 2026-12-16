/* 함께하는 방 시험 (화면과 Cloudflare 없이): node tests/room.mjs */
import { Table, SEATS, START, cleanName, CLOSE } from '../server/src/table.js';

let fails = 0;
const ok = (cond, msg) => { if (!cond) { fails++; console.log('  ✗ ' + msg); } };
const sleep = ms => new Promise(r => setTimeout(r, ms));
const FAST = { turn: 60, gone: 25, hold: 80, empty: 30, idle: 60000, flood: Infinity, unseen: { any: 0 } };
const until = async (f, ms = 8000, what = '') => { const t = Date.now(); while (!f()) { if (Date.now() - t > ms) { ok(false, '기다리다 지침: ' + what); return false; } await sleep(2); } return true; };

/* 흉내 낸 손님. 받은 것을 모두 적어 두고, 물으면 곧바로 고른다 */
class Guest {
  constructor(table, name, { token = 'token-' + name + '-0000', answer = true, ack = true } = {}) { Object.assign(this, { table, name, token, answer, ack, log: [], closed: null, seats: null, bad: [] }); }
  join() {
    this.closed = null; this.mine = new Set(); this.open = new Set();
    const conn = this.conn = { send: m => this.got(JSON.parse(JSON.stringify(m))), close: code => { if (this.conn === conn) { this.closed = code; this.me = null; } } };
    this.me = this.table.join(conn, { token: this.token, name: this.name });
    return this;
  }
  say(m) { const p = this.me; if (p) setImmediate(() => p.conn && this.table.message(p, m)); else setTimeout(() => this.me && this.table.message(this.me, m), 0); }
  cut() { const p = this.me, c = this.conn; this.me = null; this.table.drop(p, c); }
  got(m) {
    this.log.push(m);
    if (m.t === 'snap') { this.seats = m.seats; this.snap = m; if (m.hand) this.check(m.hand.hid.flat(), m); this.seated = m.seated; }
    if (m.t === 'seats') this.seats = m.seats;
    if (m.t === 'ev') { this.watch(m); if (this.ack) this.say({ t: 'ack', n: m.n }); }
    if (m.t === 'ask' && this.answer) this.say({ t: 'act', id: m.id, v: this.pick(m) });
  }
  pick(m) {
    if (m.kind === 'start') return { discard: m.d.cards[0], open: m.d.cards[1] };
    if (m.kind === 'declare') return ['high', 'low', 'swing'][Math.floor(Math.random() * 3)];
    const L = m.d.legal, r = Math.random();
    return { kind: (r < 0.08 && L.find(a => a.kind === 'die')) ? 'die' : r < 0.25 ? L[L.length - 1].kind : (L.find(a => a.kind === 'check') || L.find(a => a.kind === 'call')).kind };
  }
  /* 남의 덮은 카드를 알 수 있는 것이 섞여 오지 않는지 본다 */
  watch({ type, d }) {
    const text = JSON.stringify(d);
    if (/"(mind|plan|eq|ratio|strength|brain|token|legal)"/.test(text)) this.bad.push(type + '에 속마음이나 표가 섞임: ' + text.slice(0, 160));
    if (type === 'handStart') this.hiddenReal = new Set();
    if (type === 'deal') for (const c of d.cards) if (!c.up && c.seat !== 0 && c.id < 100) this.bad.push('남의 덮은 카드가 보임');
    if (type === 'start') for (const k of d.picks) if (k.seat !== 0 && k.discard < 100) this.bad.push('남이 버린 카드가 보임');
    if (type === 'winByFold' && (d.hi.length || d.lo.length || Object.keys(d.reveal).length)) this.bad.push('모두 다이한 판에서 패가 보임');
    if (type === 'handEnd' && d.reason === 'fold' && d.hi.length) this.bad.push('판이 끝날 때 이긴 패가 보임');
  }
  check(ids, m) { m.hand.hid.forEach((list, s) => { if ((s !== 0 || !m.seated) && m.hand.phase !== 'show' && list.some(id => id < 100)) this.bad.push('다시 들어올 때 남의 카드가 보임'); }); }
  count(type) { return this.log.filter(m => m.t === 'ev' && m.type === type).length; }
}
const total = t => t.game.players.reduce((a, p) => a + p.chips, 0) + t.game.pot;

/* 이름 */
ok(cleanName('  <b>준영</b>​ ') === 'b준영/b', '이름에서 꺾쇠와 안 보이는 글자를 뺀다: ' + cleanName('  <b>준영</b>​ '));
ok(cleanName('') === '손님' && [...cleanName('가나다라마바사아자차카타')].length === 10, '빈 이름과 긴 이름');

for (const mode of ['seven', 'hilo']) {
  // 여섯 명이 차례로 들어와 함께 친다
  const t = new Table({ mode, timing: FAST }), all = [];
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
  ok(seventh.closed === CLOSE.full, '일곱째는 자리가 없다: ' + seventh.closed);
  await until(() => all.every(g => g.seats && g.seats.every(s => s.human)), 8000, '여섯 명이 모두 앉기');
  const h0 = t.game.handNo;
  await until(() => t.game.handNo > h0 + 60, 60000, '예순 판');
  for (const g of all) { ok(!g.bad.length, `${mode} ${g.name}: ${[...new Set(g.bad)].slice(0, 3).join(' / ')}`); ok(g.closed === null, g.name + ' 연결이 닫힘 ' + g.closed); }
  ok(new Set(all.map(g => g.me.seat)).size === SEATS, '자리가 겹치지 않는다');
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
  for (const g of all) if (g.me && g.me.conn) g.cut();
  await until(() => !t.running, 8000, '모두 나가면 멈춤');
  ok(saved && saved.seats.filter(s => s.token).length >= 4, '멈출 때 저장한다');
  const t2 = new Table({ saved, timing: { ...FAST, hold: 60000 } }), who = saved.seats.findIndex(s => s.token === a.token);
  a.table = t2; a.log = []; a.join();
  ok(t2.mode === mode && a.me.seat === who && Math.abs(t2.game.players[who].chips - saved.seats[who].chips) <= 100, '다시 열어도 자리와 칩이 그대로');
  a.cut(); await until(() => !t2.running, 8000, '다시 연 방도 멈춤');
  console.log(`  ${mode}: ${t.game.handNo}판, 승부 ${shows}, 모두 다이 ${folds}`);
}

// 칩이 새거나 생기지 않는다 (다시 채운 만큼만 늘어난다)
{
  const t = new Table({ mode: 'hilo', timing: FAST }); let filled = 0;
  const tell = t.tell.bind(t);
  t.tell = (type, d) => { if (type === 'refill') filled = null; if (type === 'handStart') { const now = total(t); if (filled !== null && filled) ok(now === filled, `칩이 ${filled}에서 ${now}로 바뀜`); filled = now; } return tell(type, d); };
  const g = new Guest(t, '혼자').join();
  await until(() => t.game.handNo > 40, 60000, '마흔 판');
  ok(!g.bad.length, '혼자 있는 방: ' + g.bad[0]); ok(total(t) > 0 && START > 0, '칩'); g.cut();
  await until(() => !t.running, 8000, '혼자 있던 방 멈춤');
}
console.log(fails ? `실패 ${fails}` : '모두 통과');
process.exit(fails ? 1 : 0);
