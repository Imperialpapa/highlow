/* 미드나잇 세븐: 판을 이끄는 곳. 무대, 인물, 카드, 칩, 소리를 한 판의 흐름으로 엮는다 */
import * as THREE from 'three';
import { Stage } from './scene.js';
import { Character } from './character.js';
import { CAST } from './cast.js';
import { CardSet } from './cards3d.js';
import { Chips } from './chips3d.js';
import { FX } from './fx.js';
import { Sound } from './audio.js';
import { UI } from './ui.js';
import { Game, ACTION_NAME } from './engine.js';
import * as AI from './ai.js';
import { evalHigh, evalLow, rankOf, rankStr, CAT } from './rules.js';
import { TABLES, START_ANTES, GOAL_ANTES, LINES, lineOf } from './lines.js';
import { seatSpot, seatFwd, seatPos, setSpread } from './layout.js';
import { clock, tickClock, wait, rand, pick, chance, clamp, damp, lerp, fmt, TAU } from './util.js';

const qs = new URLSearchParams(location.search);
const V = (x = 0, y = 0, z = 0) => new THREE.Vector3(x, y, z);
const $ = id => document.getElementById(id);
const AUTO = qs.has('auto');
const MODE_NAME = { seven: '세븐 포커', hilo: '하이로우' };
const VOWEL_OPEN = { A: 0.8, E: 0.5, EO: 0.6, O: 0.5, U: 0.3, EU: 0.2, I: 0.25 };

/* ---------- 저장 ---------- */
const SAVE_KEY = 'midnight7.v1';
const save = { seven: 0, hilo: 0, opts: { music: 50, sfx: 70, voice: 'babble', speed: 1, quality: 'auto' } };
try {
  const s = JSON.parse(localStorage.getItem(SAVE_KEY) || 'null');
  if (s) { save.seven = clamp(s.seven | 0, 0, TABLES.length); save.hilo = clamp(s.hilo | 0, 0, TABLES.length); Object.assign(save.opts, s.opts || {}); }
} catch { /* 저장소를 못 쓰는 곳에서는 이번 접속 동안만 기억한다 */ }
const persist = () => { try { localStorage.setItem(SAVE_KEY, JSON.stringify(save)); } catch { /* 위와 같음 */ } };

/* ---------- 무대와 도구 ---------- */
const coarse = matchMedia('(pointer: coarse)').matches;
const quality = ['high', 'mid', 'low'].includes(qs.get('q')) ? qs.get('q') : save.opts.quality !== 'auto' ? save.opts.quality : coarse ? 'mid' : 'high';
const stage = new Stage($('stage'), quality);
stage.fovHeld = true;
const cards = new CardSet(stage.scene, quality), chips = new Chips(stage.scene), fx = new FX(stage.scene, quality), snd = new Sound(), ui = new UI();
ui.onSound = k => snd[k] && snd[k]();
stage.onFirework = () => snd.boom(0);
ui.cardSource = id => cards.faceImage(id, 150);
ui.onCard = id => { if (picker && picker.ids.includes(id)) picker.pick(id); };

const POT = V(0, 0, -0.04), SHOE = V(0.47, 0.075, -0.45);
let T = null;        // 지금 앉은 테이블
let R = null;        // 지금 판의 화면 상태
let seated = [null, null, null, null];
let picker = null;   // 카드 고르기
let portrait = false, viewShift = 0;
const view = { z: 1, ox: 0, oy: 0 }; // 두 손가락으로 키운 화면: 배율과, 보이는 네모의 왼쪽 위
let baseSpeed = +qs.get('speed') || save.opts.speed || 1;

/* ---------- 카메라 ---------- */
const cam = { pos: V(), look: V(), fov: 50, home: { pos: V(0, 0.62, 1.62), look: V(0, 0.2, -0.55), fov: 50 }, mode: 'title', seat: 0, shake: 0, holdUntil: 0, back: null, t: 0, snap: true };
const probe = new THREE.PerspectiveCamera();

/* 세 사람의 머리부터 내 카드까지가 빈 화면 띠에 꼭 맞게 들어오는 눈높이와 화각을 찾는다 */
function solveHome(aspect, half) {
  const p = clamp((1.25 - aspect) / 0.75);
  const pos = V(0, lerp(0.64, 1.1, p), lerp(1.66, 1.84, p));
  const s3 = seatPos(3), s2 = seatPos(2);
  const pts = [
    { p: V(s3.x + 0.3, 0.4, s3.z), axis: 'x' }, { p: V(0.3, 0.03, 0.86), axis: 'x' },
    { p: V(0, 1.04, s2.z), axis: 'top' }, { p: V(s3.x, 1.04, s3.z), axis: 'top' },
    { p: V(0, 0, 0.93), axis: 'bot' },
  ];
  let best = null;
  for (let i = 0; i <= 34; i++) {
    const look = V(0, 0.1, lerp(-1.4, 0.6, i / 34));
    probe.position.copy(pos); probe.lookAt(look); probe.updateMatrixWorld(); probe.matrixWorldInverse.copy(probe.matrixWorld).invert();
    let need = 0;
    for (const c of pts) {
      const v = c.p.clone().applyMatrix4(probe.matrixWorldInverse), d = -v.z;
      if (d < 0.1) { need = 99; break; }
      need = Math.max(need, c.axis === 'x' ? Math.abs(v.x) / d / (aspect * 0.95) : c.axis === 'top' ? v.y / d / (half * 0.97) : -v.y / d / (half * 0.97));
    }
    if (!best || need < best.need) best = { need, look };
  }
  cam.home.pos.copy(pos); cam.home.look.copy(best.look);
  cam.home.fov = clamp(THREE.MathUtils.radToDeg(2 * Math.atan(best.need)), 26, 86);
}

function layoutCamera() {
  stage.setSize();
  const h = stage.height, a = stage.aspect;
  portrait = a < 0.85;
  const topPx = 60, botPx = a < 1 ? Math.round((stage.width - 44) * 0.2) + 122 : 112; // 세로 화면: 내 카드 띠 + 족보 줄 + 단추 한 줄
  const top = 1 - (2 * topPx) / h, bot = -1 + (2 * botPx) / h;
  viewShift = Math.round(((top + bot) / 2) * h / 2);
  solveHome(a, (top - bot) / 2);
  clampView(); applyViewOffset();
}
/* 화면의 일부만 크게 그린다. 사진을 확대하듯 움직이므로 이름표와 말풍선도 그대로 따라온다 */
function applyViewOffset() {
  const c = stage.camera, W = stage.width, H = stage.height;
  if (T) c.setViewOffset(W, H, view.ox, view.oy + viewShift, W / view.z, H / view.z); else c.clearViewOffset();
  c.updateProjectionMatrix();
}
function clampView() {
  const W = stage.width, H = stage.height;
  view.z = clamp(view.z, 1, 3);
  view.ox = clamp(view.ox, 0, W - W / view.z); view.oy = clamp(view.oy, 0, H - H / view.z);
  $('btn-zoom').hidden = !(T && view.z > 1.02);
}
/* 화면의 (mx, my)에 있던 곳이 배율 z로 (mx2, my2)에 오게 한다 */
function zoomAt(mx, my, z, mx2 = mx, my2 = my) {
  const fx0 = view.ox + mx / view.z, fy0 = view.oy + my / view.z;
  view.z = clamp(z, 1, 3);
  view.ox = fx0 - mx2 / view.z; view.oy = fy0 - my2 / view.z;
  clampView(); applyViewOffset();
}
function resetView() { view.z = 1; view.ox = view.oy = 0; clampView(); applyViewOffset(); }

const headOf = s => { const p = seatPos(s), f = seatFwd(s); return V(p.x + f.x * 0.06, 0.7, p.z + f.z * 0.06); };

