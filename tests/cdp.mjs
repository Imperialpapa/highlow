/* 머리 없는 Edge를 개발자 도구 규약으로 조종하는 작은 도구 (다른 폴더에 기대지 않는다) */
import { spawn, execFileSync } from 'node:child_process';
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';

const EDGE = process.env.EDGE || 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe';
const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.png': 'image/png', '.mjs': 'text/javascript' };

export const sleep = ms => new Promise(r => setTimeout(r, ms));

/* 폴더를 내주는 작은 서버. extra = { '/주소': () => ({ body, type }) } */
export function serve(root, extra = {}) {
  return new Promise(resolve => {
    const srv = http.createServer((req, res) => {
      const u = decodeURIComponent(req.url.split('?')[0]);
      if (extra[u]) {
        const e = extra[u]();
        res.writeHead(200, { 'content-type': e.type || 'text/html; charset=utf-8', 'cache-control': 'no-store' });
        res.end(e.body);
        return;
      }
      const file = path.join(root, u === '/' ? 'index.html' : u);
      if (!file.startsWith(root) || !fs.existsSync(file) || fs.statSync(file).isDirectory()) { res.writeHead(404); res.end('없음'); return; }
      res.writeHead(200, { 'content-type': TYPES[path.extname(file)] || 'application/octet-stream', 'cache-control': 'no-store' });
      fs.createReadStream(file).pipe(res);
    });
    srv.listen(0, '127.0.0.1', () => resolve({ port: srv.address().port, close: () => srv.close() }));
  });
}

/* EDGE_PORT가 있으면 새로 띄우지 않고 그 포트에 떠 있는 브라우저에 붙는다.
   셰이더를 처음 컴파일하는 데 30초쯤 걸리므로, 여러 시험을 이어 돌릴 때는 하나를 띄워 두고 쓰는 편이 훨씬 빠르다 */
export async function startBrowser(outDir, extra = []) {
  const shared = +process.env.EDGE_PORT || 0;
  const port = shared || 9300 + Math.floor(Math.random() * 600);
  const dir = path.join(outDir, 'edge-' + port);
  if (!shared) fs.mkdirSync(dir, { recursive: true });
  const args = ['--headless=new', '--remote-debugging-port=' + port, '--user-data-dir=' + dir, '--disable-extensions', '--no-first-run',
    '--no-default-browser-check', '--mute-audio', '--autoplay-policy=no-user-gesture-required', '--window-size=1280,800',
    '--disable-background-timer-throttling', '--disable-renderer-backgrounding', '--disable-backgrounding-occluded-windows', ...extra, 'about:blank'];
  const proc = shared ? null : spawn(EDGE, args, { stdio: 'ignore' });
  /* 자식 프로세스까지 끝낸다. 남으면 메모리를 쥐고 있어 다음 시험이 느려진다 */
  const kill = () => { if (!proc) return; try { if (process.platform === 'win32') execFileSync('taskkill', ['/PID', String(proc.pid), '/T', '/F'], { stdio: 'ignore' }); else proc.kill(); } catch { /* 이미 끝남 */ } };
  let info = null;
  for (let k = 0; k < 80 && !info; k++) {
    await sleep(150);
    try { info = await (await fetch('http://127.0.0.1:' + port + '/json/version')).json(); } catch { /* 아직 안 떴다 */ }
  }
  if (!info) { kill(); throw new Error(shared ? `EDGE_PORT=${shared}에 브라우저가 없습니다` : 'Edge가 뜨지 않았습니다'); }
  const ws = new WebSocket(info.webSocketDebuggerUrl);
  await new Promise((res, rej) => { ws.onopen = res; ws.onerror = rej; });
  let id = 0;
  const pending = new Map(), listeners = [];
  ws.onmessage = ev => {
    const m = JSON.parse(ev.data);
    if (m.id && pending.has(m.id)) {
      const p = pending.get(m.id);
      pending.delete(m.id);
      if (m.error) p.rej(new Error(m.error.message)); else p.res(m.result);
    } else listeners.forEach(l => l(m));
  };
  ws.onclose = () => { for (const p of pending.values()) p.rej(new Error('브라우저와 연결이 끊겼습니다')); pending.clear(); }; // 브라우저가 죽으면 끝없이 기다리지 않는다
  const send = (method, params = {}, sessionId) => new Promise((res, rej) => {
    if (ws.readyState !== 1) { rej(new Error('브라우저와 연결이 끊겼습니다')); return; }
    const i = ++id;
    pending.set(i, { res, rej });
    ws.send(JSON.stringify({ id: i, method, params, sessionId }));
  });
  return {
    send, onEvent: f => listeners.push(f), port,
    tabs: [], contexts: [], // 이 시험이 연 것. 함께 쓰는 브라우저에서는 이것만 닫는다
    async close() {
      if (shared) {
        for (const targetId of this.tabs) await send('Target.closeTarget', { targetId }).catch(() => {});
        for (const browserContextId of this.contexts) await send('Target.disposeBrowserContext', { browserContextId }).catch(() => {});
        ws.close();
        return;
      }
      kill();
      try { ws.close(); } catch { /* 이미 닫힘 */ }
      await sleep(400);
      try { fs.rmSync(dir, { recursive: true, force: true }); } catch { /* 잠긴 파일은 둔다 */ }
    }
  };
}

