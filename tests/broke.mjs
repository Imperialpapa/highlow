/* 칩이 떨어졌을 때의 손길 시험: 그만하고 나가기, 새 칩으로 계속하기, AI의 아웃, 새 AI 상대 부르기.
   시작 칩을 참가비와 같게 줄여 한 판에 모두 건다. 먼저 server 폴더에서 npm run dev 를 켜 둔다.  node tests/broke.mjs */
import path from 'node:path';
import fs from 'node:fs';
import { fileURLToPath } from 'node:url';
import { serve, startBrowser, newTab, makeRoom, sit, sleep } from './cdp.mjs';
const here = path.dirname(fileURLToPath(import.meta.url)), root = path.join(here, '..'), out = path.join(here, 'out');
fs.mkdirSync(out, { recursive: true });
let fails = 0;
const t0 = Date.now(), ok = (c, m) => { console.log((c ? '  ✓ ' : '  ✗ ') + m + ` (${((Date.now() - t0) / 1000).toFixed(0)}초)`); if (!c) fails++; };
const srv = await serve(root), br = await startBrowser(out, ['--enable-unsafe-swiftshader', '--ignore-gpu-blocklist', '--enable-gpu']);
try {
  const t = await newTab(br, { width: 390, height: 844, mobile: true, dpr: 1, alone: true, url: `http://127.0.0.1:${srv.port}/index.html?q=low` });
  const st = () => t.eval('M7.state()'), choose = label => t.eval(`[...document.querySelectorAll('#ask-buttons button')].find(b => b.textContent.includes('${label}')).click()`);
  await t.waitFor('window.M7 && M7.ready === true', 60000);
  await t.eval(`(window.prompt = (_, url) => { window.copied = url; return null; }, navigator.clipboard.writeText = async url => { window.copied = url; })`); // 복사 권한이 없는 시험용 브라우저가 입력창을 띄우고 멈추지 않게
  /* 판을 두다가 물음창이 뜨면 그 제목을 돌려준다 */
  const untilAsk = async (ms = 60000) => {
    for (const end = Date.now() + ms; Date.now() < end; await sleep(100)) {
      const s = await st(); if (s.asking) return s.asking;
      if (s.picking && !s.buttons.length) await t.eval(`document.querySelector('#me-cards .mc').click()`);
      else if (s.buttons.length) await t.eval(`[...document.querySelectorAll('#actions .act')].at(-1).click()`);
    }
    throw new Error('물음창이 뜨지 않음 ' + JSON.stringify(await st()));
  };
  // 여섯 명이 한 판에 모두 걸면 여섯에 다섯 번은 내가 바닥난다
  let title = '';
  for (let k = 0; k < 6 && !/떨어졌습니다/.test(title); k++) { if (k) await t.eval('M7.toTitle()'); await sit(t, await makeRoom({ size: 6, cards: 3, start: 100 })); title = await untilAsk(); }
  ok(title === '칩이 모두 떨어졌습니다', '칩이 떨어지면 계속할지 묻는다'); await t.shot(path.join(out, 'broke-more.png'));
  ok(await t.eval(`document.title.startsWith('●') || document.title.length > 0`) && (await t.eval(`document.querySelectorAll('.plate.gone').length`)) === 4, '함께 바닥난 AI 넷은 자리를 떴다');
  await choose('그만하고'); await t.waitFor(`M7.state().screen === 'title'`, 8000); ok(true, '그만하면 첫 화면으로 간다');
  await sleep(1500); await t.eval(`document.getElementById('go-seven').click()`); await sleep(500);
  ok(/^칩이 떨어졌으니 새 칩/.test(await t.eval(`document.getElementById('room-chips').textContent`)), '다음에는 새 칩으로 시작한다고 알려 준다'); await t.eval(`M7.ui.closeSheet('sheet-room')`);

  // 둘이서: 지면 새 칩으로 계속하고, 이기면 새 상대를 부른다. 이긴 칩이 쌓이면 한 판에 바닥나지 않으므로 둘 다 겪을 때까지 새 방에서 한 판씩 한다
  const seen = new Set();
  for (let k = 0; k < 14 && seen.size < 2; k++) {
    if (k) await t.eval('M7.toTitle()'); await sit(t, await makeRoom({ size: 2, cards: 3, start: 100 }));
    const q = await untilAsk(), lost = /떨어졌/.test(q), hand = (await st()).hand; if (seen.has(lost)) continue; seen.add(lost);
    if (lost) { await choose('새 칩으로'); await t.waitFor(`M7.state().hand > ${hand} && M7.state().chips[0] + M7.state().pot > 0`, 15000); ok(true, '새 칩으로 계속한다'); continue; }
    ok(q === '상대가 모두 떠났습니다' && (await t.eval(`!M7.seated[1].root.visible && !!document.querySelector('.plate.gone')`)), '바닥난 AI는 아웃되어 자리를 뜬다'); await t.shot(path.join(out, 'broke-alone.png'));
    await choose('초대 링크'); await sleep(400); ok((await st()).asking !== '' && /\?room=[a-z2-9]{8}$/.test(await t.eval('window.copied')), '초대 링크를 보내도 창은 남아 있다'); await t.shot(path.join(out, 'broke-invite.png'));
    await choose('새 AI'); await t.waitFor(`M7.state().hand > ${hand} && M7.seated[1].root.visible`, 15000); ok(true, '새 AI 상대가 앉아 다음 판을 한다');
  }
  ok(seen.size === 2, '이긴 경우와 진 경우를 모두 겪었다');
  ok(!t.logs.length, '화면에 오류가 없다 ' + t.logs.slice(0, 3).join(' | '));
} catch (e) { fails++; console.log('  ✗ ' + e.message); } finally { await br.close(); srv.close(); }
console.log(fails ? '실패 ' + fails : '모두 통과');
process.exit(fails ? 1 : 0);
