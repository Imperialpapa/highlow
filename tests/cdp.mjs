/* 머리 없는 Edge를 개발자 도구 규약으로 조종하는 작은 도구 (다른 폴더에 기대지 않는다) */
import { spawn } from 'node:child_process';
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

export async function startBrowser(outDir, extra = []) {
  const port = 9300 + Math.floor(Math.random() * 600);
  const dir = path.join(outDir, 'edge-' + port);
  fs.mkdirSync(dir, { recursive: true });
  const args = ['--headless=new', '--remote-debugging-port=' + port, '--user-data-dir=' + dir, '--disable-extensions', '--no-first-run',
    '--no-default-browser-check', '--mute-audio', '--autoplay-policy=no-user-gesture-required', '--window-size=1280,800',
    '--disable-background-timer-throttling', '--disable-renderer-backgrounding', '--disable-backgrounding-occluded-windows', ...extra, 'about:blank'];
  const proc = spawn(EDGE, args, { stdio: 'ignore' });
  let info = null;
  for (let k = 0; k < 80 && !info; k++) {
    await sleep(150);
    try { info = await (await fetch('http://127.0.0.1:' + port + '/json/version')).json(); } catch { /* 아직 안 떴다 */ }
  }
  if (!info) { proc.kill(); throw new Error('Edge가 뜨지 않았습니다'); }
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
  const send = (method, params = {}, sessionId) => new Promise((res, rej) => {
    const i = ++id;
    pending.set(i, { res, rej });
    ws.send(JSON.stringify({ id: i, method, params, sessionId }));
  });
  return {
    send, onEvent: f => listeners.push(f), port,
    close: async () => {
      try { await Promise.race([send('Browser.close'), sleep(1500)]); } catch { /* 이미 닫힘 */ }
      try { ws.close(); } catch { /* 이미 닫힘 */ }
      try { proc.kill(); } catch { /* 이미 끝남 */ }
      await sleep(400);
      try { fs.rmSync(dir, { recursive: true, force: true }); } catch { /* 잠긴 파일은 둔다 */ }
    }
  };
}

/* alone이면 저장소를 따로 쓰는 새 창으로 연다 (서로 다른 사람처럼) */
export async function newTab(br, { width = 1280, height = 800, mobile = false, dpr = 1, url, alone = false }) {
  const ctx = alone ? await br.send('Target.createBrowserContext') : {};
  const { targetId } = await br.send('Target.createTarget', { url: 'about:blank', ...ctx, ...(alone ? { newWindow: true } : {}) });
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