function viewFor(mode, seat) {
  const h = cam.home;
  if (mode === 'title') {
    const a = Math.sin(cam.t * 0.1) * 0.8, r = portrait ? 2.5 : 2.3;
    return { pos: V(Math.sin(a) * r, 0.92 + Math.sin(cam.t * 0.17) * 0.1, Math.cos(a) * r), look: V(portrait ? 0 : -0.62, portrait ? 0.42 : 0.3, -0.45), fov: portrait ? 66 : 42 };
  }
  if (mode === 'focus' && seat) {
    // 차례인 사람 쪽으로 다가간다. 그동안 내 패는 아래쪽 작은 카드로 볼 수 있다
    const aim = headOf(seat).lerp(seatSpot(seat, 0.42, 0, 0.04), 0.5);
    return { pos: h.pos.clone().lerp(aim, portrait ? 0.13 : 0.18), look: h.look.clone().lerp(aim, portrait ? 0.55 : 0.8), fov: h.fov * (portrait ? 0.72 : 0.6) };
  }
  if (mode === 'close' && seat) {
    const head = headOf(seat), look = head.clone(); look.y -= portrait ? 0.0 : 0.03;
    const pos = h.pos.clone().lerp(head, 0.34); pos.y = lerp(h.pos.y, head.y, 0.6);
    return { pos, look, fov: h.fov * (portrait ? 0.34 : 0.3) };
  }
  if (mode === 'pot') return { pos: h.pos.clone().lerp(POT, 0.16), look: h.look.clone().lerp(POT, 0.6), fov: h.fov * 0.84 };
  if (mode === 'party') { const a = Math.sin(cam.t * 0.5) * 0.35; return { pos: V(Math.sin(a) * 2.2, h.pos.y + 0.15, Math.cos(a) * 2.2 - 0.2), look: h.look, fov: Math.min(84, h.fov * 1.08) }; }
  return h;
}
function camTo(mode, seat = 0) { if (cam.holdUntil) { cam.back = { mode, seat }; return; } cam.mode = mode; cam.seat = seat; }
function camPeek(mode, seat, hold) { if (!cam.holdUntil) cam.back = { mode: cam.mode, seat: cam.seat }; cam.holdUntil = clock.real + hold; cam.mode = mode; cam.seat = seat; }
function tickCam(dt) {
  cam.t += dt;
  if (cam.holdUntil && clock.real > cam.holdUntil) { cam.holdUntil = 0; cam.mode = cam.back.mode; cam.seat = cam.back.seat; }
  const g = viewFor(cam.mode, cam.seat), k = cam.snap ? 1 : 1 - Math.exp(-dt * (cam.mode === 'title' ? 1.4 : 3.6));
  cam.pos.lerp(g.pos, k); cam.look.lerp(g.look, k); cam.fov = lerp(cam.fov, g.fov, k); cam.snap = false;
  cam.shake = damp(cam.shake, 0, 6, dt);
  const c = stage.camera;
  c.position.copy(cam.pos);
  c.position.x += Math.sin(cam.t * 0.31) * 0.006 + rand(-1, 1) * cam.shake * 0.012;
  c.position.y += Math.sin(cam.t * 0.23) * 0.004 + rand(-1, 1) * cam.shake * 0.012;
  c.lookAt(cam.look);
  if (Math.abs(c.fov - cam.fov) > 0.005) { c.fov = cam.fov; c.updateProjectionMatrix(); }
}

const tmpV = V();
function toScreen(v) {
  tmpV.copy(v).project(stage.camera);
  return { x: (tmpV.x * 0.5 + 0.5) * stage.width, y: (-tmpV.y * 0.5 + 0.5) * stage.height, ok: tmpV.z < 1 && tmpV.z > -1 };
}

/* ---------- 자리 위의 위치들 ---------- */
const myScale = () => (portrait ? 1.5 : 1.2); // 내 카드는 크게 놓는다. 세로 화면에서 넉 장이 한 줄에 들어가는 한도가 1.5배쯤이다
const stackPos = s => (s === 0 ? (portrait ? seatSpot(0, 0.56, 0.4) : seatSpot(0, 0.14, 0.45)) : seatSpot(s, 0.14, -0.22));
const betPos = s => (s === 0 ? (portrait ? seatSpot(0, 0.56, -0.38) : seatSpot(0, 0.56, 0)) : seatSpot(s, 0.55, 0.02)); // 세로 화면: 가운데는 판돈 글자 자리라 왼쪽에 건다
const stackTop = s => stackPos(s).setY(0.05);

function oppOpen(s, k, n) {
  const spacing = n > 4 ? 0.05 : 0.072;
  const p = seatSpot(s, 0.33, -(k - (n - 1) / 2) * spacing, 0.056);
  const d = V(cam.home.pos.x - p.x, 0, cam.home.pos.z - p.z).normalize();
  p.addScaledVector(d, 0.0016 * k); p.y += 0.0005 * k;
  return { pos: p, yaw: Math.atan2(d.x, d.z), tilt: 0.95, flip: 0 };
}
function oppHidden(s, k) {
  const f = seatFwd(s);
  return { pos: seatSpot(s, 0.12, 0.15 + k * 0.03, 0.002 + k * 0.0014), yaw: Math.atan2(f.x, f.z) + Math.PI + (k - 1) * 0.1, tilt: 0, flip: Math.PI };
}
function myTilt(z, y) { return clamp(Math.PI / 2 - Math.atan2(cam.home.pos.y - y, cam.home.pos.z - z), 0.55, 1.02); }
function myHidden(k, n) {
  const S = myScale(), fwd = 0.018 + 0.048 * S, tilt = myTilt(seatSpot(0, fwd).z, 0.06);
  return { pos: seatSpot(0, fwd, (k - (n - 1) / 2) * 0.097 * S, 0.005 + Math.sin(tilt) * 0.062 * S), yaw: 0, tilt, flip: 0, scale: S };
}
function myOpen(k, n) {
  const S = myScale();
  return { pos: seatSpot(0, 0.2 + 0.15 * S, (k - (n - 1) / 2) * 0.098 * S, 0.004 + Math.sin(0.32) * 0.062 * S + k * 0.0004), yaw: 0, tilt: 0.32, flip: 0, scale: S };
}
const poseHidden = (s, k, n) => (s === 0 ? myHidden(k, n) : oppHidden(s, k));
const poseOpen = (s, k, n) => (s === 0 ? myOpen(k, n) : oppOpen(s, k, n));

function relayout(s, dur = 0.24, skip = null) {
  const jobs = [];
  R.hid[s].forEach((id, k) => { if (id !== skip) jobs.push(cards.get(id).move(poseHidden(s, k, R.hid[s].length), dur)); });
  R.open[s].forEach((id, k) => { if (id !== skip) jobs.push(cards.get(id).move(poseOpen(s, k, R.open[s].length), dur)); });
  return Promise.all(jobs);
}
function dealOne(id, pose) {
  const c = cards.get(id);
  c.place({ pos: SHOE, yaw: -0.75, flip: Math.PI });
  snd.card();
  return c.move(pose, 0.36, { arc: 0.1 });
}
function muckPose() { const n = R.muck++; return { pos: V(0.33 + rand(-0.03, 0.03), 0.003 + n * 0.0013, -0.33 + rand(-0.03, 0.03)), yaw: rand(TAU), tilt: 0, flip: Math.PI, scale: 1 }; }

/* ---------- 인물 ---------- */
function seatCast(ids) {
  for (const c of seated) c && c.dispose();
  seated = [null, null, null, null];
  ids.forEach((id, i) => { const c = new Character(CAST[id], i + 1); stage.scene.add(c.root); seated[i + 1] = c; });
}
const fast = () => clock.scale > baseSpeed * 1.5;

/* 말하기: 말풍선, 입 모양, 목소리 */
function say(s, key, { p = 1, text = null, force = false } = {}) {
  const ch = seated[s];
  if (!ch || (fast() && !force) || Math.random() > p) return Promise.resolve();
  const line = text || lineOf(ch.def.id, key);
  if (!line) return Promise.resolve();
  const sec = line.length / (ch.def.voice.rate || 6.5) + 1.5;
  ui.bubble(s, ch.def.name, line, sec / Math.max(1, clock.scale));
  const spoken = snd.speak(line, ch.def.voice);
  return ch.say(line, v => { if (!spoken) snd.babble(ch.def.voice, VOWEL_OPEN[v] || 0.5); });
}

/* 버릇: 패가 좋은지 나쁜지가 얼굴과 몸짓에 새어 나온다. feeling = strong | medium | weak | bluff */
function tell(s, feeling) {
  const ch = seated[s], id = ch.def.id;
  let did = false;
  switch (id) {
    case 'eunha': if (feeling === 'strong' ? chance(0.7) : chance(0.04)) { ch.setMood('smug', 0.8, 1.6); did = true; } break;
    case 'han': if (feeling === 'strong' ? chance(0.75) : chance(0.06)) { ch.gesture('touchFace', { x: -0.05, y: 0.66, hold: 0.9 }); ch.setMood('thinking', 0.4, 1.2); did = true; } break;
    case 'jay': if (feeling === 'bluff' ? chance(0.8) : chance(0.08)) { ch.lookAt('away', 2.6); ch.setMood('poker', 0.5, 2); did = true; } else if (feeling === 'strong') ch.lookAt('player', 2.5); break;
    case 'sodam': ch.setMood({ strong: 'excited', medium: 'thinking', weak: 'worried', bluff: 'nervous' }[feeling], 0.95, 2.4); did = true; break;
    case 'seo': if (feeling === 'strong' ? chance(0.5) : chance(0.05)) { ch.setMood('suspicious', 0.4, 1.4); did = true; } break;
    default: break; // 백 사장은 말로 드러난다
  }
  if (did) return;
  if (Math.random() > ch.def.play.face) ch.setMood({ strong: 'confident', medium: 'thinking', weak: 'worried', bluff: 'tense' }[feeling], 0.55, 1.5);
  else ch.setMood(chance(0.6) ? 'poker' : 'thinking', 0.6, 1.5);
}