/* 방 서버(server 폴더의 npm run dev)에 방을 열고 부호를 받는다. rules = { mode, size, cards, start } (start: 시작 칩, 시험할 때만 된다) */
export async function makeRoom(rules = {}, port = 8787) {
  const r = await fetch(`http://127.0.0.1:${port}/rooms`, { method: 'POST', headers: { origin: 'http://127.0.0.1:1', 'content-type': 'application/json' }, body: JSON.stringify(rules) });
  if (!r.ok) throw new Error('방을 열지 못함 ' + r.status);
  return (await r.json()).code;
}
/* 첫 화면에서 곧바로 그 방에 앉는다 */
export async function sit(tab, code, name = '준영') {
  await tab.waitFor('window.M7 && M7.ready === true', 60000);
  await tab.eval(`(M7.me.name = ${JSON.stringify(name)}, M7.save.tipInvite = M7.save.tipZoom = 1, M7.enterRoom('${code}'))`);
  await tab.waitFor(`M7.state().screen === 'room'`, 20000);
}

/* alone이면 저장소를 따로 쓰는 새 창으로 연다 (서로 다른 사람처럼) */
export async function newTab(br, { width = 1280, height = 800, mobile = false, dpr = 1, url, alone = false }) {
  const ctx = alone ? await br.send('Target.createBrowserContext') : {};
  const { targetId } = await br.send('Target.createTarget', { url: 'about:blank', ...ctx, ...(alone ? { newWindow: true } : {}) });
  br.tabs.push(targetId); if (ctx.browserContextId) br.contexts.push(ctx.browserContextId);
  const { sessionId } = await br.send('Target.attachToTarget', { targetId, flatten: true });
  const s = (m, p) => br.send(m, p, sessionId);
  const logs = [];
  br.onEvent(m => {
    if (m.sessionId !== sessionId) return;
    if (m.method === 'Runtime.exceptionThrown') {
      const d = m.params.exceptionDetails;
      if (!(d.url || '').startsWith('chrome-extension://')) logs.push('예외: ' + ((d.exception && d.exception.description) || d.text));
    } else if (m.method === 'Runtime.consoleAPICalled' && (m.params.type === 'error' || m.params.type === 'warning')) {
      const fr = m.params.stackTrace && m.params.stackTrace.callFrames[0];
      if (fr && fr.url.startsWith('chrome-extension://')) return;
      logs.push(m.params.type + ': ' + m.params.args.map(a => a.value || a.description || '').join(' '));
    } else if (m.method === 'Log.entryAdded' && m.params.entry.level === 'error') {
      if (!/favicon/.test(m.params.entry.url || '')) logs.push('기록: ' + m.params.entry.text + ' ' + (m.params.entry.url || ''));
    }
  });
  await s('Page.enable');
  await s('Runtime.enable');
  await s('Log.enable');
  await s('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor: dpr, mobile });
  if (mobile) await s('Emulation.setTouchEmulationEnabled', { enabled: true, maxTouchPoints: 5 });
  const tab = {
    s, sessionId, targetId, logs, width, height,
    async eval(expr) {
      const r = await s('Runtime.evaluate', { expression: expr, returnByValue: true, awaitPromise: true });
      if (r.exceptionDetails) {
        const d = r.exceptionDetails;
        throw new Error('페이지 오류: ' + ((d.exception && d.exception.description) || d.text) + '\n  ← ' + expr.slice(0, 200));
      }
      return r.result.value;
    },
    async waitFor(expr, timeout = 15000, step = 80) {
      const t0 = Date.now();
      for (;;) {
        const v = await tab.eval(expr);
        if (v) return v;
        if (Date.now() - t0 > timeout) throw new Error('기다리다 지침: ' + expr.slice(0, 160));
        await sleep(step);
      }
    },
    async shot(file) {
      const r = await s('Page.captureScreenshot', { format: 'png' });
      fs.writeFileSync(file, Buffer.from(r.data, 'base64'));
      return file;
    },
    async click(x, y) {
      await s('Input.dispatchMouseEvent', { type: 'mouseMoved', x, y });
      await s('Input.dispatchMouseEvent', { type: 'mousePressed', x, y, button: 'left', clickCount: 1 });
      await s('Input.dispatchMouseEvent', { type: 'mouseReleased', x, y, button: 'left', clickCount: 1 });
    },
    async drag(x0, y0, x1, y1, steps = 8) {
      await s('Input.dispatchMouseEvent', { type: 'mousePressed', x: x0, y: y0, button: 'left', clickCount: 1 });
      for (let k = 1; k <= steps; k++) {
        await s('Input.dispatchMouseEvent', { type: 'mouseMoved', x: x0 + (x1 - x0) * k / steps, y: y0 + (y1 - y0) * k / steps, button: 'left', buttons: 1 });
      }
      await s('Input.dispatchMouseEvent', { type: 'mouseReleased', x: x1, y: y1, button: 'left', clickCount: 1 });
    },
    async tap(x, y) {
      await s('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x, y, id: 1 }] });
      await sleep(40);
      await s('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
    },
    async close() { try { await br.send('Target.closeTarget', { targetId }); } catch { /* 이미 닫힘 */ } }
  };
  if (url) await s('Page.navigate', { url });
  return tab;
}
