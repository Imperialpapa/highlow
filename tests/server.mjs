/* 방 서버 시험 (화면 없이, 진짜 연결로): 방 만들기, 처음 카드, 덮은 카드, 이어지는 칩, 칩이 떨어졌을 때, 들어갈 수 없는 방.
   먼저 server 폴더에서 npm run dev 를 켜 둔다.  node tests/server.mjs [--port=8787] */
const port = (process.argv.find(a => a.startsWith('--port=')) || '--port=8787').slice(7), HOST = '127.0.0.1:' + port, ORIGIN = 'http://127.0.0.1:1';
let fails = 0;
const ok = (c, m) => { console.log((c ? '  ✓ ' : '  ✗ ') + m); if (!c) fails++; };
const sleep = ms => new Promise(r => setTimeout(r, ms));
const until = async (f, ms, what) => { const t = Date.now(); while (!f()) { if (Date.now() - t > ms) { ok(false, '기다리다 지침: ' + what); return false; } await sleep(10); } return true; };
const post = async (path, body, origin = ORIGIN) => { const r = await fetch(`http://${HOST}${path}`, { method: 'POST', headers: { origin, 'content-type': 'application/json' }, body: JSON.stringify(body) }); return { status: r.status, ...(await r.json()) }; };
const newToken = () => 'test' + crypto.randomUUID().replaceAll('-', '');
const bank = async token => (await post('/me', { token })).chips;

/* 화면 대신 앉는 손님. 한 장면을 0.03초 만에 봤다고 하고(더 빠르면 말이 너무 많다고 끊긴다), 물으면 pick으로 고른다 */
class Guest {
  constructor(name, pick = Guest.fold, token = newToken()) { Object.assign(this, { name, pick, token, log: [], closed: 0, raw: '' }); }
  enter(code, hello = true) {
    this.closed = 0;
    const ws = (this.ws = new WebSocket(`ws://${HOST}/rooms/${code}/ws`, { headers: { origin: ORIGIN } }));
    ws.onopen = () => { if (hello) this.say({ t: 'hello', token: this.token, name: this.name }); };
    ws.onclose = e => { if (this.ws === ws) this.closed = e.code; };
    ws.onmessage = e => {
      const m = JSON.parse(e.data); this.raw += e.data; this.log.push(m);
      if (m.t === 'snap') this.chips = m.st.p[0][0];
      if (m.t === 'ev') { this.chips = m.st.p[0][0]; setTimeout(() => this.say({ t: 'ack', n: m.n }), 30); }
      if (m.t === 'ask') { const v = this.pick(m); if (v !== undefined) this.say({ t: 'act', id: m.id, v }); }
    };
    return this;
  }
  say(o) { if (this.ws.readyState === 1) this.ws.send(JSON.stringify(o)); }
  evs(type) { return this.log.filter(m => m.t === 'ev' && m.type === type); }
  asks(kind) { return this.log.filter(m => m.t === 'ask' && m.kind === kind); }
  /* 받은 말을 처음부터 훑어 남의 덮은 카드를 센다. 진짜 번호는 0~51이고, 모르는 카드는 100부터 매긴 번호로 온다 */
  peek() {
    const n = { 구경하며: 0, 앉아서: 0, 보인것: 0 }; let seated = false;
    const see = id => { if (id == null) return; n[seated ? '앉아서' : '구경하며']++; if (id < 100) n.보인것++; };
    for (const m of this.log) {
      if (m.t === 'snap') { seated = m.seated; if (m.hand && m.hand.phase !== 'show') m.hand.hid.forEach((h, s) => { if (s || !seated) h.forEach(see); }); }
      if (m.t === 'seats') seated = m.seats[0].human;
      if (m.t !== 'ev') continue;
      if (m.type === 'deal') for (const c of m.d.cards) if (!c.up && (c.seat || !seated)) see(c.id);
      if (m.type === 'start') for (const k of m.d.picks) if (k.seat || !seated) see(k.discard);
    }
    return n;
  }
  async leave() { this.say({ t: 'quit' }); await until(() => this.closed, 3000, this.name + ' 나가기'); }
  static other(m) { return m.kind === 'start' ? { discard: m.d.cards.length > 3 ? m.d.cards[0] : null, open: m.d.cards.at(-1) } : m.kind === 'declare' ? 'high' : m.kind === 'more' || m.kind === 'alone' ? true : undefined; }
  static fold(m) { return m.kind === 'bet' ? { kind: m.d.legal[0].kind } : Guest.other(m); }
  static allIn(m) { return m.kind === 'bet' ? { kind: m.d.legal.at(-1).kind } : Guest.other(m); }
}

