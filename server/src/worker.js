/* 미드나잇 세븐 방 서버: 방을 만들고, 초대 링크의 방으로 이어 주고, 사람마다의 칩을 기억한다.
   방 하나가 Durable Object 하나(Room)고, 한 사람의 칩 주머니도 하나씩(Purse)이다.
   진행은 table.js가 맡고 여기서는 연결과 저장만 다룬다 */
import { DurableObject } from 'cloudflare:workers';
import { Table, CLOSE, cleanRules } from './table.js';

const CODE = /^[a-z2-9]{8}$/, LETTERS = 'abcdefghjkmnpqrstuvwxyz23456789'; // 헷갈리는 글자(i, l, o, 0, 1)는 뺀다
const DAY = 24 * 3600 * 1000;
const KEEP = 30 * DAY;        // 마지막으로 쓴 뒤 30일이 지난 방은 지운다
const KEEP_PURSE = 365 * DAY; // 한 해 동안 오지 않은 사람의 칩은 지운다
const TOKEN = /^[\w-]{8,64}$/; // 브라우저가 만들어 간직하는 표. 이것으로 같은 사람인지 알아본다
const MAX_MESSAGE = 2000;

function newCode() {
  const out = [];
  while (out.length < 8) for (const b of crypto.getRandomValues(new Uint8Array(16))) if (b < 248 && out.length < 8) out.push(LETTERS[b % 31]);
  return out.join('');
}

/* 카드를 섞는 난수는 짐작할 수 없는 것으로 쓴다 */
const pool = new Uint32Array(1024);
let left = 0;
function secureRandom() {
  if (!left) { crypto.getRandomValues(pool); left = pool.length; }
  return pool[--left] / 4294967296;
}

function allowed(origin, env) {
  if (!origin) return false;
  if ((env.ORIGINS || '').split(',').map(s => s.trim()).includes(origin)) return true;
  return env.DEV === '1' && /^http:\/\/(localhost|127\.0\.0\.1|192\.168\.\d+\.\d+|10\.\d+\.\d+\.\d+)(:\d+)?$/.test(origin);
}

export default {
  async fetch(req, env) {
    const url = new URL(req.url), origin = req.headers.get('origin'), ok = allowed(origin, env);
    const cors = ok ? { 'access-control-allow-origin': origin, 'access-control-allow-methods': 'GET, POST', 'access-control-allow-headers': 'content-type', vary: 'origin' } : {};
    const json = (o, status = 200) => Response.json(o, { status, headers: { ...cors, 'cache-control': 'no-store' } });
    if (url.pathname === '/') return new Response('미드나잇 세븐 방 서버입니다.', { headers: { 'content-type': 'text/plain; charset=utf-8' } });
    if (!ok) return json({ error: 'origin' }, 403);
    if (req.method === 'OPTIONS') return new Response(null, { status: 204, headers: cors });

    if (url.pathname === '/rooms' && req.method === 'POST') {
      const body = await req.json().catch(() => ({})), rules = cleanRules(body), code = newCode();
      const start = env.DEV === '1' && body?.start > 0 ? Math.floor(body.start) : undefined; // 시험할 때만: 시작 칩을 줄여 금방 바닥나게 한다
      await env.ROOMS.get(env.ROOMS.idFromName(code)).create({ ...rules, start });
      return json({ code, ...rules });
    }
    /* 지난번까지 모은 칩. 표가 주소나 기록에 남지 않게 본문으로 받는다. 처음 온 사람이면 null */
    if (url.pathname === '/me' && req.method === 'POST') {
      const body = await req.json().catch(() => ({}));
      if (!TOKEN.test(body?.token || '')) return json({ error: 'token' }, 400);
      return json({ chips: await env.PURSES.get(env.PURSES.idFromName(body.token)).peek() });
    }
    const m = url.pathname.match(/^\/rooms\/([^/]+)\/ws$/);
    if (m) {
      if (req.headers.get('upgrade') !== 'websocket') return json({ error: 'upgrade' }, 426);
      if (!CODE.test(m[1])) return json({ error: 'code' }, 404);
      return env.ROOMS.get(env.ROOMS.idFromName(m[1])).fetch(req);
    }
    return json({ error: 'not found' }, 404);
  },
};

export class Room extends DurableObject {
  constructor(ctx, env) {
    super(ctx, env);
    this.table = null;
    ctx.blockConcurrencyWhile(async () => { const saved = await ctx.storage.get('room'); if (saved) this.open(saved); });
  }

