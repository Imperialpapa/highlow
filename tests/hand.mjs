/* 손으로 하는 판: 카드 고르기와 베팅 단추를 눌러 보며 찍는다. 먼저 server 폴더에서 npm run dev 를 켜 둔다.
   node tests/hand.mjs [-p] [--mode=hilo] [--size=6] [--cards=3] [--q=high] */
import path from 'node:path';
import fs from 'node:fs';
import { fileURLToPath } from 'node:url';
import { serve, startBrowser, newTab, makeRoom, sit, sleep } from './cdp.mjs';
const here = path.dirname(fileURLToPath(import.meta.url)), root = path.join(here, '..'), out = path.join(here, 'out');
fs.mkdirSync(out, { recursive: true });
const arg = k => (process.argv.find(a => a.startsWith('--' + k + '=')) || '').slice(k.length + 3);
const mobile = process.argv.includes('-p'), size = mobile ? [390, 844] : [1280, 800], tag = (mobile ? 'hp' : 'hd') + (arg('mode') || '');
const srv = await serve(root);
const br = await startBrowser(out, ['--enable-unsafe-swiftshader', '--ignore-gpu-blocklist', '--enable-gpu']);
try {
  const tab = await newTab(br, { width: size[0], height: size[1], mobile, dpr: mobile ? 2 : 1, alone: true, url: 'http://127.0.0.1:' + srv.port + '/index.html?q=' + (arg('q') || 'high') });
  const n = +(arg('cards') || 4);
  await sit(tab, await makeRoom({ mode: arg('mode'), size: +(arg('size') || 6), cards: n }));
  const st = () => tab.eval('M7.state()');
  await tab.waitFor('M7.state().picking', 30000);
  await sleep(700);
  await tab.shot(path.join(out, tag + '-pick0.png'));
  // 내 카드의 화면 위치. 넉 장이면 버릴 카드부터, 석 장이면 펼칠 카드만 고른다
  const pts = await tab.eval(`(()=>{const R=M7.R,S=M7.stage;return R.hid[0].map(id=>{const v=M7.cards.get(id).mesh.position.clone().project(S.camera);return [Math.round((v.x*.5+.5)*S.width),Math.round((-v.y*.5+.5)*S.height)]})})()`);
  console.log('카드 위치', JSON.stringify(pts));
  if (n > 3) { await tab.tap(pts[0][0], pts[0][1]); await sleep(500); }
  await tab.tap(pts[2][0], pts[2][1]); await sleep(700);
  await tab.shot(path.join(out, tag + '-pick1.png'));
  console.log('고른 뒤', JSON.stringify(await st()));
  await tab.eval(`[...document.querySelectorAll('#actions .act')].find(b=>b.textContent.includes('확인')).click()`);
  await tab.waitFor('M7.state().buttons.length > 0 && !M7.state().picking', 40000);
  await sleep(500);
  await tab.shot(path.join(out, tag + '-bet.png'));
  console.log('베팅', JSON.stringify(await st()));
  // 끝까지: 콜이나 체크만 누른다. 선언이 나오면 하이
  let shots = 0;
  for (let i = 0; i < 400; i++) {
    const s = await st();
    if (s.hand >= 2 || s.asking) break;
    if (s.buttons.length) {
      const pick = await tab.eval(`(()=>{const bs=[...document.querySelectorAll('#actions .act')];const b=bs.find(x=>/^(콜|체크|하이)/.test(x.textContent))||bs[0];const t=b.textContent;b.click();return t})()`);
      console.log('  누름:', pick, '· 판돈', s.pot, '· 단계', s.street);
    }
    if (s.phase === 'show' && shots < 3) { await sleep(shots === 0 ? 1500 : 900); await tab.shot(path.join(out, tag + '-show' + shots + '.png')); shots++; }
    await sleep(250);
  }
  console.log('끝', JSON.stringify(await st()));
  if (tab.logs.length) console.log('기록:\n  ' + [...new Set(tab.logs)].slice(0, 30).join('\n  '));
} finally {
  await br.close();
  srv.close();
}