const parts = {
  async '방 만들기'() {
    const a = await post('/rooms', {}), b = await post('/rooms', { mode: 'hilo', size: 3, cards: 3 }), c = await post('/rooms', { mode: '?', size: 99, cards: 7 });
    ok(a.mode === 'seven' && a.size === 6 && a.cards === 4 && /^[a-z2-9]{8}$/.test(a.code), '아무것도 고르지 않으면 세븐 포커, 여섯 명, 넉 장');
    ok(b.mode === 'hilo' && b.size === 3 && b.cards === 3, '고른 대로 열린다: 하이로우, 세 명, 석 장');
    ok(c.mode === 'seven' && c.size === 6 && c.cards === 4, '엉뚱한 값은 기본으로 둔다');
    ok((await post('/rooms', {}, 'https://example.com')).status === 403, '다른 사이트에서는 열 수 없다');
    ok((await post('/me', { token: 'x' })).status === 400 && (await bank(newToken())) === null, '처음 온 사람은 적힌 칩이 없다');
  },
  async '처음 카드'() {
    await Promise.all([[2, 3], [5, 4], [6, 3]].map(async ([size, cards]) => {
      const { code } = await post('/rooms', { size, cards }), g = new Guest('준영').enter(code);
      if (!(await until(() => g.evs('streetEnd').length || g.evs('handEnd').length, 15000, `${size}명 ${cards}장`))) return;
      const ask = g.asks('start')[0], snap = g.log.find(m => m.t === 'snap'), start = g.evs('start')[0];
      ok(ask.d.cards.length === cards && snap.seats.length === size && snap.cards === cards, `${size}명, 처음에 ${cards}장`);
      ok(start.d.picks.every(k => (k.discard === null) === (cards === 3)), cards === 3 ? '석 장이면 버리지 않는다' : '넉 장이면 한 장씩 버린다');
      await g.leave();
    }));
  },
  async '덮은 카드'() {
    const { code } = await post('/rooms', { mode: 'hilo', size: 4 }), a = new Guest('준영').enter(code);
    await until(() => a.evs('start').length, 10000, '첫 판');
    const b = new Guest('하나').enter(code); // 판이 도는 중에 들어와 구경하다가 다음 판에 앉는다
    await until(() => b.asks('start').length && b.evs('handEnd').length >= 2, 25000, '구경하다가 앉기');
    const x = a.peek(), y = b.peek();
    ok(x.앉아서 > 10 && !x.보인것, '앉은 사람에게 남의 덮은 카드 번호가 가지 않는다 ' + JSON.stringify(x));
    ok(y.구경하며 > 3 && y.앉아서 > 3 && !y.보인것, '구경하는 사람에게도 가지 않는다 ' + JSON.stringify(y));
    await a.leave(); await b.leave();
  },
  async '이어지는 칩'() {
    const one = await post('/rooms', { size: 2, cards: 3 }), g = new Guest('준영').enter(one.code);
    const now = () => g.evs('handEnd').at(-1)?.st.p[0][0]; await until(() => g.evs('handEnd').length >= 2 && now() !== 20000, 20000, '칩이 달라진 판'); // 한 번 이기고 한 번 지면 처음 칩과 같아진다
    const had = now(); g.pick = () => undefined; await g.leave(); await sleep(300);
    const kept = await bank(g.token); ok(kept > 0 && kept <= had && had - kept <= 200 && had !== 20000, `나가도 칩이 적혀 있다: ${had} → ${kept}`);
    const two = await post('/rooms', { mode: 'hilo', size: 4 }), h = new Guest('준영', () => undefined, g.token).enter(two.code);
    await until(() => h.log.some(m => m.t === 'snap'), 5000, '다른 방'); ok(h.log[0].seats[0].chips === kept, `다음에 다른 방으로 와도 이어진다: ${h.log[0].seats[0].chips}`);
    // 같은 표로 다른 창에서 들어오면 먼저 창이 닫힌다
    const twin = new Guest('준영', () => undefined, g.token).enter(two.code);
    await until(() => h.closed, 5000, '먼저 창 닫힘'); ok(h.closed === 4010, '같은 사람이 다른 창에서 들어오면 먼저 창이 닫힌다');
    ok(!twin.raw.includes(g.token) && !h.raw.includes(g.token), '표는 어디에도 실려 나가지 않는다'); await twin.leave();
  },
  /* 시작 칩을 200으로 줄여 금방 바닥나게 한다 (server를 DEV로 켰을 때만) */
  async '칩이 떨어지면'() {
    const seen = { more: 0, alone: 0 };
    /* 내가 먼저 바닥날지 AI가 먼저 바닥날지는 카드에 달렸다. 둘 다 두 번씩 볼 때까지 새 방을 연다 */
    const play = async () => {
      for (let i = 0; i < 12 && (seen.more < 2 || seen.alone < 2); i++) {
        const { code } = await post('/rooms', { size: 2, cards: 3, start: 200 }), g = new Guest('준영', Guest.allIn).enter(code), at = m => g.log.indexOf(m);
        if (!(await until(() => g.evs('refill').length || g.evs('enter').length, 40000, '한쪽이 바닥나기'))) return;
        const r = g.evs('refill')[0], out = g.evs('out')[0], e = g.evs('enter')[0];
        if (r) { seen.more++; ok(g.asks('more')[0].d.chips === 200 && r.st.p[0][0] === 200, '계속하겠다고 하면 새 칩을 받는다'); }
        if (e) { seen.alone++; ok(out.d.seats[0] === 1 && at(out) < at(g.asks('alone')[0]) && at(g.asks('alone')[0]) < at(e) && e.st.p[1][0] === 200, 'AI는 아웃되고, 부르면 새 상대가 앉는다'); }
        await g.leave();
      }
    };
    /* 참가비가 곧 전 재산인 판을 잃을 때까지 새 방에서 되풀이하고, 물음에 그만둔다고 답한다 */
    const stop = async () => {
      for (let i = 0; i < 20; i++) {
        const { code } = await post('/rooms', { size: 2, cards: 3, start: 100 }), g = new Guest('준영', m => (m.kind === 'more' || m.kind === 'alone' ? undefined : Guest.allIn(m))).enter(code);
        if (!(await until(() => g.asks('more').length || g.asks('alone').length, 15000, '한 판'))) return;
        const lost = g.asks('more').length; await g.leave(); if (!lost) continue;
        await sleep(300); ok((await bank(g.token)) === 0, '그만두면 칩은 0으로 남는다');
        const next = await post('/rooms', { size: 2 }), h = new Guest('준영', () => undefined, g.token).enter(next.code);
        await until(() => h.log.some(m => m.t === 'snap'), 5000, '새 방'); ok(h.log[0].seats[0].chips === 20000, '다음에 오면 새 칩 20,000개로 시작한다'); await h.leave(); return;
      }
      ok(false, '스무 번을 내리 이겼다');
    };
    await Promise.all([play(), play(), play(), stop()]);
    ok(seen.more > 1 && seen.alone > 1, '둘 다 두 번씩 보았다 ' + JSON.stringify(seen));
  },
  async '들어갈 수 없는 방'() {
    const no = new Guest('길손').enter('zzzzzzzz'); await until(() => no.closed, 5000, '없는 방'); ok(no.closed === 4004, '없는 방');
    const { code } = await post('/rooms', { size: 2 }), a = new Guest('가').enter(code); await until(() => a.log.length, 5000, '가');
    const b = new Guest('나').enter(code); await until(() => b.log.length, 5000, '나');
    const c = new Guest('다').enter(code); await until(() => c.closed, 5000, '다'); ok(c.closed === 4009 && (await bank(c.token)) === null, '두 명짜리 방에 세 번째 사람은 들어가지 못한다');
    ok(!a.raw.includes(b.token) && !b.raw.includes(a.token), '남의 표가 보이지 않는다');
    a.say({ t: 'ping' }); await until(() => a.log.some(m => m.t === 'pong'), 3000, 'pong'); ok(a.log.some(m => m.t === 'pong'), '조용할 때 물으면 살아 있다고 답한다'); await a.leave(); await b.leave();
  },
  async '말없는 연결'() {
    const { code } = await post('/rooms', {}), t = Date.now(), g = new Guest('말없이').enter(code, false);
    await until(() => g.closed, 24000, '닫히기'); ok(g.closed === 4008 && Date.now() - t > 18000, `인사가 없으면 ${Math.round((Date.now() - t) / 1000)}초 뒤 닫는다`);
  },
};
await Promise.all(Object.entries(parts).map(([name, f]) => f().catch(e => { fails++; console.log(`  ✗ ${name}: ${e.stack}`); })));
console.log(fails ? '실패 ' + fails : '모두 통과');
process.exit(fails ? 1 : 0);
