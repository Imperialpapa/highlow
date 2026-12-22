/* 사람의 손길 시험: 첫 화면에서 시작하기, 인원과 처음 카드 고르기, 내 차례 알림, 초대 링크로 들어가기, 시간 초과, 돌아오기, 끊겼다 잇기, 나가기, 이어지는 칩.
   먼저 server 폴더에서 제한 시간을 줄여 켜 둔다: npm run dev -- --var 'TIMING:{"turn":7000}'
   node tests/invite.mjs [--port=8787] */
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
const phone = { width: 390, height: 844, mobile: true, dpr: 1, alone: true };
const tap = (t, id) => t.eval(`document.getElementById('${id}').click()`);
const text = (t, id) => t.eval(`document.getElementById('${id}').textContent`);
const shown = (t, id) => t.eval(`!document.getElementById('${id}').hidden`);
const buttons = t => t.eval(`[...document.querySelectorAll('#actions .act b')].map(b => b.textContent)`);
const name = (t, s) => t.eval(`document.getElementById('room-name').value = '${s}'`);
try {
  const a = await newTab(br, { ...phone, url: home });
  await a.waitFor('window.M7 && M7.ready === true', 60000);
  ok(await a.eval(`!!document.getElementById('go-seven') && !!document.getElementById('go-hilo') && !document.getElementById('go-room')`), '첫 화면에는 세븐 포커와 하이로우만 있다');
  await tap(a, 'go-hilo'); await sleep(400); await a.shot(path.join(out, 'invite-make.png'));
  const picked = () => a.eval(`[...document.querySelectorAll('#room-rules [aria-checked=true]')].map(b => b.dataset.v).join()`);
  ok((await text(a, 'room-title')) === '하이로우' && (await picked()) === '6,4', '처음에는 여섯 명, 넉 장이 골라져 있다');
  await tap(a, 'room-go'); ok(await shown(a, 'room-error'), '닉네임이 없으면 알려 준다');
  await name(a, '준영<b>'); await a.eval(`document.querySelector('#room-size [data-v="3"]').click(); document.querySelector('#room-cards [data-v="3"]').click()`);
  ok((await picked()) === '3,3', '세 명, 석 장으로 바꾼다');
  await tap(a, 'room-go');
  await a.waitFor(`M7.state().screen === 'room'`, 20000);
  const code = new URL(await a.eval(`location.href`)).searchParams.get('room');
  ok(/^[a-z2-9]{8}$/.test(code), '주소에 방이 적힌다: ' + code);
  ok(await a.eval(`M7.state().mode === 'hilo' && M7.state().size === 3 && M7.T.cards === 3`), '고른 게임과 인원, 카드 수로 열린다');
  ok((await a.eval(`M7.T.game.players[0].name`)) === '준영b', '이름에서 꺾쇠를 뺀다');

  // 내 차례 알림
  await a.waitFor('M7.state().picking', 20000); await sleep(300);
  ok((await a.eval(`document.querySelectorAll('#me-cards .mc').length`)) === 3, '석 장에서 고른다');
  ok(await a.eval(`document.body.classList.contains('mine') && document.getElementById('my-clock').classList.contains('on') && /초$/.test(document.getElementById('my-clock').lastElementChild.textContent)`), '테두리가 빛나고 남은 시간이 보인다');
  ok((await text(a, 'call')) === '카드를 고르세요', '무엇을 할 차례인지 크게 뜬다');
  await a.waitFor(`document.title.startsWith('●')`, 3000); ok(true, '창 제목도 깜박인다'); await a.shot(path.join(out, 'invite-pick.png'));

  // 하나가 화면을 여는 동안 준영은 계속 두다가, 하나가 준비되면 새 판의 카드를 고르는 데서 멈춘다. 그래야 컴퓨터가 느려도 하나는 늘 판이 도는 중에 들어온다
  let ready = false;
  const host = (async () => {
    for (;;) {
      const s = await a.eval(`(() => { const bs = [...document.querySelectorAll('#actions .act')], ok = bs.find(x => x.textContent.startsWith('확인')); if (M7.state().picking && !ok) return 'pick'; (ok || bs.find(x => /^(체크|콜|하이|자리로)/.test(x.textContent)) || bs[0])?.click(); return ''; })()`);
      if (s === 'pick') { if (ready) return; await a.eval(`document.querySelectorAll('#me-cards .mc')[1].click()`); }
      await sleep(250);
    }
  })();
  const b = await newTab(br, { ...phone, url: `${home}&room=${code}` });
  await b.waitFor('window.M7 && M7.ready === true', 60000);
  ok((await shown(b, 'sheet-room')) && (await text(b, 'room-title')) === '초대받은 방' && !(await shown(b, 'room-rules')), '초대 링크를 열면 닉네임만 묻는다');
  await b.shot(path.join(out, 'invite-join.png'));
  await name(b, '하나'); ready = true; await host; await tap(b, 'room-go');
  await b.waitFor(`M7.state().screen === 'room'`, 20000); await sleep(700);
  ok(await b.eval(`M7.T.watching === true`), '판이 도는 중에는 구경한다'); await b.shot(path.join(out, 'invite-watch.png'));
  await b.waitFor(`M7.R && !M7.R.shown && M7.R.open.flat().length >= 2 && M7.R.hid.every((h, s) => !h.length || M7.R.open[s].length)`, 15000); // 모두가 펼칠 카드를 뒤집은 뒤에 본다 (뒤집는 동안에는 곧 펼칠 카드의 번호가 덮은 카드 사이에 잠깐 섞인다)
  { const h = await b.eval(`JSON.stringify({ hid: M7.R.hid, open: M7.R.open })`); ok(JSON.parse(h).hid.flat().every(id => id >= 100), '구경하는 사람에게는 덮은 카드를 알리지 않는다 ' + h); }
  await a.waitFor(`/2명/.test(document.getElementById('invite-count').textContent)`, 5000); ok(true, '먼저 있던 사람에게 두 명으로 보인다');

  // 준영은 손을 놓는다: 카드 고르기와 차례가 시간 초과로 넘어가고, 두 번이면 AI가 대신 둔다
  await a.waitFor(`M7.T && M7.T.away`, 90000, 300); ok(true, '두 번 시간을 넘기면 AI가 대신 둔다');
  await a.waitFor(`[...document.querySelectorAll('#actions .act b')].some(b => b.textContent === '자리로 돌아오기')`, 20000); await a.shot(path.join(out, 'invite-away.png'));
  ok(await a.eval(`!document.body.classList.contains('mine') && !document.title.startsWith('●')`), '대신 두는 동안에는 부르지 않는다');
  await a.eval(`document.querySelector('#actions .act').click()`);
  await a.waitFor(`!M7.T.away`, 5000); ok(true, '자리로 돌아온다');

  // 하나는 다음 판부터 앉아 직접 고른다
  await b.waitFor(`!M7.T.watching && M7.state().picking`, 120000, 200); ok(true, '다음 판부터 앉는다');
  await b.eval(`document.querySelectorAll('#me-cards .mc')[1].click()`); await sleep(200);
  ok((await buttons(b)).includes('확인'), '펼칠 카드를 고르면 확인이 나온다');
  await b.eval(`[...document.querySelectorAll('#actions .act')].find(x => x.textContent.includes('확인')).click()`);
  await b.waitFor(`M7.R.open[0].length > 0`, 15000); await sleep(500);
  ok(await b.eval(`M7.R.hid[0].every(id => id < 100) && M7.R.hid.slice(1).flat().every(id => id >= 100)`), '내 카드만 보인다');
  ok((await b.eval(`M7.T.game.players.filter(p => p.human).length`)) === 2, '사람 둘이 앉아 있다');

  // 끊겼다 이어지기
  await b.eval(`M7.room.ws.close()`); await sleep(300);
  await b.waitFor(`M7.room && M7.room.ws.readyState === 1 && M7.T && !M7.T.watching`, 15000); ok(true, '끊겨도 저절로 다시 이어진다');
  ok(await b.eval(`!M7.R || M7.R.folded[0] || M7.R.hid[0].every(id => id < 100)`), '이어지면 내 카드가 그대로 있다');

  // 나가면 칩이 남고, 다음에 이어서 쓴다
  await tap(b, 'menu-quit');
  await b.waitFor(`M7.state().screen === 'title'`, 10000); ok(!(await b.eval('location.href')).includes('room='), '나가면 첫 화면으로 가고 주소에서 방이 빠진다');
  await a.waitFor(`M7.T.game.players.filter(p => p.human).length === 1 || M7.T.game.players.some(p => p.human && p.away)`, 5000); ok(true, '남은 사람에게 나간 것이 보인다');
  await b.waitFor(`/^하나님의 칩 [\\d,]+$/.test(document.getElementById('title-chips').textContent)`, 8000); ok(true, '첫 화면에 ' + (await text(b, 'title-chips')));
  await tap(b, 'go-seven'); await sleep(200); ok(/^지난번에 남은 칩/.test(await text(b, 'room-chips')) && (await b.eval(`document.getElementById('room-name').value`)) === '하나', '다시 시작할 때 닉네임과 칩이 이어진다: ' + (await text(b, 'room-chips')));
  await b.shot(path.join(out, 'invite-again.png'));

  // 없는 방
  await b.s('Page.navigate', { url: `${home}&room=zzzzzzzz` }); await sleep(500);
  await b.waitFor('window.M7 && M7.ready === true', 60000);
  await tap(b, 'room-go');
  await b.waitFor(`/없는 방/.test(document.getElementById('room-error').textContent)`, 10000); ok(true, '없는 방이면 알려 준다');
  for (const [n, t] of [['준영', a], ['하나', b]]) ok(!t.logs.length, n + '의 화면에 오류가 없다 ' + t.logs.slice(0, 3).join(' | '));
} catch (e) { fails++; console.log('  ✗ ' + e.message); } finally { await br.close(); srv.close(); }
console.log(fails ? '실패 ' + fails : '모두 통과');
process.exit(fails ? 1 : 0);
