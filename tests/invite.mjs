/* 함께하기의 손길 시험: 방 만들기, 초대 링크로 들어가기, 시간 초과, 돌아오기, 끊겼다 잇기, 나가기.
   먼저 server 폴더에서 npm run dev 를 켜 둔다.  node tests/invite.mjs [--port=8787]
   제한 시간을 줄여 빨리 보려면: npm run dev -- --var 'TIMING:{"turn":7000}' */
import path from 'node:path';
import fs from 'node:fs';
import { fileURLToPath } from 'node:url';
import { serve, startBrowser, newTab, sleep } from './cdp.mjs';
const here = path.dirname(fileURLToPath(import.meta.url)), root = path.join(here, '..'), out = path.join(here, 'out');
fs.mkdirSync(out, { recursive: true });
let fails = 0;
const ok = (c, m) => { console.log((c ? '  ✓ ' : '  ✗ ') + m); if (!c) fails++; };
const port = (process.argv.find(a => a.startsWith('--port=')) || '--port=8787').slice(7);
const srv = await serve(root), home = `http://127.0.0.1:${srv.port}/index.html?q=low&port=${port}`;
const br = await startBrowser(out, ['--enable-unsafe-swiftshader', '--ignore-gpu-blocklist', '--enable-gpu']);
const phone = { width: 390, height: 844, mobile: true, dpr: 2, alone: true };
const tap = (t, id) => t.eval(`document.getElementById('${id}').click()`);
const buttons = t => t.eval(`[...document.querySelectorAll('#actions .act b')].map(b => b.textContent)`);
try {
  const a = await newTab(br, { ...phone, url: home });
  await a.waitFor('window.M7 && M7.ready === true', 60000);
  ok(await a.eval(`!document.getElementById('go-room').hidden`), '첫 화면에 함께하기가 있다');
  await tap(a, 'go-room'); await sleep(400); await a.shot(path.join(out, 'invite-make.png'));
  await tap(a, 'room-go'); ok(await a.eval(`!document.getElementById('room-error').hidden`), '이름이 없으면 알려 준다');
  await a.eval(`document.getElementById('room-name').value = '준영<b>'; document.querySelector('[data-mode=hilo]').click()`);
  await tap(a, 'room-go');
  await a.waitFor(`M7.state().screen === 'room'`, 20000);
  const link = await a.eval(`location.href`), code = new URL(link).searchParams.get('room');
  ok(/^[a-z2-9]{8}$/.test(code), '주소에 방이 적힌다: ' + code);
  ok((await a.eval(`M7.state().mode`)) === 'hilo', '고른 게임으로 열린다');
  ok((await a.eval(`M7.T.game.players[0].name`)) === '준영b', '이름에서 꺾쇠를 뺀다');
  await a.waitFor('M7.state().picking', 20000); await sleep(1200); await a.shot(path.join(out, 'invite-pick.png'));
  ok(await a.eval(`document.getElementById('my-clock').classList.contains('on')`), '남은 시간 막대가 보인다');

  const b = await newTab(br, { ...phone, url: `${home}&room=${code}` });
  await b.waitFor('window.M7 && M7.ready === true', 60000);
  ok(await b.eval(`!document.getElementById('sheet-room').hidden && document.getElementById('room-title').textContent === '초대받은 방'`), '초대 링크를 열면 이름부터 묻는다');
  await b.shot(path.join(out, 'invite-join.png'));
  await b.eval(`document.getElementById('room-name').value = '하나'`); await tap(b, 'room-go');
  await b.waitFor(`M7.state().screen === 'room'`, 20000); await sleep(700);
  ok(await b.eval(`M7.T.watching === true`), '판이 도는 중에는 구경한다'); await b.shot(path.join(out, 'invite-watch.png'));
  ok(await b.eval(`M7.R.hid.flat().every(id => id >= 100)`), '구경하는 사람에게는 덮은 카드를 알리지 않는다');
  await a.waitFor(`/2명/.test(document.getElementById('invite-count').textContent)`, 5000); ok(true, '먼저 있던 사람에게 두 명으로 보인다');

  // 준영은 손을 놓는다: 카드 고르기와 차례가 시간 초과로 넘어가고, 두 번이면 AI가 대신 둔다
  await a.waitFor(`M7.T && M7.T.away`, 90000, 300); ok(true, '두 번 시간을 넘기면 AI가 대신 둔다');
  await a.waitFor(`[...document.querySelectorAll('#actions .act b')].some(b => b.textContent === '자리로 돌아오기')`, 20000); await a.shot(path.join(out, 'invite-away.png'));
  await a.eval(`document.querySelector('#actions .act').click()`);
  await a.waitFor(`!M7.T.away`, 5000); ok(true, '자리로 돌아온다');

  // 하나는 다음 판부터 앉아 직접 고른다
  await b.waitFor(`!M7.T.watching && M7.state().picking`, 120000, 200); ok(true, '다음 판부터 앉는다');
  await b.eval(`(() => { const c = document.querySelectorAll('#me-cards .mc'); c[0].click(); c[1].click(); })()`); await sleep(200);
  ok((await buttons(b)).includes('확인'), '카드를 고르면 확인이 나온다');
  await b.eval(`[...document.querySelectorAll('#actions .act')].find(x => x.textContent.includes('확인')).click()`);
  ok(await b.eval(`M7.R.hid[0].every(id => id < 100) && M7.R.hid.slice(1).flat().every(id => id >= 100)`), '내 카드만 보인다');
  const seat = await b.eval(`M7.T.game.players.map(p => p.human)`); ok(seat.filter(Boolean).length === 2, '사람 둘이 앉아 있다');

  // 끊겼다 이어지기
  await b.eval(`M7.room.ws.close()`); await sleep(300);
  await b.waitFor(`M7.room && M7.room.ws.readyState === 1 && M7.T && !M7.T.watching`, 15000); ok(true, '끊겨도 저절로 다시 이어진다');
  ok(await b.eval(`!M7.R || M7.R.folded[0] || M7.R.hid[0].every(id => id < 100)`), '이어지면 내 카드가 그대로 있다');

  // 나가기
  await tap(b, 'menu-quit');
  await b.waitFor(`M7.state().screen === 'title'`, 10000); ok(!(await b.eval('location.href')).includes('room='), '나가면 첫 화면으로 가고 주소에서 방이 빠진다');
  await a.waitFor(`M7.T.game.players.filter(p => p.human).length === 1`, 5000); ok(true, '남은 사람에게 나간 것이 보인다');

  // 없는 방
  const c = await newTab(br, { ...phone, url: `${home}&room=zzzzzzzz` });
  await c.waitFor('window.M7 && M7.ready === true', 60000);
  await c.eval(`document.getElementById('room-name').value = '길손'`); await tap(c, 'room-go');
  await c.waitFor(`/없는 방/.test(document.getElementById('room-error').textContent)`, 10000); ok(true, '없는 방이면 알려 준다');
  // 혼자 하는 테이블도 그대로 된다
  await c.eval(`M7.ui.closeSheet('sheet-room'); void M7.startTable('seven', 0)`); await c.waitFor(`M7.state().screen === 'table' && M7.seated.length === 4`, 10000); ok(true, '혼자 하는 테이블은 네 자리');
  for (const [n, t] of [['준영', a], ['하나', b], ['길손', c]]) ok(!t.logs.length, n + '의 화면에 오류가 없다 ' + t.logs.slice(0, 3).join(' | '));
} catch (e) { fails++; console.log('  ✗ ' + e.message); } finally { await br.close(); srv.close(); }
console.log(fails ? '실패 ' + fails : '모두 통과');
process.exit(fails ? 1 : 0);