  open(saved) {
    this.table = new Table({
      saved, rng: secureRandom, timing: this.env.DEV === '1' && this.env.TIMING ? JSON.parse(this.env.TIMING) : {},
      save: s => this.ctx.storage.put('room', s),
      purse: (token, chips) => { this.purseOf(token).put(this.ctx.id.toString(), chips).catch(e => console.error('칩을 적지 못함', e)); },
      onRest: () => this.ctx.storage.setAlarm(Date.now() + KEEP),
    });
  }

  purseOf(token) { return this.env.PURSES.get(this.env.PURSES.idFromName(token)); }

  async create(rules) {
    if (this.table) return;
    const fresh = new Table(rules).snapshotForSave();
    await this.ctx.storage.put('room', fresh);
    await this.ctx.storage.setAlarm(Date.now() + KEEP);
    this.open(fresh);
  }

  async alarm() {
    if (this.table?.connected().length) { await this.ctx.storage.setAlarm(Date.now() + KEEP); return; }
    this.table = null;
    await this.ctx.storage.deleteAll();
  }

  async fetch() {
    const [client, ws] = Object.values(new WebSocketPair());
    ws.accept();
    // 없는 방, 자리가 없는 방도 일단 이은 뒤 까닭을 적어 닫는다. 그래야 화면이 까닭을 알 수 있다
    if (!this.table) { ws.close(CLOSE.missing, 'missing'); return new Response(null, { status: 101, webSocket: client }); }
    const conn = {
      send: o => { try { ws.send(JSON.stringify(o)); } catch { /* 닫히는 중 */ } },
      close: (code, why) => { try { ws.close(code, why); } catch { /* 이미 닫힘 */ } },
    };
    let person = null, early = null, closed = false; // early: 칩을 가져오는 사이에 온 말
    const hello = setTimeout(() => conn.close(CLOSE.slow, 'hello'), 20000); // 화면을 여는 데 오래 걸리는 기기가 있다. 이 까닭으로 닫히면 화면이 다시 잇는다
    const enter = async m => {
      if (!this.table.hasSeat(m.token)) { conn.close(CLOSE.full, 'full'); return; } // 앉지도 못할 방에 칩 주머니를 묶지 않는다
      let purse;
      try { purse = await this.purseOf(m.token).open(this.ctx.id.toString()); } catch (e) { console.error('칩을 가져오지 못함', e); conn.close(CLOSE.slow, 'purse'); return; } // 모르는 채로 앉히면 가진 칩을 덮어쓴다
      if (closed || !this.table) return;
      person = this.table.join(conn, { token: m.token, name: m.name, auto: !!m.auto, ...purse });
      if (person) for (const x of early) this.table.message(person, x);
    };
    ws.addEventListener('message', e => {
      if (typeof e.data !== 'string' || e.data.length > MAX_MESSAGE) return;
      let m; try { m = JSON.parse(e.data); } catch { return; }
      if (person) this.table?.message(person, m);
      else if (early) { if (early.length < 20) early.push(m); }
      else if (m?.t === 'hello' && this.table) {
        clearTimeout(hello); early = [];
        if (TOKEN.test(m.token || '')) enter(m); else conn.close(CLOSE.missing, 'token');
      }
    });
    const gone = () => { closed = true; clearTimeout(hello); if (person) this.table?.drop(person, conn); };
    ws.addEventListener('close', e => { conn.close(1000, ''); gone(e); });
    ws.addEventListener('error', gone);
    return new Response(null, { status: 101, webSocket: client });
  }
}

/* 한 사람의 칩 주머니. 방을 옮겨 다녀도, 며칠 뒤에 다시 와도 칩이 이어진다.
   마지막에 들어간 방만 칩을 적을 수 있다. 먼저 있던 방의 판이 뒤늦게 끝나도 덮어쓰지 않는다 */
export class Purse extends DurableObject {
  /* 방에 들어간다. same: 이 방에서 이어 하던 칩인지 */
  async open(room) {
    const p = await this.ctx.storage.get('purse');
    await this.ctx.storage.put('purse', { chips: p?.chips ?? null, room });
    await this.ctx.storage.setAlarm(Date.now() + KEEP_PURSE);
    return { chips: p?.chips ?? null, same: p?.room === room };
  }
  async put(room, chips) {
    const p = await this.ctx.storage.get('purse');
    if (p?.room === room && p.chips !== chips) await this.ctx.storage.put('purse', { room, chips });
  }
  async peek() { return (await this.ctx.storage.get('purse'))?.chips ?? null; }
  async alarm() { await this.ctx.storage.deleteAll(); }
}