/* 새 카드를 받았을 때의 반응: 승산이 얼마나 달라졌나 */
function reactToCards() {
  for (let s = 1; s <= 3; s++) {
    const p = T.game.players[s], ch = seated[s];
    if (!p.inHand || p.folded) continue;
    const ctx = T.game.aiCtx(p), ratio = AI.estimate(ctx, 90).win * (ctx.opps.length + 1), d = ratio - (R.ratio[s] ?? ratio);
    R.ratio[s] = ratio;
    if (Math.abs(d) < 0.22) continue;
    const leak = Math.random() > ch.def.play.face * 0.9, k = clamp(Math.abs(d) * 1.2, 0.35, 1);
    ch.lookAt('cards', 0.8);
    if (!leak) { ch.setMood('poker', 0.5, 1.2); continue; }
    ch.setMood(d > 0 ? (ch.def.id === 'sodam' ? 'excited' : 'happy') : ch.def.id === 'jay' || ch.def.id === 'baek' ? 'annoyed' : 'worried', k * (ch.def.id === 'seo' ? 0.4 : 0.8), 1.4);
    if (Math.abs(d) > 0.5) say(s, d > 0 ? 'good' : 'bad', { p: 0.4 });
  }
}

/* 컴퓨터가 고민하는 시간 */
async function aiThink(s, d) {
  const ch = seated[s], mind = d.mind, kind = d.plan;
  const feeling = mind.bluff ? 'bluff' : mind.strength;
  R.mind[s] = mind;
  const big = kind === 'half' || kind === 'full' || d.toCall > d.pot * 0.3;
  if (!fast()) camTo('focus', s);
  ch.lookAt(chance(0.5) ? 'cards' : 'pot', 0.7);
  let t = rand(0.5, 0.95) + (big ? rand(0.45, 0.95) : 0);
  tell(s, feeling);
  if (t > 1.35 && chance(0.4)) { say(s, 'think', { p: 0.7 }); if (chance(0.5)) ch.gesture('think', { hold: t * 0.7 }); }
  await wait(t);
}

function actLine(s, d) {
  const ch = seated[s], id = ch.def.id, mind = d.mind || {}, raise = d.raised;
  let key = d.allIn ? 'allin' : d.kind, p = raise ? 0.9 : d.kind === 'call' ? 0.6 : 0.4;
  if (id === 'baek' && raise) { if (mind.bluff ? chance(0.78) : chance(0.12)) { key = 'bluff'; p = 1; } }
  else if (mind.bluff && raise && chance(0.3) && LINES[id].bluff.length) { key = 'bluff'; p = 1; }
  else if (mind.strength === 'strong' && raise && chance(0.2)) key = 'strong';
  return say(s, key, { p });
}

/* 얼굴을 눌러 가까이서 살핀다 */
function stare(s) {
  const ch = seated[s];
  if (!ch || !T || clock.real < (T.stareAt[s] || 0)) return;
  T.stareAt[s] = clock.real + 3.4;
  camPeek('close', s, 2.9);
  ch.lookAt('player', 3);
  const m = R && R.mind[s];
  if (m && !R.folded[s] && R.phase === 'bet') tell(s, m.bluff ? 'bluff' : m.strength);
  else ch.setMood({ sodam: 'shy', jay: 'smug', seo: 'flirt', eunha: 'suspicious', han: 'happy', baek: 'grin' }[ch.def.id], 0.7, 2.4);
  if (ch.def.id === 'jay' && chance(0.4)) ch.winkOnce();
  say(s, 'stare', { p: 0.45 });
}

/* 판과 판 사이, 차례를 기다리는 동안의 자잘한 움직임 */
let lifeAt = 3;
function lifeTick() {
  if (clock.real < lifeAt) return;
  lifeAt = clock.real + rand(3.2, 6.5);
  const list = [1, 2, 3].filter(s => seated[s] && !(R && R.turn === s));
  if (!list.length) return;
  const s = pick(list), ch = seated[s], id = ch.def.id, r = Math.random();
  if (ch.talk) return;
  if (!T) { // 첫 화면: 서로 떠들고 논다
    const other = seated[pick([1, 2, 3].filter(x => x !== s))];
    if (r < 0.3) { ch.lookAt('point', 2.2, other.headWorld(V())); ch.setMood(pick(['happy', 'grin', 'smug', 'laugh']), 0.7, 2); }
    else if (r < 0.5) { ch.gesture('riffle', { at: stackPos(s), n: 2 }); ch.lookAt('chips', 1.2); }
    else if (r < 0.65) ch.gesture(pick(['think', 'cross', 'shrug']), { hold: 1.6 });
    else if (r < 0.8) { ch.lookAt('player', 2.5); ch.setMood(pick(['confident', 'flirt', 'suspicious', 'happy']), 0.6, 2.2); }
    else ch.lookAt('away', 1.6);
    return;
  }
  if (R && R.turn > 0 && R.turn !== s && r < 0.4) ch.lookAt('point', 1.6, headOf(R.turn));
  else if (r < 0.55 && !(R && R.folded[s])) { ch.gesture('riffle', { at: stackPos(s), n: 2, onTap: () => !fast() && snd.chip(0, 0.35) }); ch.lookAt('chips', 1); }
  else if (r < 0.68 && (id === 'eunha' || id === 'seo' || id === 'sodam')) ch.gesture('hair', { hold: 1 });
  else if (r < 0.8 && R && R.folded[s]) ch.gesture('cross', { hold: 2.5 });
  else if (r < 0.9) ch.lookAt('pot', 1.2);
}

/* ---------- 화면 글자 갱신 ---------- */
function partialName(ids) {
  const cnt = new Map();
  for (const c of ids) cnt.set(rankOf(c), (cnt.get(rankOf(c)) || 0) + 1);
  const g = [...cnt].sort((a, b) => b[1] - a[1] || b[0] - a[0]);
  if (!g.length) return '';
  if (g[0][1] === 4) return rankStr(g[0][0]) + ' 포카드';
  if (g[0][1] === 3) return rankStr(g[0][0]) + ' 트리플';
  if (g[0][1] === 2) return g[1] && g[1][1] === 2 ? rankStr(g[0][0]) + '·' + rankStr(g[1][0]) + ' 투페어' : rankStr(g[0][0]) + ' 원페어';
  return rankStr(g[0][0]) + ' 탑';
}
function updateMyHand() {
  if (!R || R.folded[0]) { ui.setMyHand(R && R.folded[0] ? '다이' : ''); ui.setMyCards([], []); return; }
  const ids = [...R.hid[0], ...R.open[0]];
  ui.setMyCards(R.hid[0], R.open[0], !!picker);
  if (R.open[0].length === 0) { ui.setMyHand(''); return; }
  let html = ids.length >= 5 ? evalHigh(ids).name : partialName(ids);
  if (T.mode === 'hilo' && ids.length >= 5) html += `<em>로우 ${evalLow(ids).name}</em>`;
  ui.setMyHand(html);
}
function updatePlates() {
  for (let s = 1; s <= 3; s++) { const p = T.game.players[s]; ui.setPlate(s, { chips: p.chips, open: R && !R.shown ? R.open[s] : undefined }); }
  ui.setMe(T.game.players[0].chips);
}
function setStacks() { for (let s = 0; s <= 3; s++) chips.setPile('s' + s, T.game.players[s].chips, stackPos(s), 'stack', seatFwd(s)); }
function tension() {
  const g = T.game, hot = g.pot > g.ante * 70 || g.players.some(p => p.inHand && !p.folded && p.allIn);
  const m = hot ? 'tense' : 'normal';
  if (stage.moodName !== m) { stage.setMood(m); snd.setMood(m); }
}

