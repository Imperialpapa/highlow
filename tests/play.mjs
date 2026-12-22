/* 이어 찍기: node tests/play.mjs 이름 [가로x세로] [-p] [--room=seven,6,4] [--query="q=mid&auto=1"] --times=3,6,10 [--eval="식"]
   --room=게임,인원,처음 카드: 그런 방을 열어 앉는다 (먼저 server 폴더에서 npm run dev). auto=1이면 저절로 둔다 */
import path from 'node:path';
import fs from 'node:fs';
import { fileURLToPath } from 'node:url';
import { serve, startBrowser, newTab, makeRoom, sit, sleep } from './cdp.mjs';
const here = path.dirname(fileURLToPath(import.meta.url)), root = path.join(here, '..'), out = path.join(here, 'out');
fs.mkdirSync(out, { recursive: true });
const arg = k => (process.argv.find(a => a.startsWith('--' + k + '=')) || '').slice(k.length + 3);
const name = process.argv[2] || 'play';
const size = (process.argv.find(a => /^\d+x\d+$/.test(a)) || '1280x800').split('x').map(Number);
const mobile = process.argv.includes('-p');
const times = (arg('times') || '3').split(',').map(Number);
const srv = await serve(root);
const br = await startBrowser(out, ['--enable-unsafe-swiftshader', '--ignore-gpu-blocklist', '--enable-gpu']);
try {
  const tab = await newTab(br, { width: size[0], height: size[1], mobile, dpr: mobile ? 2 : 1, url: 'http://127.0.0.1:' + srv.port + '/index.html?' + (arg('query') || 'q=high') });
  await tab.waitFor('window.M7 && M7.ready === true', 30000);
  if (arg('room')) { const [mode, n, cards] = arg('room').split(','); await sit(tab, await makeRoom({ mode, size: +n, cards: +cards })); }
  const t0 = Date.now();
  for (const e of process.argv.filter(a => a.startsWith('--eval=')).map(a => a.slice(7))) console.log('→', JSON.stringify(await tab.eval(e)));
  for (let i = 0; i < times.length; i++) {
    const waitMs = times[i] * 1000 - (Date.now() - t0);
    if (waitMs > 0) await sleep(waitMs);
    for (const e of process.argv.filter(a => a.startsWith('--at' + i + '=')).map(a => a.slice(('--at' + i + '=').length))) console.log('→', JSON.stringify(await tab.eval(e)));
    const file = path.join(out, `${name}-${i}.png`);
    await tab.shot(file);
    console.log(times[i] + 's', JSON.stringify(await tab.eval('M7.state()')));
  }
  if (tab.logs.length) console.log('기록:\n  ' + [...new Set(tab.logs)].slice(0, 30).join('\n  '));
} finally {
  await br.close();
  srv.close();
}
