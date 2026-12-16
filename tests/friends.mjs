/* 함께하는 방을 브라우저 여럿으로 돌려 본다. 먼저 server 폴더에서 npm run dev 를 켜 둔다.
   node tests/friends.mjs [이름] [가로x세로] [-p] [--mode=hilo] [--people=2] [--times=5,12,30] [--hands=3] */
import path from 'node:path';
import fs from 'node:fs';
import { fileURLToPath } from 'node:url';
import { serve, startBrowser, newTab, sleep } from './cdp.mjs';
const here = path.dirname(fileURLToPath(import.meta.url)), root = path.join(here, '..'), out = path.join(here, 'out');
fs.mkdirSync(out, { recursive: true });
const arg = (k, d) => (process.argv.find(a => a.startsWith('--' + k + '=')) || '').slice(k.length + 3) || d;
const name = process.argv[2] && !process.argv[2].startsWith('-') ? process.argv[2] : 'friends';
const size = (process.argv.find(a => /^\d+x\d+$/.test(a)) || '1280x800').split('x').map(Number), mobile = process.argv.includes('-p');
const mode = arg('mode', 'seven'), people = +arg('people', 2), times = arg('times', '6,14').split(',').map(Number), hands = +arg('hands', 0);
const NAMES = ['준영', '하나', '두리', '세찬', '네모', '다섯이'];
const srv = await serve(root), base = `http://127.0.0.1:${srv.port}/index.html?q=${arg('q', mobile ? 'mid' : 'high')}`;
const br = await startBrowser(out, ['--enable-unsafe-swiftshader', '--ignore-gpu-blocklist', '--enable-gpu']);
let bad = 0;
try {
  const made = await (await fetch('http://127.0.0.1:8787/rooms', { method: 'POST', headers: { origin: 'http://127.0.0.1:' + srv.port, 'content-type': 'application/json' }, body: JSON.stringify({ mode }) })).json();
  console.log('방', made);
  const tabs = [];
  for (let i = 0; i < people; i++) {
    const tab = await newTab(br, { width: size[0], height: size[1], mobile, dpr: mobile ? 2 : 1, alone: true, url: `${base}${i || !process.argv.includes('--me') ? '&auto=1' : ''}&room=${made.code}&name=${encodeURIComponent(NAMES[i])}` });
    await tab.waitFor('window.M7 && M7.ready === true', 60000);
    if (process.argv.includes('--me') && !i) { await tab.eval(`document.getElementById('room-name').value = '${NAMES[0]}'; document.getElementById('room-go').click()`); }
    await tab.waitFor('M7.state().screen === "room"', 30000);
    tabs.push(tab);
  }
  const t0 = Date.now();
  for (let i = 0; i < times.length; i++) {
    const ms = times[i] * 1000 - (Date.now() - t0); if (ms > 0) await sleep(ms);
    for (let k = 0; k < Math.min(tabs.length, +arg('shots', 1)); k++) await tabs[k].shot(path.join(out, `${name}-${k}-${i}.png`));
    for (const t of tabs) console.log(times[i] + 's', JSON.stringify(await t.eval('M7.state()')));
  }
  if (hands) {
    const last = Date.now() + hands * 100000;
    while (Date.now() < last && (await tabs[0].eval('M7.state().hand')) <= hands) await sleep(1000);
    const st = await Promise.all(tabs.map(t => t.eval('M7.state()')));
    console.log('끝', JSON.stringify(st));
    if (st.some(s => s.hand <= hands)) { bad++; console.log('✗ 판이 나아가지 않음'); }
  }
  for (const t of tabs) if (t.logs.length) { bad++; console.log('기록:\n  ' + [...new Set(t.logs)].slice(0, 20).join('\n  ')); }
} finally { await br.close(); srv.close(); }
console.log(bad ? '문제 있음' : '문제 없음');
process.exit(bad ? 1 : 0);