/* ---------- 사람의 선택 ---------- */
function chooseStart(ids) {
  if (AUTO) return wait(0.3).then(() => AI.chooseStart(ids, T.mode, { skill: 0.7, aggr: 0.5 }));
  return new Promise(res => {
    let discard = null, open = null;
    const refresh = () => {
      for (const id of ids) { const c = cards.get(id); c.setDim(id === discard); c.setLift(id === open ? 0.03 : id === discard ? -0.014 : 0); c.setGlow(id === open); }
      R.tags = { discard, open }; ui.markMyCards({ discard, open });
      if (discard == null) { ui.clearActions(); ui.prompt('버릴 카드를 고르세요'); }
      else if (open == null) { ui.clearActions(); ui.prompt('펼쳐 보일 카드를 고르세요'); }
      else {
        ui.prompt(null);
        ui.askChoice([{ id: 'redo', label: '다시 고르기', cls: 'die' }, { id: 'ok', label: '확인', cls: 'up', key: 'enter' }]).then(v => {
          if (v === 'ok') { picker = null; R.tags = null; ui.clearTags(); ui.markMyCards(); res({ discard, open }); } else { discard = open = null; refresh(); }
        });
      }
    };
    picker = { ids, pick: id => { snd.click(); if (id === discard) discard = open = null; else if (discard == null) discard = id; else open = id === open ? null : id; refresh(); } };
    ui.setWait(''); updateMyHand(); refresh();
  });
}
async function chooseDeclare(ids) {
  if (AUTO) { await wait(0.4); return AI.decideDeclare(T.game.aiCtx(T.game.players[0]), { skill: 0.7 }).pick; }
  camTo('home'); snd.turn(); ui.setWait('');
  ui.prompt('하이·로우·스윙을 선언하세요');
  const v = await ui.askDeclare({ high: evalHigh(ids).name, low: evalLow(ids).name });
  ui.prompt(null); ui.setWait('다른 사람의 선언을 기다립니다');
  return v;
}
async function chooseBet(d) {
  if (AUTO) {
    await wait(0.35);
    return { kind: AI.decide({ ...T.game.aiCtx(T.game.players[0]), legal: d.legal }, { tight: 0.45, aggr: 0.55, bluff: 0.1, skill: 0.75, curious: 0.3 }).kind };
  }
  R.waitSince = clock.real; R.nagged = R.nagged || false;
  const kind = await ui.askBet(d.legal);
  R.waitSince = 0;
  return { kind };
}

