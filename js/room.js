/* 방 서버와의 연결: 방 열기, 내 칩 묻기, 이어 붙기, 일어난 일을 차례대로 화면에 넘기기 */

const LOCAL = ['localhost', '127.0.0.1'].includes(location.hostname) || /^(192\.168|10)\./.test(location.hostname);
/* 방 서버 주소. 이 PC에서 시험할 때는 server 폴더의 npm run dev를 쓴다 */
const SERVER = LOCAL ? `http://${location.hostname}:${new URLSearchParams(location.search).get('port') || 8787}` : 'https://midnight7.raphael69kim.workers.dev';

export const isCode = c => /^[a-z2-9]{8}$/.test(c || '');
export const inviteLink = code => `${location.origin}${location.pathname}?room=${code}`;

/* 나를 알아보는 표. 끊겼다 돌아올 때 같은 자리에 앉고, 다음에 다시 와도 내 칩을 이어 쓰게 해 준다 */
const ME_KEY = 'midnight7.me';
export function loadMe() {
  let me = null;
  try { me = JSON.parse(localStorage.getItem(ME_KEY) || 'null'); } catch { /* 저장소를 못 쓰는 곳 */ }
  if (!me || typeof me.token !== 'string' || me.token.length < 16) me = { name: '', token: [...crypto.getRandomValues(new Uint8Array(16))].map(b => b.toString(16).padStart(2, '0')).join('') };
  return me;
}
export function saveMe(me) { try { localStorage.setItem(ME_KEY, JSON.stringify(me)); } catch { /* 이번 접속 동안만 기억한다 */ } }

async function post(path, body) {
  const r = await fetch(SERVER + path, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) });
  if (!r.ok) throw new Error(path + ' ' + r.status);
  return r.json();
}
/* rules = { mode: seven | hilo, size: 2–6, cards: 3 | 4 } */
export const createRoom = async rules => (await post('/rooms', rules)).code;
/* 지난번까지 모은 칩. 처음이면 null */
export const myChips = async token => (await post('/me', { token })).chips;

/* 서버가 연결을 닫은 까닭. 여기 없는 번호면 잠시 뒤 다시 잇는다 */
const END = { 4001: 'idle', 4002: 'broke', 4004: 'missing', 4009: 'full', 4010: 'replaced', 4011: 'left', 4029: 'flood' };

const TOUCH = ['pointerdown', 'keydown'];

/* on = { snap(m), event(type, d, st), ask(m), askEnd(m), clock(m), seats(m), note(text), lost(), closed(까닭), behind(밀린 수), reset(), hail(m) }
   snap과 event는 약속을 돌려줄 수 있고, 끝날 때까지 다음 일을 미룬다.
   hail은 다른 창을 보고 있어 화면이 멈춘 동안 물음이 오거나(ask) 끝났을 때(askEnd) 곧바로 불린다 */
export class Room {
  constructor(code, me, on) {
    Object.assign(this, { code, me, on, ws: null, queue: [], gen: 0, busy: false, tries: 0, over: false, heard: 0, touched: 0 });
    this.onTouch = () => { this.touched = performance.now(); }; this.onTouch(); // 사람이 마지막으로 화면을 만진 때
    this.onVis = () => {
      if (document.hidden) { this.send({ t: 'vis', v: 0 }); this.hid = performance.now(); return; }
      if (this.over) return;
      this.onTouch();
      if (!this.ws || this.ws.readyState > 1) { this.connect(); return; }
      this.send({ t: 'vis', v: 1 });
      if (performance.now() - this.hid > 1500) this.send({ t: 'sync' }); // 가려진 동안 지나간 일은 건너뛰고 지금 모습을 받는다
    };
    this.onNet = () => { if (!this.over && (!this.ws || this.ws.readyState > 1)) { this.tries = 0; this.connect(); } };
    document.addEventListener('visibilitychange', this.onVis); addEventListener('online', this.onNet); for (const k of TOUCH) addEventListener(k, this.onTouch, true);
    // 조용하면 살아 있는지 묻고, 그래도 답이 없으면 끊긴 것으로 보고 다시 잇는다 (휴대폰은 끊겨도 알려 주지 않을 때가 있다)
    this.pulse = setInterval(() => {
      if (!this.ws || this.ws.readyState !== 1 || document.hidden) return;
      const quiet = performance.now() - this.heard;
      if (quiet > 45000) this.ws.close(); else if (quiet > 15000) this.send({ t: 'ping' });
    }, 5000);
    this.connect();
  }

