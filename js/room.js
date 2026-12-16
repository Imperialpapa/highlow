/* 함께하는 방과의 연결: 방 만들기, 이어 붙기, 일어난 일을 차례대로 화면에 넘기기 */

const LOCAL = ['localhost', '127.0.0.1'].includes(location.hostname) || /^(192\.168|10)\./.test(location.hostname);
/* 방 서버 주소. 이 PC에서 시험할 때는 server 폴더의 npm run dev를 쓴다 */
const SERVER = LOCAL ? `http://${location.hostname}:${new URLSearchParams(location.search).get('port') || 8787}` : 'https://midnight7.raphael69kim.workers.dev';

export const roomsReady = !!SERVER;
export const isCode = c => /^[a-z2-9]{8}$/.test(c || '');
export const inviteLink = code => `${location.origin}${location.pathname}?room=${code}`;

/* 나를 알아보는 표. 끊겼다 돌아올 때 같은 자리에 앉게 해 준다 */
const ME_KEY = 'midnight7.me';
export function loadMe() {
  let me = null;
  try { me = JSON.parse(localStorage.getItem(ME_KEY) || 'null'); } catch { /* 저장소를 못 쓰는 곳 */ }
  if (!me || typeof me.token !== 'string' || me.token.length < 16) me = { name: '', token: [...crypto.getRandomValues(new Uint8Array(16))].map(b => b.toString(16).padStart(2, '0')).join('') };
  return me;
}
export function saveMe(me) { try { localStorage.setItem(ME_KEY, JSON.stringify(me)); } catch { /* 이번 접속 동안만 기억한다 */ } }

export async function createRoom(mode) {
  const r = await fetch(SERVER + '/rooms', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ mode }) });
  if (!r.ok) throw new Error('rooms ' + r.status);
  return (await r.json()).code;
}

const END = { 4001: 'idle', 4004: 'missing', 4009: 'full', 4010: 'replaced', 4011: 'left', 4029: 'flood' };

/* on = { snap(m), event(type, d, st), ask(m), askEnd(m), clock(m), seats(m), note(text), lost(), closed(까닭), behind(밀린 수), reset() }
   snap과 event는 약속을 돌려줄 수 있고, 끝날 때까지 다음 일을 미룬다 */
export class Room {
  constructor(code, me, on) {
    Object.assign(this, { code, me, on, ws: null, queue: [], gen: 0, busy: false, tries: 0, over: false, heard: 0 });
    this.onVis = () => {
      if (document.hidden) { this.send({ t: 'vis', v: 0 }); this.hid = performance.now(); return; }
      if (this.over) return;
      if (!this.ws || this.ws.readyState > 1) { this.connect(); return; }
      this.send({ t: 'vis', v: 1 });
      if (performance.now() - this.hid > 1500) this.send({ t: 'sync' }); // 가려진 동안 지나간 일은 건너뛰고 지금 모습을 받는다
    };
    this.onNet = () => { if (!this.over && (!this.ws || this.ws.readyState > 1)) { this.tries = 0; this.connect(); } };
    document.addEventListener('visibilitychange', this.onVis); addEventListener('online', this.onNet);
    // 소식이 오래 없으면 끊긴 것으로 보고 다시 잇는다 (휴대폰은 끊겨도 알려 주지 않을 때가 있다)
    this.pulse = setInterval(() => { if (this.ws && this.ws.readyState === 1 && !document.hidden && performance.now() - this.heard > 45000) this.ws.close(); }, 5000);
    this.connect();
  }

  connect() {
    clearTimeout(this.retry);
    if (this.over) return;
    if (this.ws) { this.ws.onclose = this.ws.onmessage = null; try { this.ws.close(); } catch { /* 이미 닫힘 */ } }
    const ws = (this.ws = new WebSocket(SERVER.replace(/^http/, 'ws') + `/rooms/${this.code}/ws`));
    this.heard = performance.now();
    ws.onopen = () => { ws.send(JSON.stringify({ t: 'hello', token: this.me.token, name: this.me.name })); if (document.hidden) this.send({ t: 'vis', v: 0 }); };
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
    if (m.ms) m.until = performance.now() + m.ms;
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
    document.removeEventListener('visibilitychange', this.onVis); removeEventListener('online', this.onNet);
    if (tell) this.send({ t: 'quit' });
    const ws = this.ws; if (ws) { ws.onclose = ws.onmessage = null; setTimeout(() => { try { ws.close(); } catch { /* 이미 닫힘 */ } }, tell ? 300 : 0); }
  }
}