/* ---------- 한 판의 연출 ---------- */
const H = {
  async handStart(d) {
    const g = T.game;
    R = { hid: [[], [], [], []], open: [[], [], [], []], folded: [false, false, false, false], bet: [0, 0, 0, 0], ratio: [], mind: [], declare: [], muck: 0, turn: -1, phase: 'deal', tags: null, shown: false, waitSince: 0, lastRaiser: -1 };
    cards.hideAll(); ui.clearBadges(); ui.clearTags();
    for (let s = 0; s <= 3; s++) ui.setPlate(s, { open: [], out: !g.players[s].inHand, turn: false, boss: false, hand: '' });
    clock.scale = baseSpeed;
    stage.setMood('normal'); snd.setMood('normal');
    camTo('home');
    ui.setWhere(`${T.idx + 1}번 테이블 · ${T.def.name}`, `${d.handNo}번째 판 · ${MODE_NAME[T.mode]}`);
    ui.setMyHand(''); ui.setWait('카드를 돌리는 중입니다');
    ui.setPot(0, false, 0); chips.remove('pot'); ui.setMyCards([], []);
    setStacks(); updatePlates();
    if (d.handNo > 1) say(pick([1, 2, 3]), 'deal', { p: 0.3 });
    await wait(0.25);
  },

  async ante(d) {
    const g = T.game, jobs = [];
    for (let s = 0; s <= 3; s++) if (g.players[s].inHand) jobs.push(chips.fly(stackTop(s), POT, g.ante, { dur: 0.4, spread: 0.05 }));
    snd.chips(6, 0.05, 0.35);
    setStacks(); updatePlates();
    await Promise.all(jobs);
    chips.setPile('pot', d.pot, POT, 'pot'); ui.setPot(d.pot, true);
  },

  async deal({ street, cards: list }) {
    R.phase = 'deal'; R.turn = -1;
    camTo('home');
    ui.setWait(street === 3 ? '카드를 돌리는 중입니다' : `${street}번째 카드`);
    const jobs = [];
    for (const c of list) {
      const s = c.seat, arr = c.up ? R.open[s] : R.hid[s];
      arr.push(c.id);
      if (street > 3) relayout(s, 0.2, c.id);
      const k = arr.length - 1, n = street === 3 ? 4 : arr.length;
      jobs.push(dealOne(c.id, c.up ? poseOpen(s, k, n) : poseHidden(s, k, n)));
      await wait(street === 3 ? 0.075 : 0.17);
    }
    await Promise.all(jobs);
    updatePlates(); updateMyHand();
    if (street === 3 || street === 7) {
      for (let s = 1; s <= 3; s++) if (!R.folded[s] && T.game.players[s].inHand) {
        const ch = seated[s];
        wait(rand(0.05, 0.5)).then(() => { if (!fast()) { ch.gesture('peek', { at: oppHidden(s, 1).pos, hold: rand(0.6, 1.1) }); ch.lookAt('cards', 1.4); } });
      }
    }
    if (street > 3) { reactToCards(); await wait(0.45); }
  },

  async start({ picks }) {
    ui.prompt(null); ui.clearTags(); ui.clearActions(); picker = null; R.tags = null;
    const jobs = [];
    for (const k of picks) {
      const s = k.seat;
      R.hid[s] = R.hid[s].filter(id => id !== k.discard && id !== k.open); R.open[s] = [k.open];
      const d = cards.get(k.discard), o = cards.get(k.open);
      d.setDim(false); d.setLift(0); d.setGlow(false); o.setLift(0); o.setGlow(false);
      jobs.push(d.move(muckPose(), 0.42, { arc: 0.07 }));
      jobs.push(relayout(s, 0.34));
      snd.flip();
      await wait(0.13);
    }
    await Promise.all(jobs);
    updatePlates(); updateMyHand();
    for (let s = 1; s <= 3; s++) R.ratio[s] = undefined;
    await wait(0.2);
  },

  async boss({ seat }) {
    for (let s = 0; s <= 3; s++) ui.setPlate(s, { boss: s === seat });
    if (seat === 0 && !fast()) ui.toast('펼친 패가 가장 높습니다. 먼저 베팅하세요.', 1.8);
  },

  async turn(d) {
    const s = d.seat;
    R.phase = 'bet'; R.turn = s;
    for (let k = 1; k <= 3; k++) ui.setPlate(k, { turn: k === s });
    if (s === 0) {
      camTo('home'); if (!AUTO) snd.turn(); ui.setWait('');
      for (let k = 1; k <= 3; k++) if (!R.folded[k]) seated[k].lookAt('player', 2);
    } else { ui.setWait(`${seated[s].def.name}의 차례입니다`); await aiThink(s, d); }
  },

  async act(d) {
    const s = d.seat, human = s === 0, ch = seated[s], g = T.game;
    R.turn = -1;
    ui.setPlate(s, { turn: false, chips: d.chips });
    if (human) ui.setMe(d.chips);
    if (d.kind === 'die') {
      R.folded[s] = true;
      ui.badge(s, '다이', 'die', 0); ui.setPlate(s, { out: true });
      snd.fold();
      if (!human) { say(s, 'die', { p: 0.6 }); ch.gesture('fold', { at: oppHidden(s, 1).pos }); ch.setMood('annoyed', 0.6, 1.6); ch.setRest('bored', 0.45); }
      const ids = [...R.hid[s], ...R.open[s]];
      await Promise.all(ids.map((id, i) => wait(i * 0.035).then(() => cards.get(id).move(muckPose(), 0.4, { arc: 0.05 }))));
      R.hid[s] = []; R.open[s] = [];
      if (human) {
        updateMyHand();
        if (R.lastRaiser > 0 && !R.folded[R.lastRaiser]) say(R.lastRaiser, 'vsFold', { p: 0.6 });
        if (g.alive().length > 1) { ui.toast('다이 — 남은 판은 빠르게 넘어갑니다', 1.6); clock.scale = baseSpeed * 3; ui.setWait('빠르게 넘기는 중'); }
      }
    } else if (d.kind === 'check') {
      ui.badge(s, '체크', '', 1.8);
      if (!human) { ch.gesture('tap', { onTap: () => snd.knock() }); say(s, 'check', { p: 0.3 }); await wait(0.5); }
      else { snd.knock(); snd.knock(0.15); await wait(0.25); }
    } else {
      const label = d.allIn ? '올인 ' + fmt(d.cost) : ACTION_NAME[d.kind] + ' ' + fmt(d.cost);
      ui.badge(s, label, d.allIn ? 'allin' : d.kind === 'call' ? 'call' : '', 2.8);
      if (!human) { ch.gesture('bet', { at: stackPos(s), to: betPos(s) }); ch.lookAt('pot', 0.9); actLine(s, d); await wait(0.28); }
      chips.setPile('s' + s, d.chips, stackPos(s), 'stack', seatFwd(s));
      snd.chips(clamp(Math.round(2 + d.cost / g.ante / 12), 3, 10), 0.05, 0.35);
      const to = betPos(s);
      await chips.fly(stackTop(s), to, d.cost, { dur: 0.42, spread: 0.035, onLand: i => { if (i === 0) fx.spark(to.clone().setY(0.03)); } });
      R.bet[s] = d.roundBet;
      chips.setPile('b' + s, d.roundBet, to, 'bet', seatFwd(s));
      ui.setPot(d.pot, true, g.curBet);
      if (d.raised) R.lastRaiser = s;
      if (d.allIn) {
        ui.banner('올인!', human ? '모든 칩을 걸었습니다' : ch.def.name, { dur: 1.5 });
        snd.allin(); stage.flash(0.45); cam.shake = 0.6; fx.ring(to, [3, 0.7, 0.4], 2); fx.burst(to.clone().setY(0.05), { count: 50, speed: 1.3, up: 1.6 });
        if (human) { const k = pick([1, 2, 3].filter(x => !R.folded[x])); if (k) { seated[k].setMood('surprised', 0.8, 1.6); say(k, 'vsAllin', { p: 0.8 }); } }
        await wait(0.8);
      } else if (d.raised) {
        fx.ring(to, [2.4, 1.7, 0.6], 0.7, 0.5);
        if (human && d.cost > d.pot * 0.3) { const k = pick([1, 2, 3].filter(x => !R.folded[x])); if (k) { seated[k].setMood(pick(['surprised', 'suspicious', 'worried']), 0.6, 1.4); say(k, 'vsRaise', { p: 0.45 }); } }
        else if (!human) for (let k = 1; k <= 3; k++) if (k !== s && !R.folded[k] && chance(0.6)) seated[k].lookAt('point', 1.3, headOf(s));
      }
    }
    tension();
    await wait(0.22);
  },

  async streetEnd(d) {
    R.turn = -1; R.phase = 'deal';
    for (let s = 0; s <= 3; s++) ui.setPlate(s, { turn: false });
    const jobs = [];
    for (let s = 0; s <= 3; s++) if (R.bet[s] > 0) { chips.remove('b' + s); jobs.push(chips.fly(betPos(s).setY(0.02), POT, R.bet[s], { dur: 0.42, spread: 0.07 })); R.bet[s] = 0; }
    if (jobs.length) { snd.chips(8, 0.12, 0.4); await Promise.all(jobs); }
    chips.setPile('pot', d.pot, POT, 'pot'); ui.setPot(d.pot, false, 0);
    ui.clearBadges();
    for (let s = 0; s <= 3; s++) if (R.folded[s]) ui.badge(s, '다이', 'die', 0);
    await wait(0.15);
  },

  async noBet() { await wait(0.35); },

  async declare({ declares }) {
    R.phase = 'declare';
    ui.clearBadges(); ui.clearActions(); ui.setWait('');
    ui.banner('선언!', '', { cls: 'small cool', dur: 1.3 }); snd.declare(); camTo('home');
    await wait(0.7);
    for (const d of declares) {
      R.declare[d.seat] = d.pick;
      ui.badge(d.seat, { high: '하이', low: '로우', swing: '스윙' }[d.pick], { high: 'hi', low: 'lo', swing: 'sw' }[d.pick], 0);
      snd.click();
      if (d.seat) say(d.seat, d.pick, { p: 0.7 });
      await wait(0.42);
    }
    await wait(0.5);
  },

  async showdown(res) {
    const g = T.game, mode = T.mode, me = res.shown.includes(0);
    R.phase = 'show'; R.shown = true; R.turn = -1;
    clock.scale = baseSpeed;
    ui.clearActions(); ui.setWait(''); ui.prompt(null);
    stage.setMood('showdown'); snd.setMood('showdown');
    ui.banner('승부!', '', { cls: 'small', dur: 1.1 }); snd.whoosh();
    await wait(0.8);
    const DTAG = { high: '<span class="dc">하이</span>', low: '<span class="dc low">로우</span>', swing: '<span class="dc swing">스윙</span>' };
    const nameOf = s => {
      const hi = res.hi.get(s), dc = res.declares[s];
      if (mode !== 'hilo') return hi.name;
      return (dc === 'low' ? res.lo.get(s).name : dc === 'swing' ? hi.name + ' / ' + res.lo.get(s).name : hi.name) + DTAG[dc];
    };
    // 한 사람씩 패를 뒤집는다
    for (const s of [...res.shown].sort((a, b) => (a || 9) - (b || 9))) {
      if (s !== 0) {
        camTo('focus', s);
        const h = R.hid[s];
        R.open[s] = [h[0], h[1], ...R.open[s], h[2]].filter(x => x != null); R.hid[s] = [];
        snd.reveal(); seated[s].lookAt('cards', 1);
        await relayout(s, 0.45);
      } else camTo('home');
      ui.badge(s, '');
      ui.setPlate(s, { hand: nameOf(s) });
      if (s === 0) updateMyHand();
      await wait(0.7);
    }
    // 이긴 다섯 장을 밝히고 나머지는 어둡게
    const win = new Map(); // 자리 → { amount, sides }. 받는 사람이 없어 돌려받은 돈(back)은 이긴 것으로 치지 않는다
    for (const pot of res.pots) for (const sh of pot.shares) { if (sh.side === 'back') continue; const w = win.get(sh.idx) || { amount: 0, sides: new Set() }; w.amount += sh.amount; w.sides.add(sh.side); win.set(sh.idx, w); }
    const lit = new Set();
    for (const [s, w] of win) {
      if (!res.shown.includes(s)) continue;
      if (w.sides.has('all') || w.sides.has('high')) for (const id of res.hi.get(s).five) lit.add(id);
      if (w.sides.has('low')) for (const id of res.lo.get(s).five) lit.add(id);
    }
    for (const s of res.shown) {
      const all = [...R.hid[s], ...R.open[s]];
      for (const id of all) { const c = cards.get(id); c.setGlow(lit.has(id)); c.setDim(!lit.has(id)); if (lit.has(id)) c.setLift(0.012); }
      if (s === 0) ui.markMyCards({ lit });
      if (s !== 0) {
        const five = mode === 'hilo' && res.declares[s] === 'low' ? res.lo.get(s).five : res.hi.get(s).five;
        ui.setPlate(s, { open: five.map(id => ({ id, cls: win.has(s) ? 'hit' : 'dim' })) });
      }
    }
    camTo('home');
    await wait(0.35);
    const why = settleNote(res);
    if (why) ui.toast(why, 5);
    await payout(res, win, me);
  },

  async winByFold(res) {
    R.phase = 'show'; R.turn = -1;
    clock.scale = baseSpeed;
    ui.clearActions(); ui.setWait(''); ui.prompt(null);
    const win = new Map([[res.winners[0], { amount: res.pay[res.winners[0]], sides: new Set(['all']) }]]);
    await wait(0.3);
    await payout(res, win, false, true);
  },

  async handEnd(res) {
    const g = T.game, me = g.players[0];
    T.stats.hands++;
    if ((res.net[0] || 0) > 0) { T.stats.won++; T.stats.bestPot = Math.max(T.stats.bestPot, res.net[0]); }
    if (res.shown.includes(0) && (res.net[0] || 0) > 0) { const hi = res.hi.get(0); if (!T.stats.best || hi.score > T.stats.best.score) T.stats.best = hi; }
    setStacks(); updatePlates(); ui.setGoal(me.chips, T.goal);
    // 기분: 많이 잃은 사람은 흔들리고, 많이 딴 사람은 느긋해진다
    for (let s = 1; s <= 3; s++) {
      const p = g.players[s], ch = seated[s], net = res.net[s] || 0;
      p.brain.tilt = clamp((p.brain.tilt || 0) + (net < -g.ante * 40 ? 0.3 : net > 0 ? -0.2 : -0.04), 0, 1);
      ch.setRest(p.chips > T.start * 1.5 ? 'confident' : p.chips < T.start * 0.45 ? (ch.def.id === 'sodam' ? 'worried' : ch.def.id === 'jay' || ch.def.id === 'baek' ? 'annoyed' : 'tense') : 'neutral', 0.45);
    }
    await wait(fast() ? 0.4 : 1.5);
    for (const c of cards.cards.values()) if (c.mesh.visible) { c.setGlow(false); c.setLift(0); }
    await Promise.all([...cards.cards.values()].filter(c => c.mesh.visible).map((c, i) => wait(i * 0.012).then(() => c.move({ pos: SHOE, yaw: -0.75, tilt: 0, flip: Math.PI, scale: 1 }, 0.3, { arc: 0.04 }))));
    cards.hideAll(); snd.card();
    ui.clearBadges();
    for (let s = 0; s <= 3; s++) ui.setPlate(s, { open: [], hand: '', out: false, boss: false });
    stage.setMood('normal'); snd.setMood('normal');
  },
};

