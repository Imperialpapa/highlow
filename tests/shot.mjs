/* 화면 찍기: node tests/shot.mjs 이름 [가로x세로] [-p] [--q=mid] [--eval="식"] [--wait=ms] */
import path from 'node:path';
import fs from 'node:fs';
import { fileURLToPath } from 'node:url';
import { serve, startBrowser, newTab, sleep } from './cdp.mjs';
const here = path.dirname(fileURLToPath(import.meta.url)), root = path.join(here, '..'), out = path.join(here, 'out');
fs.mkdirSync(out, { recursive: true });
const arg = k => (process.argv.find(a => a.startsWith('--' + k + '=')) || '').slice(k.length + 3);
const name = process.argv[2] || 'shot';
const size = (process.argv.find(a => /^\d+x\d+$/.test(a)) || '1280x800').split('x').map(Number);
const mobile = process.argv.includes('-p');
const srv = await serve(root);
const br = await startBrowser(out, ['--enable-unsafe-swiftshader', '--ignore-gpu-blocklist', '--enable-gpu']);
try {
  const tab = await newTab(br, { width: size[0], height: size[1], mobile, dpr: mobile ? 2 : 1, url: 'http://127.0.0.1:' + srv.port + '/index.html?' + (arg('query') || 'q=' + (arg('q') || 'high')) });
  await tab.waitFor('window.M7 && M7.ready === true', 30000);
  const evals = process.argv.filter(a => a.startsWith('--eval=')).map(a => a.slice(7));
  for (const e of evals) console.log('→', JSON.stringify(await tab.eval(e)));
  await sleep(+(arg('wait') || 1500));
  const evals2 = process.argv.filter(a => a.startsWith('--then=')).map(a => a.slice(7));
  for (const e of evals2) { console.log('→', JSON.stringify(await tab.eval(e))); await sleep(+(arg('wait2') || 600)); }
  const file = path.join(out, name + '.png');
  await tab.shot(file);
  console.log(file);
  console.log('gl:', await tab.eval("(()=>{const g=M7.stage.renderer.getContext();const e=g.getExtension('WEBGL_debug_renderer_info');return e?g.getParameter(e.UNMASKED_RENDERER_WEBGL):'?'})()"));
  if (tab.logs.length) console.log('기록:\n  ' + [...new Set(tab.logs)].slice(0, 30).join('\n  '));
} finally {
  await br.close();
  srv.close();
}
