/* 미드나잇 세븐 방 서버: 방을 만들고, 초대 링크의 방으로 이어 준다.
   방 하나가 Durable Object 하나다. 진행은 table.js가 맡고 여기서는 연결과 저장만 다룬다 */
import { DurableObject } from 'cloudflare:workers';
import { Table, CLOSE } from './table.js';

const CODE = /^[a-z2-9]{8}$/, LETTERS = 'abcdefghjkmnpqrstuvwxyz23456789'; // 헷갈리는 글자(i, l, o, 0, 1)는 뺀다
const KEEP = 30 * 24 * 3600 * 1000; // 마지막으로 쓴 뒤 30일이 지난 방은 지운다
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
      const body = await req.json().catch(() => ({}));
      const mode = body?.mode === 'hilo' ? 'hilo' : 'seven', code = newCode();
      await env.ROOMS.get(env.ROOMS.idFromName(code)).create(mode);
      return json({ code, mode });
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
      onRest: () => this.ctx.storage.setAlarm(Date.now() + KEEP),
    });
  }

  async create(mode) {
    if (this.table) return;
    const fresh = new Table({ mode }).snapshotForSave();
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
    let person = null;
    const hello = setTimeout(() => { if (!person) conn.close(CLOSE.missing, 'hello'); }, 10000);
    ws.addEventListener('message', e => {
      if (typeof e.data !== 'string' || e.data.length > MAX_MESSAGE) return;
      let m; try { m = JSON.parse(e.data); } catch { return; }
      if (person) this.table?.message(person, m);
      else if (m?.t === 'hello' && this.table) { clearTimeout(hello); person = this.table.join(conn, m); }
    });
    const gone = () => { clearTimeout(hello); if (person) this.table?.drop(person, conn); };
    ws.addEventListener('close', e => { conn.close(1000, ''); gone(e); });
    ws.addEventListener('error', gone);
    return new Response(null, { status: 101, webSocket: client });
  }
}