/* 판돈이 이긴 사람에게 간다 */
/* 판돈이 왜 그렇게 나뉘었는지 한 줄로: 스윙의 성패와, 올인으로 판돈이 나뉜 경우 */
function settleNote(res) {
  const real = res.pots.filter(p => p.shares.some(sh => sh.side !== 'back'));
  const text = {
    'swing-win': '스윙 성공: 하이와 로우를 모두 이겨 판돈을 다 가져갑니다',
    'swing-lost-high': '스윙이 하이에서 져서, 이긴 하이가 판돈을 다 가져갑니다',
    'swing-lost-low': '스윙이 로우에서 져서, 이긴 로우가 판돈을 다 가져갑니다',
    'swing-lost-both': '스윙이 양쪽에서 다 져서, 이긴 하이와 로우가 반씩 나눕니다',
    'swing-none': '양쪽을 다 이긴 스윙이 없어, 가장 좋은 하이와 로우가 반씩 나눕니다',
  };
  const out = [], first = real.find(p => p.note);
  if (first) out.push(text[first.note]);
  if (real.length > 1) out.push('올인이 있어, 건 만큼씩 판돈을 따로 계산했습니다');
  return out.join(' · ');
}
async function payout(res, win, shownMe, byFold = false) {
  const g = T.game, mine = win.get(0)?.amount || 0, net = res.net[0] ?? 0;
  const winners = [...win.keys()], others = winners.filter(s => s !== 0).map(s => seated[s].def.name).join(' · ');
  const hiWinners = byFold ? [] : winners.filter(s => win.get(s).sides.has('all') || win.get(s).sides.has('high'));
  const bestCat = Math.max(-1, ...hiWinners.map(s => res.hi.get(s).cat));
  const bigPot = res.pot >= g.ante * 90;
  // 좋은 족보는 따로 한 번 외친다
  if (!byFold && bestCat >= CAT.FULL) {
    const s = hiWinners.find(x => res.hi.get(x).cat === bestCat);
    ui.banner(res.hi.get(s).name + '!', '', { dur: 1.6 }); snd.hit(); stage.flash(0.6); cam.shake = 0.8; stage.celebrate(1);
    for (let i = 0; i < 4; i++) wait(i * 0.22).then(() => stage.firework());
    await wait(1.3);
  }
  if (mine > 0) {
    const sides = win.get(0).sides, big = bigPot || bestCat >= CAT.FULL || net > g.ante * 120;
    const how = byFold ? '모두 다이' : T.mode === 'hilo' ? (sides.has('high') && sides.has('low') ? '하이와 로우 모두' : sides.has('low') ? '로우 승리' : sides.has('high') ? '하이 승리' : res.hi.get(0).name) : res.hi.get(0).name;
    ui.banner(net > 0 ? '승리!' : '절반의 승리', `+${fmt(mine)} · ${how}`, { cls: net > 0 ? '' : 'small', dur: big ? 2.8 : 2.1 });
    stage.setMood('win'); stage.celebrate(big ? 1 : 0.5); stage.flash(big ? 0.5 : 0.25);
    if (big) { snd.bigWin(); fx.confetti(V(0, 0, 0.1)); fx.fountain(POT.clone().setY(0.03)); cam.shake = 0.5; for (let i = 0; i < 5; i++) wait(0.2 + i * 0.3).then(() => stage.firework()); } else snd.win();
    fx.burst(POT.clone().setY(0.06), { count: big ? 110 : 55, speed: 1.4, up: 2 });
  } else if (shownMe) {
    ui.banner(others ? `${others} 승` : '패배', net < 0 ? `-${fmt(-net)}` : '', { cls: 'small cool', dur: 1.9 });
    stage.setMood('lose'); snd.lose();
  } else {
    ui.banner(others ? `${others} 승` : '', byFold ? '나머지 모두 다이' : '', { cls: 'small cool', dur: 1.5 });
    stage.setMood('normal'); snd.chips(6, 0, 0.4);
  }
  // 칩이 흘러간다
  chips.remove('pot'); ui.setPot(0, false, 0);
  for (let s = 0; s <= 3; s++) if (R.bet[s] > 0) { chips.remove('b' + s); R.bet[s] = 0; }
  const jobs = [];
  for (const [s, w] of win) {
    const to = stackTop(s);
    fx.stream(POT.clone().setY(0.04), to, 40);
    jobs.push(chips.fly(POT.clone().setY(0.03), to, w.amount, { dur: 0.6, spread: 0.06, stagger: 0.045, arc: 0.2, onLand: () => snd.chip(0, 0.6) }));
    ui.badge(s, '+' + fmt(w.amount), 'call', 2.6);
  }
  await Promise.all(jobs);
  setStacks(); updatePlates();
  // 얼굴들
  let spoke = false;
  for (let s = 1; s <= 3; s++) {
    const ch = seated[s], p = g.players[s];
    if (!p.inHand) continue;
    const n = res.net[s] || 0, bigN = Math.abs(n) > g.ante * 60;
    if (win.has(s)) {
      ch.setMood(bigN ? 'laugh' : pick(['happy', 'grin', 'smug']), 0.9, 2.6); ch.gesture(bigN ? 'cheer' : 'pump'); ch.lookAt('player', 2);
      if (!spoke) { say(s, byFold ? 'winFold' : bigN ? 'winBig' : 'win', { p: 0.85, force: true }); spoke = true; }
    } else if (res.shown.includes(s)) {
      ch.setMood(bigN ? pick(['despair', 'shocked']) : pick(['sad', 'annoyed', 'pout']), 0.85, 2.6);
      if (bigN) ch.gesture('facepalm', { hold: 1.3 }); else if (chance(0.4)) ch.shakeNo(0.8);
    } else if (mine > 0 && chance(0.5)) ch.lookAt('player', 1.6);
  }
  if (!spoke && mine > 0) {
    const losers = [1, 2, 3].filter(s => res.shown.includes(s) && !win.has(s));
    if (losers.length) { const s = pick(losers); say(s, Math.abs(res.net[s]) > g.ante * 60 ? 'loseBig' : 'lose', { p: 0.85, force: true }); }
    else { const s = pick([1, 2, 3]); if (net > g.ante * 60) { say(s, 'playerWin', { p: 0.6, force: true }); seated[s].gesture('clap', { onTap: () => snd.knock() }); } }
  }
  await wait(mine > 0 ? 1.5 : 1.1);
}

/* ---------- 테이블 ---------- */
function teardown() {
  if (T) T.alive = false;
  T = null; R = null; picker = null; view.z = 1; view.ox = view.oy = 0;
  clock.waits.length = 0; clock.tweens.length = 0; clock.scale = 1;
  cards.hideAll(); chips.clear(); fx.clear(); snd.hush();
  ui.setMyCards([], []); $('btn-zoom').hidden = true;
  ui.clearBubbles(); ui.clearTags(); ui.clearBadges(); ui.clearActions(); ui.prompt(null);
  cam.holdUntil = 0;
}

async function startTable(mode, idx) {
  await ui.fade(true);
  teardown();
  const def = TABLES[idx], start = def.ante * START_ANTES, goal = def.ante * GOAL_ANTES;
  stage.setTheme(def.theme);
  setSpread(stage.aspect < 0.85 ? 29 : 38);
  seatCast(def.cast);
  const game = new Game({ mode, ante: def.ante, seats: [{ name: '나', chips: start, human: true }, ...def.cast.map(id => ({ name: CAST[id].name, chips: start, brain: { ...CAST[id].play, tilt: 0 } }))] });
  T = { mode, idx, def, game, start, goal, alive: true, stareAt: [], stats: { hands: 0, won: 0, bestPot: 0, best: null } };
  view.z = 1; view.ox = view.oy = 0;
  layoutCamera();
  chips.setUnit(def.ante);
  ui.makePlates([{ seat: 0, me: true }, ...def.cast.map((id, i) => ({ seat: i + 1, name: CAST[id].name }))]);
  ui.setWhere(`${idx + 1}번 테이블 · ${def.name}`, MODE_NAME[mode]);
  ui.setGoal(start, goal); ui.setPot(0, false, 0); ui.setMe(start); ui.setMyHand(''); ui.setMyCards([], []); ui.setWait('');
  setStacks(); updatePlates();
  ui.showTitle(false); ui.showHud(true);
  cam.mode = 'home'; cam.snap = true;
  stage.setMood('normal'); snd.setMood('normal');
  await ui.fade(false);
  if (T.game !== game) return;
  ui.banner(`${idx + 1}번 테이블`, `${def.name} · 목표 ${fmt(goal)}`, { dur: 2.3 }); snd.whoosh();
  for (let s = 1; s <= 3; s++) seated[s].lookAt('player', 3);
  const g = pick([1, 2, 3]);
  seated[g].setMood('happy', 0.7, 2.2); seated[g].gesture('wave');
  say(g, 'greet');
  if (coarse && !save.tipZoom) { save.tipZoom = 1; persist(); wait(2.6).then(() => ui.toast('두 손가락을 벌리면 화면이 커집니다', 3.2)); }
  await wait(1.9);
  runTable(T);
}

