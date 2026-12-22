/* 휴대폰 손길: 아래 카드 띠를 눌러 고르기, 두 손가락으로 키우기, 한 손가락으로 옮기기, 원래 크기로.
   먼저 server 폴더에서 npm run dev 를 켜 둔다.  node tests/pinch.mjs [--q=high] */
import path from 'node:path';
import fs from 'node:fs';
import { fileURLToPath } from 'node:url';
import { serve, startBrowser, newTab, makeRoom, sit, sleep } from './cdp.mjs';
const here = path.dirname(fileURLToPath(import.meta.url)), root = path.join(here, '..'), out = path.join(here, 'out');
fs.mkdirSync(out, { recursive: true });
const srv = await serve(root);
const br = await startBrowser(out, ['--enable-unsafe-swiftshader', '--ignore-gpu-blocklist', '--enable-gpu']);
let bad = 0;
const check = (name, ok, extra = '') => { console.log((ok ? '  통과 ' : '  실패 ') + name + (extra ? ' · ' + extra : '')); if (!ok) bad++; };
try {
  const q = (process.argv.find(a => a.startsWith('--q=')) || '--q=high').slice(4);
  const tab = await newTab(br, { width: 390, height: 844, mobile: true, dpr: 2, alone: true, url: 'http://127.0.0.1:' + srv.port + '/index.html?q=' + q });
  const touch = (type, pts) => tab.s('Input.dispatchTouchEvent', { type, touchPoints: pts.map((p, i) => ({ x: p[0], y: p[1], id: i + 1 })) });
  const view = () => tab.eval('JSON.parse(JSON.stringify(M7.view))');
  await sit(tab, await makeRoom());
  await tab.waitFor('M7.state().picking', 30000);
  await sleep(600);

  // 1. 아래 카드 띠를 눌러 버릴 카드와 펼칠 카드를 고른다
  const strip = await tab.eval(`[...document.querySelectorAll('#me-cards .mc')].map(b=>{const r=b.getBoundingClientRect();return [Math.round(r.left+r.width/2),Math.round(r.top+r.height/2),Math.round(r.width)]})`);
  console.log('카드 띠', JSON.stringify(strip));
  check('고를 때 카드 띠에 넉 장', strip.length === 4);
  await tab.tap(strip[1][0], strip[1][1]); await sleep(400);
  await tab.tap(strip[3][0], strip[3][1]); await sleep(500);
  const marks = await tab.eval(`[...document.querySelectorAll('#me-cards .mc')].map(b=>b.textContent)`);
  check('띠를 눌러 버림과 펼침이 정해짐', marks[1] === '버림' && marks[3] === '펼침', JSON.stringify(marks));
  await tab.shot(path.join(out, 'pz-pick.png'));
  await tab.eval(`[...document.querySelectorAll('#actions .act')].find(b=>b.textContent.includes('확인')).click()`);
  await tab.waitFor('M7.state().buttons.length > 0 && !M7.state().picking', 40000);
  await sleep(400);
  await tab.shot(path.join(out, 'pz-bet.png'));

  // 2. 두 손가락을 벌려 키운다 (가운데 195, 330)
  await touch('touchStart', [[165, 330], [225, 330]]);
  for (let k = 1; k <= 10; k++) { await touch('touchMove', [[165 - k * 6, 330], [225 + k * 6, 330]]); await sleep(16); }
  await touch('touchEnd', []);
  await sleep(300);
  let v = await view();
  check('벌리면 커짐', v.z > 2.5, 'z=' + v.z.toFixed(2));
  check('원래 크기로 단추가 보임', await tab.eval(`!document.getElementById('btn-zoom').hidden`));
  await tab.shot(path.join(out, 'pz-zoom.png'));

  // 3. 키운 화면을 한 손가락으로 끈다. 얼굴 살피기가 켜지면 안 된다
  const before = await view();
  await touch('touchStart', [[195, 400]]);
  for (let k = 1; k <= 8; k++) { await touch('touchMove', [[195 + k * 10, 400 + k * 6]]); await sleep(16); }
  await touch('touchEnd', []);
  await sleep(300);
  v = await view();
  check('끌면 옮겨짐', v.ox < before.ox - 5 && v.oy < before.oy - 5, `ox ${before.ox.toFixed(0)}→${v.ox.toFixed(0)}, oy ${before.oy.toFixed(0)}→${v.oy.toFixed(0)}`);
  await tab.shot(path.join(out, 'pz-pan.png'));

  // 4. 두 손가락을 오므리면 다시 작아지고, 1배보다 작아지지 않는다
  await touch('touchStart', [[75, 330], [315, 330]]);
  for (let k = 1; k <= 10; k++) { await touch('touchMove', [[75 + k * 11, 330], [315 - k * 11, 330]]); await sleep(16); }
  await touch('touchEnd', []);
  await sleep(300);
  v = await view();
  check('오므리면 1배로 돌아옴', Math.abs(v.z - 1) < 0.01 && Math.abs(v.ox) < 1 && Math.abs(v.oy) < 1, 'z=' + v.z.toFixed(2));
  check('1배에서는 단추가 숨음', await tab.eval(`document.getElementById('btn-zoom').hidden`));

  // 5. 다시 키운 뒤 단추로 되돌린다. 키운 채로도 베팅 단추가 눌린다
  await touch('touchStart', [[165, 500], [225, 500]]);
  for (let k = 1; k <= 6; k++) { await touch('touchMove', [[165 - k * 6, 500], [225 + k * 6, 500]]); await sleep(16); }
  await touch('touchEnd', []);
  await sleep(300);
  check('다시 커짐', (await view()).z > 1.5);
  const zr = await tab.eval(`(()=>{const r=document.getElementById('btn-zoom').getBoundingClientRect();return [r.left+r.width/2,r.top+r.height/2]})()`);
  await tab.tap(zr[0], zr[1]); await sleep(300);
  check('단추로 원래 크기', (await view()).z === 1);
  const s0 = await tab.eval('M7.state()');
  const btn = await tab.eval(`(()=>{const b=[...document.querySelectorAll('#actions .act')].find(x=>/^(콜|체크)/.test(x.textContent));const r=b.getBoundingClientRect();return [r.left+r.width/2,r.top+r.height/2,b.textContent]})()`);
  await tab.tap(btn[0], btn[1]); await sleep(600);
  const s1 = await tab.eval('M7.state()');
  check('베팅 단추가 눌림 (' + btn[2] + ')', s1.buttons.length === 0 || s1.street !== s0.street || s1.pot !== s0.pot, `판돈 ${s0.pot}→${s1.pot}`);
  console.log(tab.logs.length ? '기록:\n  ' + [...new Set(tab.logs)].slice(0, 20).join('\n  ') : '콘솔 오류 없음');
  console.log(bad ? `실패 ${bad}개` : '모두 통과');
} finally {
  await br.close(); srv.close();
}
process.exit(bad ? 1 : 0);