  connect() {
    clearTimeout(this.retry);
    if (this.over) return;
    if (this.ws) { this.ws.onclose = this.ws.onmessage = null; try { this.ws.close(); } catch { /* 이미 닫힘 */ } }
    const ws = (this.ws = new WebSocket(SERVER.replace(/^http/, 'ws') + `/rooms/${this.code}/ws`));
    this.heard = performance.now();
    // auto: 1분 넘게 만지지 않은 화면이 저절로 다시 이은 것. 서버는 이것을 사람이 돌아온 것으로 치지 않는다
    ws.onopen = () => { ws.send(JSON.stringify({ t: 'hello', token: this.me.token, name: this.me.name, auto: performance.now() - this.touched > 60000 ? 1 : 0 })); if (document.hidden) this.send({ t: 'vis', v: 0 }); };
    ws.onmessage = e => { this.heard = performance.now(); this.got(JSON.parse(e.data)); };
    ws.onclose = e => {
      if (this.ws !== ws || this.over) return;
      const why = END[e.code];
      if (why) { this.leave(false); this.on.closed(why); return; }
      if (++this.tries > 12) { this.leave(false); this.on.closed('lost'); return; }
      this.on.lost();
      this.retry = setTimeout(() => this.connect(), Math.min(8000, 400 * 1.6 ** this.tries));
    };
  }

  send(o) { if (this.ws && this.ws.readyState === 1) this.ws.send(JSON.stringify(o)); }

  got(m) {
    if (m.t === 'snap') { // 지금 모습을 새로 받으면 밀린 일은 모두 버린다
      this.tries = 0; this.gen++; this.queue = [m]; this.busy = false; this.on.reset(); this.pump(); return;
    }
    if (m.t === 'note') { this.on.note(m.text); return; }
    if (m.t === 'pong') return;
    if (m.ms) m.until = performance.now() + m.ms;
    if (document.hidden && (m.t === 'ask' || m.t === 'askEnd')) this.on.hail(m);
    this.queue.push(m);
    if (this.queue.filter(x => x.t === 'ev').length > 14) { this.queue = []; this.gen++; this.busy = true; this.send({ t: 'sync' }); return; } // 너무 밀렸다
    this.on.behind(this.queue.length);
    this.pump();
  }

  async pump() {
    if (this.busy) return;
    this.busy = true;
    const gen = this.gen;
    while (this.queue.length) {
      const m = this.queue.shift();
      this.on.behind(this.queue.length);
      try {
        if (m.t === 'ev') { await this.on.event(m.type, m.d, m.st); if (gen !== this.gen) return; this.send({ t: 'ack', n: m.n }); }
        else if (this.on[m.t]) await this.on[m.t](m);
      } catch (e) { console.error(e); if (gen === this.gen && m.t === 'ev') this.send({ t: 'ack', n: m.n }); }
      if (gen !== this.gen) return;
    }
    this.busy = false;
  }

  /* 방을 떠난다. tell이면 서버에 나간다고 알려 자리를 바로 비운다 */
  leave(tell = true) {
    if (this.over) return;
    this.over = true; this.gen++; this.queue = [];
    clearTimeout(this.retry); clearInterval(this.pulse);
    document.removeEventListener('visibilitychange', this.onVis); removeEventListener('online', this.onNet); for (const k of TOUCH) removeEventListener(k, this.onTouch, true);
    if (tell) this.send({ t: 'quit' });
    const ws = this.ws; if (ws) { ws.onclose = ws.onmessage = null; setTimeout(() => { try { ws.close(); } catch { /* 이미 닫힘 */ } }, tell ? 300 : 0); }
  }
}