async function runTable(run) {
  const g = run.game, hang = () => new Promise(() => {});
  const io = {
    on: async (type, d) => { if (!run.alive) return hang(); if (H[type]) await H[type](d); if (!run.alive) return hang(); },
    choose: async (seat, kind, d) => {
      if (!run.alive) return hang();
      const v = kind === 'start' ? await chooseStart(d.cards) : kind === 'declare' ? await chooseDeclare(d.cards) : await chooseBet(d);
      return run.alive ? v : hang();
    },
  };
  try {
    while (run.alive) {
      // 칩이 떨어진 상대는 다시 채워 온다
      for (let s = 1; s <= 3; s++) {
        const p = g.players[s];
        if (p.chips >= g.ante * 2) continue;
        p.chips = run.start; p.brain.tilt = 0.3;
        say(s, 'bust', { force: true }); seated[s].setMood('annoyed', 0.7, 2); seated[s].setRest('tense', 0.4);
        ui.badge(s, '칩 다시 채움', '', 2.4);
        await wait(1.2); if (!run.alive) return;
        setStacks(); updatePlates(); snd.chips(10, 0, 0.5);
        await wait(0.6); if (!run.alive) return;
      }
      await g.playHand(io);
      if (!run.alive) return;
      const me = g.players[0];
      if (me.chips >= run.goal) return finish(run, true);
      if (me.chips <= 0) return finish(run, false);
    }
  } catch (e) { console.error(e); if (run.alive) ui.toast('문제가 생겨 판을 멈췄습니다. 메뉴에서 테이블을 다시 시작해 주세요.', 6); }
}

async function finish(run, won) {
  const g = run.game, me = g.players[0], last = run.idx === TABLES.length - 1;
  ui.clearActions(); ui.setWait('');
  if (won) {
    if (save[run.mode] < run.idx + 1) { save[run.mode] = run.idx + 1; persist(); }
    ui.banner('테이블 돌파!', `${run.def.name} · ${fmt(me.chips)}`, { dur: 3.2 });
    stage.setMood('win'); stage.celebrate(1); stage.flash(0.6); snd.bigWin(); camTo('party');
    fx.confetti(V(0, 0, 0)); fx.fountain(POT.clone().setY(0.03), { count: 140 });
    for (let i = 0; i < 9; i++) wait(i * 0.35).then(() => stage.firework());
    for (let s = 1; s <= 3; s++) { seated[s].setMood(pick(['happy', 'surprised', 'grin']), 0.8, 4); seated[s].lookAt('player', 4); wait(rand(0.2, 0.9)).then(() => seated[s].gesture('clap', { onTap: () => snd.knock() })); }
    say(pick([1, 2, 3]), 'bye', { force: true });
    await wait(3.6);
  } else {
    ui.banner('칩이 바닥났습니다', '', { cls: 'small cool', dur: 2.6 });
    stage.setMood('lose'); snd.lose(); camTo('home');
    say(pick([1, 2, 3]), 'byeLose', { force: true });
    await wait(2.8);
  }
  if (!run.alive) return;
  const st = run.stats;
  const v = await ui.result({
    eyebrow: `${run.idx + 1}번 테이블 · ${MODE_NAME[run.mode]}`,
    title: won ? (last ? '모든 테이블 돌파!' : '테이블 돌파!') : '다시 도전해 보세요',
    text: won ? (last ? '마지막 테이블까지 넘었습니다. 오늘 밤의 주인공입니다.' : `${run.def.name}을 넘었습니다. 다음 테이블은 판돈이 더 큽니다.`) : '칩을 모두 잃었습니다. 같은 테이블에서 새 칩으로 다시 시작할 수 있습니다.',
    stats: [['치른 판', st.hands + '판'], ['이긴 판', st.won + '판'], ['가장 크게 딴 판', fmt(st.bestPot)], ['가장 좋은 족보', st.best ? st.best.name : '—']],
    next: won && !last ? '다음 테이블' : '', again: won ? '이 테이블 한 번 더' : '다시 도전',
  });
  if (v === 'next') startTable(run.mode, run.idx + 1);
  else if (v === 'again') startTable(run.mode, run.idx);
  else toTitle();
}

async function toTitle() {
  await ui.fade(true);
  teardown();
  ui.showHud(false); ui.showTitle(true);
  ui.makePlates([]);
  const idx = Math.min(TABLES.length - 1, Math.max(save.seven, save.hilo));
  stage.setTheme(TABLES[idx].theme);
  setSpread(38); seatCast(TABLES[idx].cast);
  layoutCamera();
  chips.setUnit(10);
  for (let s = 1; s <= 3; s++) chips.setPile('s' + s, rand(1500, 5200), stackPos(s), 'stack', seatFwd(s));
  chips.setPile('pot', 2400, POT, 'pot');
  cam.mode = 'title'; cam.snap = true;
  stage.setMood('title'); snd.setMood('normal');
  refreshTitle();
  await ui.fade(false);
}
function refreshTitle() {
  const txt = n => (n >= TABLES.length ? '모든 테이블 돌파' : n > 0 ? `${n + 1}번 테이블부터 이어서` : '1번 테이블부터');
  $('prog-seven').textContent = txt(save.seven); $('prog-hilo').textContent = txt(save.hilo);
}
function openTables(mode) {
  const rows = TABLES.map((t, i) => ({ name: t.name, ante: t.ante, who: t.cast.map(id => CAST[id].name).join(' · ') + ' — ' + t.blurb, done: i < save[mode], locked: i > save[mode] }));
  ui.tables(MODE_NAME[mode], rows, i => { ui.closeSheet('sheet-tables'); startTable(mode, i); });
}

/* ---------- 단추와 손길 ---------- */
function unlockAudio() { snd.unlock(); snd.setVolume('music', save.opts.music / 100); snd.setVolume('sfx', save.opts.sfx / 100); snd.voiceMode = save.opts.voice; snd.startMusic(); }
$('go-seven').onclick = () => { unlockAudio(); snd.click(); openTables('seven'); };
$('go-hilo').onclick = () => { unlockAudio(); snd.click(); openTables('hilo'); };
$('go-rules').onclick = () => { unlockAudio(); snd.click(); ui.openSheet('sheet-rules'); };
$('go-options').onclick = () => { unlockAudio(); snd.click(); openMenu(); };
$('btn-menu').onclick = () => { snd.click(); openMenu(); };
$('menu-rules').onclick = () => { snd.click(); ui.openSheet('sheet-rules'); };
$('menu-quit').onclick = () => { snd.click(); ui.closeSheet('sheet-menu'); toTitle(); };
function openMenu() {
  $('opt-music').value = save.opts.music; $('opt-sfx').value = save.opts.sfx; $('opt-voice').value = save.opts.voice; $('opt-speed').value = String(save.opts.speed); $('opt-quality').value = save.opts.quality;
  $('menu-quit').hidden = !T;
  ui.openSheet('sheet-menu');
}
$('opt-music').oninput = e => { save.opts.music = +e.target.value; snd.setVolume('music', save.opts.music / 100); persist(); };
$('opt-sfx').oninput = e => { save.opts.sfx = +e.target.value; snd.setVolume('sfx', save.opts.sfx / 100); persist(); };
$('opt-sfx').onchange = () => snd.chips(4);
$('opt-voice').onchange = e => {
  save.opts.voice = snd.voiceMode = e.target.value; persist();
  if (e.target.value === 'tts' && !snd.hasTTS()) ui.toast('이 기기에는 한국어 읽어주기 목소리가 없어 옹알이로 들립니다.', 3);
};
$('opt-speed').onchange = e => { const was = baseSpeed; save.opts.speed = baseSpeed = +e.target.value; clock.scale = (clock.scale / was) * baseSpeed; persist(); };
$('opt-quality').onchange = e => { save.opts.quality = e.target.value; persist(); if (!T) location.reload(); else ui.toast('화질은 다음에 게임을 열 때 바뀝니다.', 2.6); };
addEventListener('keydown', e => { if (e.key === 'Escape') { const open = [...document.querySelectorAll('.sheet')].find(s => !s.hidden && s.id !== 'sheet-result'); if (open) ui.closeSheet(open); else if (T) openMenu(); } });

function pointerSeat(e, list, radius) {
  let best = null, bd = radius;
  for (const it of list) { const p = toScreen(it.pos); if (!p.ok) continue; const d = Math.hypot(p.x - e.clientX, p.y - e.clientY); if (d < bd) { bd = d; best = it.key; } }
  return best;
}
const pxPerM = dist => (stage.height * view.z) / (2 * dist * Math.tan((stage.camera.fov * Math.PI) / 360));
function tapAt(e) {
  if (!T) return;
  if (picker) {
    const id = pointerSeat(e, picker.ids.map(id => ({ key: id, pos: cards.get(id).mesh.position })), Math.max(30, pxPerM(1.3) * 0.062 * myScale()));
    if (id != null) picker.pick(id);
    return;
  }
  if (view.z > 1.01) return; // 키운 화면에서는 이미 가까이 보고 있으니 얼굴 살피기를 켜지 않는다
  const s = pointerSeat(e, [1, 2, 3].map(k => ({ key: k, pos: headOf(k) })), Math.max(34, pxPerM(cam.pos.distanceTo(headOf(2))) * 0.2));
  if (s) stare(s);
}
/* 한 손가락: 살짝 누르면 고르기·살피기, 키운 화면에서는 끌어서 옮기기. 두 손가락: 벌려서 키우기 */
const ptrs = new Map();
let pinch = null;
const canvas = $('stage');
canvas.addEventListener('pointerdown', e => {
  ptrs.set(e.pointerId, { x: e.clientX, y: e.clientY, x0: e.clientX, y0: e.clientY, t: performance.now(), used: false });
  try { canvas.setPointerCapture(e.pointerId); } catch { /* 흉내 낸 손길은 붙잡을 수 없다 */ }
  if (ptrs.size === 2) { const [a, b] = [...ptrs.values()]; pinch = { d: Math.hypot(a.x - b.x, a.y - b.y), mx: (a.x + b.x) / 2, my: (a.y + b.y) / 2 }; a.used = b.used = true; }
});
canvas.addEventListener('pointermove', e => {
  const p = ptrs.get(e.pointerId);
  if (!p) return;
  const px = p.x, py = p.y;
  p.x = e.clientX; p.y = e.clientY;
  if (!T) return;
  if (ptrs.size >= 2 && pinch) {
    const [a, b] = [...ptrs.values()], d = Math.hypot(a.x - b.x, a.y - b.y), mx = (a.x + b.x) / 2, my = (a.y + b.y) / 2;
    if (pinch.d > 10) zoomAt(pinch.mx, pinch.my, view.z * (d / pinch.d), mx, my);
    pinch.d = d; pinch.mx = mx; pinch.my = my;
  } else if (view.z > 1.01) {
    if (!p.used && Math.hypot(p.x - p.x0, p.y - p.y0) > 8) p.used = true;
    if (p.used) { view.ox -= (p.x - px) / view.z; view.oy -= (p.y - py) / view.z; clampView(); applyViewOffset(); }
  }
});
const pointerEnd = e => {
  const p = ptrs.get(e.pointerId);
  if (!p) return;
  ptrs.delete(e.pointerId);
  if (ptrs.size < 2) pinch = null;
  if (e.type === 'pointerup' && !p.used && Math.hypot(e.clientX - p.x0, e.clientY - p.y0) < 10 && performance.now() - p.t < 700) tapAt(e);
};
canvas.addEventListener('pointerup', pointerEnd);
canvas.addEventListener('pointercancel', pointerEnd);
canvas.addEventListener('wheel', e => { if (!T) return; e.preventDefault(); zoomAt(e.clientX, e.clientY, view.z * Math.exp(-e.deltaY * 0.0015)); }, { passive: false });
canvas.addEventListener('gesturestart', e => e.preventDefault()); // 아이폰이 화면 전체를 키우지 않게
canvas.addEventListener('touchmove', e => e.preventDefault(), { passive: false });
$('btn-zoom').onclick = () => { snd.click(); resetView(); };

/* ---------- 매 프레임 ---------- */
function placeHud() {
  if (!T) return;
  for (let s = 1; s <= 3; s++) {
    const head = headOf(s), a = toScreen(V(head.x, head.y + 0.2, head.z)), f = seatFwd(s), b = toScreen(V(head.x + f.x * 0.16, 0.33, head.z + f.z * 0.16));
    ui.placePlate(s, a.x, a.y, a.ok); ui.placeBadge(s, b.x, b.y, b.ok);
    const top = toScreen(V(head.x, head.y + 0.17, head.z)); ui.placeBubble(s, top.x, top.y);
  }
  const mb = portrait ? toScreen(betPos(0)) : toScreen(betPos(0).setY(0.1)); // 세로 화면: 건 칩 바로 아래. 위쪽은 판돈 글자 자리다
  ui.placeBadge(0, mb.x, Math.min(mb.y + (portrait ? 30 * view.z : 0), stage.height - (portrait ? 250 : 150)), mb.ok);
  const pp = toScreen(V(POT.x, 0.01, POT.z + 0.27)); ui.placePot(pp.x, pp.y, pp.ok);
  if (R && R.tags) {
    for (const [key, label, cls] of [['discard', '버림', 'drop'], ['open', '펼침', '']]) {
      const id = R.tags[key];
      if (id == null) { ui.tag(key, null); continue; }
      const c = cards.get(id), p = toScreen(V(c.s.x, c.s.y + 0.062 * c.s.scale + 0.025, c.s.z)); ui.tag(key, label, p.x, p.y, cls);
    }
  }
  // 오래 기다리게 하면 한마디 듣는다
  if (R && R.waitSince && !R.nagged && clock.real - R.waitSince > 16) { R.nagged = true; const k = pick([1, 2, 3].filter(x => !R.folded[x])); if (k) say(k, 'slow'); }
}

let last = performance.now(), slow = 0, fpsT = 0, fpsN = 0;
function frame(now) {
  const dtReal = Math.min(0.05, (now - last) / 1000); last = now;
  const paused = T && ui.anySheet();
  const dt = paused ? 0 : tickClock(dtReal);
  tickCam(dtReal);
  const cdt = Math.min(dt, 0.1);
  for (let s = 1; s <= 3; s++) { const c = seated[s]; if (c) { c.gazeTarget.copy(stage.camera.position); c.update(cdt); } }
  if (!paused) lifeTick();
  cards.tick(dtReal, stage.time); chips.tick(); fx.update(paused ? 0 : dtReal, stage.time, stage.camera, stage.height * stage.renderer.getPixelRatio() * view.z);
  stage.update(dtReal);
  stage.render();
  placeHud();
  // 느린 기기에서는 해상도부터 낮춘다
  fpsT += dtReal; fpsN++;
  if (fpsT > 2.5) {
    const ms = (fpsT / fpsN) * 1000; fpsT = 0; fpsN = 0;
    if (ms > 38 && !document.hidden) { if (++slow >= 2) { slow = 0; if (stage.Q.dpr > 1) { stage.Q.dpr = Math.max(1, stage.Q.dpr - 0.5); layoutCamera(); } else if (stage.bloom.enabled && stage.Q.msaa === 0) stage.bloom.enabled = false; } } else slow = 0;
  }
  if (!M7.ready) { M7.ready = true; ui.loaded(); }
  requestAnimationFrame(frame);
}

addEventListener('resize', () => { layoutCamera(); if (T && R) for (let s = 0; s <= 3; s++) { relayout(s, 0.2); chips.setPile('s' + s, T.game.players[s].chips, stackPos(s), 'stack', seatFwd(s)); } });

/* 시험과 구경을 위한 문 */
const M7 = (window.M7 = {
  ready: false, stage, cards, chips, fx, snd, ui, cam, save, clock, THREE,
  get T() { return T; }, get R() { return R; }, get seated() { return seated; },
  startTable, toTitle, camTo, stare, view, zoomAt, resetView,
  state() {
    const g = T && T.game;
    return { screen: !T ? 'title' : !$('sheet-result').hidden ? 'result' : 'table', mode: T && T.mode, table: T ? T.idx + 1 : 0, hand: g ? g.handNo : 0, street: g ? g.street : 0, pot: g ? g.pot : 0, chips: g ? g.players.map(p => p.chips) : [], phase: R ? R.phase : '', buttons: [...$('actions').children].map(b => b.textContent), picking: !!picker };
  },
});

ui.showHud(false);
await toTitle();
requestAnimationFrame(frame);
if (qs.has('table')) startTable(qs.get('mode') === 'hilo' ? 'hilo' : 'seven', clamp((+qs.get('table') || 1) - 1, 0, TABLES.length - 1));
