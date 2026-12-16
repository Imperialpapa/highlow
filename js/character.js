/* 인물: 코드로 빚은 상반신. 표정, 시선, 눈 깜빡임, 말하는 입 모양, 팔 동작 */
import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import { clamp, damp, lerp, rand, pick, chance, makeCanvas, TAU, wait } from './util.js';
import { seatPos, seatYaw } from './layout.js';

const V = (x = 0, y = 0, z = 0) => new THREE.Vector3(x, y, z);
const Y_AXIS = V(0, 1, 0);
const L1 = 0.265, L2 = 0.245; // 위팔, 아래팔
const HEAD_SCALE = 1.3;   // 표정이 잘 보이게 머리를 조금 크게

/* 표정 값의 이름 (모두 0이면 무표정) */
export const PARAM_KEYS = ['browL', 'browR', 'browIn', 'lidTop', 'lidBot', 'smile', 'open', 'wide', 'upper', 'press', 'asym', 'blush', 'sweat', 'pupil', 'pitch', 'yaw', 'roll', 'lean', 'shrug'];

export const EXPR = {
  neutral: {},
  poker: { lidTop: -0.2 },
  happy: { smile: 0.65, lidBot: 0.35, browL: 0.2, browR: 0.2 },
  grin: { smile: 0.95, open: 0.2, lidBot: 0.55, browL: 0.3, browR: 0.3 },
  laugh: { smile: 1, open: 0.8, wide: 0.3, lidTop: -0.78, lidBot: 0.9, browL: 0.45, browR: 0.45, pitch: -0.14, blush: 0.3 },
  smug: { smile: 0.5, asym: 0.85, lidTop: -0.34, browL: 0.6, browR: -0.15, roll: 0.07, pitch: -0.05 },
  confident: { smile: 0.3, lidTop: -0.22, browIn: -0.15, pitch: -0.05, lean: -0.3 },
  angry: { browIn: -1, browL: 0.15, browR: 0.15, lidTop: -0.12, lidBot: 0.55, smile: -0.6, press: 0.5, lean: 0.3 },
  annoyed: { browIn: -0.65, smile: -0.35, asym: -0.4, lidTop: -0.35, roll: -0.06 },
  sad: { browIn: 0.9, browL: -0.35, browR: -0.35, smile: -0.7, lidTop: -0.35, pitch: 0.15 },
  despair: { browIn: 1, browL: -0.4, browR: -0.4, smile: -0.85, open: 0.3, lidTop: -0.5, pitch: 0.3, lean: 0.4, shrug: -0.3 },
  surprised: { browL: 0.9, browR: 0.9, browIn: 0.5, lidTop: 0.9, open: 0.5, wide: -0.45, pupil: -0.4, lean: -0.2 },
  shocked: { browL: 1, browR: 1, browIn: 0.7, lidTop: 1, open: 0.9, wide: -0.15, pupil: -0.7, lean: -0.5, shrug: 0.4 },
  nervous: { browIn: 0.65, browL: 0.1, browR: 0.1, lidTop: 0.3, smile: -0.15, wide: 0.4, press: 0.25, sweat: 1, pupil: -0.2, shrug: 0.35 },
  worried: { browIn: 0.75, smile: -0.32, lidTop: 0.1, press: 0.2 },
  thinking: { browL: 0.5, browR: -0.25, browIn: -0.2, press: 0.35, wide: -0.25, roll: 0.09, asym: 0.3 },
  suspicious: { browIn: -0.5, browL: -0.2, browR: 0.4, lidTop: -0.45, lidBot: 0.6, press: 0.3, roll: -0.08, lean: 0.2 },
  bored: { lidTop: -0.55, browL: -0.15, browR: -0.15, smile: -0.12, roll: 0.1, pitch: 0.06 },
  tense: { press: 0.85, lidTop: 0.12, browIn: -0.25, shrug: 0.25 },
  relieved: { browIn: 0.5, smile: 0.4, lidTop: -0.6, open: 0.18, wide: -0.2, shrug: -0.2, pitch: 0.05 },
  pout: { wide: -0.7, press: 0.2, browIn: 0.4, smile: -0.25 },
  flirt: { smile: 0.55, lidTop: -0.32, browL: 0.35, roll: 0.1, blush: 0.35 },
  excited: { smile: 0.85, open: 0.45, lidTop: 0.6, browL: 0.7, browR: 0.7, blush: 0.4, lean: 0.3 },
  afraid: { browIn: 0.9, lidTop: 0.75, smile: -0.4, wide: 0.45, open: 0.14, sweat: 1, pupil: -0.5, lean: -0.3 },
  sneer: { upper: 0.9, browIn: -0.6, lidBot: 0.5, smile: -0.35, asym: 0.5 },
  shy: { smile: 0.35, browIn: 0.5, lidTop: -0.3, blush: 1, pitch: 0.12, roll: 0.08, shrug: 0.3 },
};

/* 한글 음절의 모음으로 입 모양을 정한다 */
const VISEME = { A: [0.8, 0.12], E: [0.48, 0.5], EO: [0.62, -0.05], O: [0.52, -0.7], U: [0.3, -0.85], EU: [0.2, 0.35], I: [0.26, 0.65] };
const JUNG = ['A', 'E', 'A', 'E', 'EO', 'E', 'EO', 'E', 'O', 'A', 'E', 'E', 'O', 'U', 'EO', 'E', 'I', 'U', 'EU', 'I', 'I'];
export function visemesOf(text) {
  const out = [];
  for (const ch of text) {
    const code = ch.charCodeAt(0) - 0xac00;
    if (code >= 0 && code < 11172) {
      const jong = code % 28;
      out.push({ v: JUNG[Math.floor(code / 28) % 21], close: jong === 16 || jong === 17 || jong === 26 });
    } else if (/[a-zA-Z0-9]/.test(ch)) out.push({ v: pick(['A', 'E', 'O', 'I']) });
    else if (/[,.!?…~]/.test(ch)) out.push({ v: null, pause: ch === ',' ? 1 : 2 });
    else if (ch === ' ') out.push({ v: null, pause: 0.35 });
  }
  return out;
}

function gridGeo(cols, rows) {
  const geo = new THREE.BufferGeometry(), idx = [];
  for (let r = 0; r < rows; r++) for (let c = 0; c < cols; c++) {
    const a = r * (cols + 1) + c, b = a + 1, d = a + cols + 1, e = d + 1;
    idx.push(a, d, b, b, d, e);
  }
  geo.setAttribute('position', new THREE.BufferAttribute(new Float32Array((cols + 1) * (rows + 1) * 3), 3));
  geo.setIndex(idx);
  return geo;
}

function irisTexture(color) {
  const [c, g] = makeCanvas(64, 64);
  const base = new THREE.Color(color), light = base.clone().lerp(new THREE.Color('#ffffff'), 0.35), dark = base.clone().multiplyScalar(0.3);
  const gr = g.createLinearGradient(0, 0, 0, 64);
  gr.addColorStop(0, '#' + base.getHexString()); gr.addColorStop(0.3, '#' + light.getHexString()); gr.addColorStop(0.72, '#' + base.getHexString()); gr.addColorStop(0.93, '#' + dark.getHexString()); gr.addColorStop(1, '#000');
  g.fillStyle = gr; g.fillRect(0, 0, 64, 64);
  for (let i = 0; i < 48; i++) { g.strokeStyle = `rgba(${Math.random() < 0.5 ? '255,255,255' : '0,0,0'},${rand(0.05, 0.22)})`; const x = rand(64); g.beginPath(); g.moveTo(x, 12); g.lineTo(x + rand(-2, 2), 60); g.stroke(); }
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.wrapS = THREE.RepeatWrapping;
  return t;
}

let softDotTex = null;
function softDot() {
  if (softDotTex) return softDotTex;
  const [c, g] = makeCanvas(64, 64), gr = g.createRadialGradient(32, 32, 0, 32, 32, 32);
  gr.addColorStop(0, 'rgba(255,255,255,1)'); gr.addColorStop(0.5, 'rgba(255,255,255,0.5)'); gr.addColorStop(1, 'rgba(255,255,255,0)');
  g.fillStyle = gr; g.fillRect(0, 0, 64, 64);
  return (softDotTex = new THREE.CanvasTexture(c));
}

function between(mesh, a, b) {
  mesh.position.copy(a).add(b).multiplyScalar(0.5);
  const d = b.clone().sub(a), len = d.length();
  mesh.quaternion.setFromUnitVectors(Y_AXIS, d.multiplyScalar(1 / (len || 1)));
}

export class Character {
  constructor(def, seat) {
    this.def = def; this.look = def.look; this.seat = seat;
    this.root = new THREE.Group();
    this.root.position.copy(seatPos(seat));
    this.root.rotation.y = seatYaw(seat);
    this.t = rand(100);

    // 표정
    this.base = { ...(def.base || {}) };
    this.cur = {}; this.goal = {}; this.over = {};
    for (const k of PARAM_KEYS) { this.cur[k] = this.base[k] || 0; this.goal[k] = this.cur[k]; this.over[k] = 0; }
    this.moodName = 'neutral'; this.moodUntil = 0; this.rest = 'neutral'; this.restK = 0;
    this.blinkAt = rand(1, 4); this.blink = 0; this.blinkRate = 1; this.wink = 0;
    this.talk = null; this.talkOpen = 0; this.talkWide = 0;
    this.jitter = 0; this.nod = 0; this.nodPhase = 0; this.shake = 0; this.bob = 0;
    // 시선
    this.gazeTarget = V(0, 0.6, 2); this.gazeMode = 'player'; this.gazeHold = 0; this.sacc = V(); this.saccAt = 0;
    this.eyeYaw = 0; this.eyePitch = 0; this.headYaw = 0; this.headPitch = 0;
    // 팔
    this.handRest = { R: V(-0.15, 0.08, 0.36), L: V(0.15, 0.08, 0.36) };
    this.hand = { R: this.handRest.R.clone(), L: this.handRest.L.clone() };
    this.handGoal = { R: this.handRest.R.clone(), L: this.handRest.L.clone() };
    this.handCurl = { R: 0.25, L: 0.25 }; this.curlGoal = { R: 0.25, L: 0.25 };
    this.handFlat = { R: 0.85, L: 0.85 }; this.flatGoal = { R: 0.85, L: 0.85 };
    this.handSpeed = { R: 7, L: 7 };
    this.gestureId = 0;

    this._buildBody();
    this._buildHead();
    this._buildEyes();
    this._buildBrows();
    this._buildMouth();
    this._buildHair();
    this._buildOutfit();
    this._buildExtras();
    this.update(0.016);
  }

  /* ---------- 몸 ---------- */
  _mat(color, opt = {}) { return new THREE.MeshPhysicalMaterial({ color, roughness: 0.6, ...opt }); }

  _buildBody() {
    const L = this.look, sx = (this.sx = L.build?.sx || 1), o = L.outfit;
    this.skin = this._mat(L.skin, { roughness: 0.66, specularIntensity: 0.35, sheen: 0.15, sheenRoughness: 0.5, envMapIntensity: 0.4, sheenColor: new THREE.Color(L.skin).lerp(new THREE.Color('#ff5a4a'), 0.35), emissive: new THREE.Color(L.skin).multiplyScalar(0.035) });
    this.cloth = this._mat(o.a, { roughness: o.rough ?? 0.7, clearcoat: o.coat ?? 0, clearcoatRoughness: 0.3, sheen: o.sheen ?? 0.2, sheenColor: new THREE.Color(o.a).multiplyScalar(1.6), envMapIntensity: 0.6 });
    this.sleeve = o.sleeve === 'skin' ? this.skin : o.sleeve ? this._mat(o.sleeve, { roughness: 0.7 }) : this.cloth;

    const spine = (this.spine = new THREE.Group());
    spine.position.set(0, -0.16, 0);
    this.root.add(spine);
    const prof = (this.prof = [[0.15, -0.1], [0.165, 0.1], [0.185, 0.3], [0.2, 0.43], [0.197, 0.5], [0.165, 0.555], [0.095, 0.59], [0.05, 0.602]]);
    const tg = new THREE.LatheGeometry(prof.map(p => new THREE.Vector2(p[0], p[1])), 40);
    tg.scale(sx, 1, 0.6);
    const torso = new THREE.Mesh(tg, this.cloth); torso.castShadow = true; spine.add(torso);
    for (const s of [-1, 1]) {
      const cap = new THREE.Mesh(new THREE.SphereGeometry(0.066, 18, 14), o.bare ? this.skin : this.sleeve);
      cap.position.set(s * 0.178 * sx, 0.49, 0); cap.scale.set(1, 0.92, 0.95); cap.castShadow = true; spine.add(cap);
    }
    if (o.bare) { // 어깨가 드러나는 옷: 윗부분만 살빛으로 덮는다
      const top = prof.filter(p => p[1] >= 0.43).map(p => new THREE.Vector2(p[0] + 0.002, p[1]));
      const sg = new THREE.LatheGeometry([new THREE.Vector2(0.2, 0.445), ...top.slice(1)], 40); sg.scale(sx, 1, 0.6);
      spine.add(new THREE.Mesh(sg, this.skin));
    }
    const neck = new THREE.Mesh(new THREE.CylinderGeometry(0.039, 0.046, 0.12, 18), this.skin);
    neck.position.set(0, 0.64, 0.004); spine.add(neck);
    this.neck = new THREE.Group(); this.neck.position.set(0, 0.672, 0.006); spine.add(this.neck);
    this.head = new THREE.Group(); this.head.scale.setScalar(HEAD_SCALE); this.neck.add(this.head);
    this.face = new THREE.Group(); this.face.position.set(0, 0.118, 0.012); this.head.add(this.face);

    // 팔
    this.arm = {};
    for (const side of ['R', 'L']) {
      const up = new THREE.Mesh(new THREE.CapsuleGeometry(0.05, L1 - 0.03, 6, 14), this.sleeve);
      const fo = new THREE.Mesh(new THREE.CapsuleGeometry(0.041, L2 - 0.03, 6, 14), o.short ? this.skin : this.sleeve);
      up.castShadow = fo.castShadow = true;
      const hand = new THREE.Group();
      const palm = new THREE.Mesh(new RoundedBoxGeometry(0.072, 0.026, 0.078, 3, 0.011), this.skin); palm.position.z = 0.034; palm.castShadow = true; hand.add(palm);
      const fingers = [];
      for (let i = 0; i < 4; i++) {
        const piv = new THREE.Group(); piv.position.set(-0.027 + i * 0.018, 0, 0.07);
        const f = new THREE.Mesh(new THREE.CapsuleGeometry(0.0085, 0.036 + (i === 1 || i === 2 ? 0.008 : 0), 4, 8), this.skin);
        f.rotation.x = Math.PI / 2; f.position.z = 0.024; piv.add(f); hand.add(piv); fingers.push(piv);
      }
      const th = new THREE.Group(); th.position.set(side === 'R' ? 0.036 : -0.036, 0, 0.022);
      const tm = new THREE.Mesh(new THREE.CapsuleGeometry(0.0095, 0.03, 4, 8), this.skin); tm.rotation.x = Math.PI / 2; tm.position.z = 0.02; th.add(tm);
      th.rotation.y = side === 'R' ? 0.7 : -0.7; hand.add(th);
      this.root.add(up, fo, hand);
      this.arm[side] = { up, fo, hand, fingers, th };
    }

    // 의자 등받이
    const chair = new THREE.Mesh(new RoundedBoxGeometry(0.56, 0.86, 0.09, 4, 0.04), new THREE.MeshPhysicalMaterial({ color: 0x1c0c10, roughness: 0.45, clearcoat: 0.3 }));
    chair.position.set(0, 0.1, -0.2); chair.rotation.x = -0.1; chair.castShadow = true; this.root.add(chair);
    const rim = new THREE.Mesh(new RoundedBoxGeometry(0.6, 0.9, 0.06, 4, 0.03), new THREE.MeshStandardMaterial({ color: 0xd9a441, metalness: 1, roughness: 0.3 }));
    rim.position.set(0, 0.1, -0.225); rim.rotation.x = -0.1; this.root.add(rim);
  }

  torsoR(y) {
    const p = this.prof;
    for (let i = 0; i < p.length - 1; i++) if (y <= p[i + 1][1]) { const k = clamp((y - p[i][1]) / (p[i + 1][1] - p[i][1])); return lerp(p[i][0], p[i + 1][0], k); }
    return p[p.length - 1][0];
  }
  torsoZ(x, y) { const r = this.torsoR(y), u = x / this.sx; return 0.6 * Math.sqrt(Math.max(0, r * r - u * u)); }

  /* 몸통 앞면에 덧대는 천 조각 */
  _patch(y0, y1, xl, xr, mat, eps = 0.003, cols = 10, rows = 8) {
    const geo = gridGeo(cols, rows), pos = geo.attributes.position.array;
    for (let r = 0; r <= rows; r++) for (let c = 0; c <= cols; c++) {
      const v = 1 - r / rows, y = lerp(y0, y1, v), x = lerp(xl(v), xr(v), c / cols), i = (r * (cols + 1) + c) * 3;
      pos[i] = x; pos[i + 1] = y; pos[i + 2] = this.torsoZ(x, y) + eps;
    }
    geo.computeVertexNormals();
    const m = new THREE.Mesh(geo, mat); this.spine.add(m);
    return m;
  }

  /* ---------- 머리 ---------- */
  shape(nx, ny, nz, s = 1, out = V()) {
    const h = this.hs;
    let x = nx * h.rx * this._tx(ny), z = nz * (nz > 0 ? h.rzF * this._tz(ny) : h.rzB * (ny < 0 ? 1 - 0.5 * h.jaw * Math.pow(-ny, 2) : 1));
    const y = ny * h.ry * (ny > 0 ? 1 - 0.06 * ny * ny : 1);
    return out.set(x * s, y * s, z * s);
  }
  /* 얼굴 앞면에서 (x, y) 지점의 z */
  faceZ(x, y) {
    const h = this.hs, ny = clamp(y / h.ry, -0.999, 0.999);
    const nx = x / (h.rx * this._tx(ny)), nz2 = 1 - nx * nx - ny * ny;
    return Math.sqrt(Math.max(0.0004, nz2)) * h.rzF * this._tz(ny);
  }
  /* 높이에 따른 얼굴 너비와 앞뒤 두께: 볼은 도톰하게, 턱 끝에서 좁아진다 */
  _tx(ny) { if (ny >= 0) return 1; const k = -ny, h = this.hs; return (1 + h.cheek * Math.sin(Math.PI * Math.min(1, k * 1.1)) * 0.24) * (1 - h.jaw * Math.pow(k, 2.3)); }
  _tz(ny) { if (ny >= 0) return 1; const k = -ny; return (1 + 0.05 * Math.sin(Math.PI * Math.min(1, k * 1.2))) * (1 - 0.22 * this.hs.jaw * Math.pow(k, 2.3)); }
  faceNormal(x, y, out = V()) {
    const e = 0.002, dx = (this.faceZ(x + e, y) - this.faceZ(x - e, y)) / (2 * e), dy = (this.faceZ(x, y + e) - this.faceZ(x, y - e)) / (2 * e);
    return out.set(-dx, -dy, 1).normalize();
  }

  _buildHead() {
    const L = this.look;
    this.hs = { rx: 0.112 * (L.headW || 1), ry: 0.132 * (L.headH || 1), rzF: 0.118, rzB: 0.128, jaw: L.jaw ?? 0.38, cheek: L.cheek ?? 0.5 };
    const geo = new THREE.SphereGeometry(1, 56, 44), p = geo.attributes.position, v = V();
    for (let i = 0; i < p.count; i++) { this.shape(p.getX(i), p.getY(i), p.getZ(i), 1, v); p.setXYZ(i, v.x, v.y, v.z); }
    geo.computeVertexNormals();
    const skull = new THREE.Mesh(geo, this.skin); skull.castShadow = true; this.face.add(skull);
    for (const s of [-1, 1]) {
      const ear = new THREE.Mesh(new THREE.SphereGeometry(1, 14, 10), this.skin);
      ear.scale.set(0.012, 0.028, 0.02); ear.position.set(s * this.hs.rx * 0.985, -0.004, -0.012); ear.rotation.y = s * 0.35; this.face.add(ear);
    }
    const n = L.nose || {}, ny = -0.03;
    const noseMat = this.skin.clone(); noseMat.color.lerp(new THREE.Color('#e8705a'), 0.12);
    const nose = new THREE.Mesh(new THREE.SphereGeometry(1, 18, 14), noseMat);
    nose.scale.set(0.0105 * (n.w || 1), 0.0125 * (n.h || 1), 0.014 * (n.d || 1));
    nose.position.set(0, ny + 0.004, this.faceZ(0, ny) + 0.001); this.face.add(nose);
    // 볼의 홍조
    this.blushMat = new THREE.MeshBasicMaterial({ map: softDot(), color: 0xff5a6e, transparent: true, opacity: 0, depthWrite: false });
    for (const s of [-1, 1]) {
      const x = s * 0.056, y = -0.03, m = new THREE.Mesh(new THREE.CircleGeometry(0.024, 20), this.blushMat), nn = this.faceNormal(x, y);
      m.position.set(x, y, this.faceZ(x, y)).addScaledVector(nn, 0.0015); m.lookAt(m.position.clone().add(nn)); m.renderOrder = 2; this.face.add(m);
    }
    // 식은땀
    const sg = new THREE.SphereGeometry(1, 12, 10); { const sp = sg.attributes.position; for (let i = 0; i < sp.count; i++) { const yy = sp.getY(i); if (yy > 0) { const k = 1 - yy * 0.75; sp.setX(i, sp.getX(i) * k); sp.setZ(i, sp.getZ(i) * k); sp.setY(i, yy * 1.7); } } sg.computeVertexNormals(); }
    this.sweat = new THREE.Mesh(sg, new THREE.MeshPhysicalMaterial({ color: 0xbfe6ff, roughness: 0.05, transparent: true, opacity: 0.85, emissive: 0x4a90c0, emissiveIntensity: 0.4 }));
    this.sweat.scale.setScalar(0.0001); this.face.add(this.sweat);
  }

  _buildEyes() {
    const L = this.look, e = L.eye || {}, hw = L.headW || 1;
    const R = (this.eyeR = 0.0215 * (e.size || 1)), ex = (this.eyeX = 0.042 * hw * (e.gap || 1)), ey = (this.eyeY = 0.014 + (e.y || 0));
    const white = new THREE.MeshPhysicalMaterial({ color: 0xdedad2, roughness: 0.2, clearcoat: 0.6, clearcoatRoughness: 0.08, envMapIntensity: 0.4 });
    const irisTex = irisTexture(e.color || '#4a2e1a');
    const irisMat = new THREE.MeshPhysicalMaterial({ map: irisTex, emissive: 0xffffff, emissiveMap: irisTex, emissiveIntensity: 0.55, roughness: 0.25, clearcoat: 0.5, clearcoatRoughness: 0.06, envMapIntensity: 0.25 });
    const pupilMat = new THREE.MeshBasicMaterial({ color: 0x020203 });
    const shine = new THREE.MeshBasicMaterial({ color: new THREE.Color(1.15, 1.15, 1.15) });
    const lidCol = new THREE.Color(L.skin).multiplyScalar(0.94); if (e.shadow) lidCol.lerp(new THREE.Color(e.shadow), 0.55);
    const lidMat = this._mat(lidCol, { roughness: 0.5 });
    const lashMat = new THREE.MeshBasicMaterial({ color: e.lashColor || 0x140c0a });
    this.eyes = [];
    for (const s of [-1, 1]) {
      const g = new THREE.Group();
      g.position.set(s * ex, ey, this.faceZ(s * ex, ey) - R * 0.6); g.rotation.y = s * 0.15; this.face.add(g);
      g.add(new THREE.Mesh(new THREE.SphereGeometry(R, 24, 18), white));
      const ball = new THREE.Group(); g.add(ball);
      const iris = new THREE.Mesh(new THREE.SphereGeometry(R * 1.006, 24, 8, 0, TAU, 0, 0.66), irisMat); iris.rotation.x = Math.PI / 2; ball.add(iris);
      const pupil = new THREE.Mesh(new THREE.SphereGeometry(R * 1.014, 20, 6, 0, TAU, 0, 0.3), pupilMat); pupil.rotation.x = Math.PI / 2; ball.add(pupil);
      for (const [dx, dy, r] of [[-0.3, 0.36, 0.17], [0.26, -0.2, 0.08]]) {
        const d = V(dx, dy, 0.88).normalize(), h = new THREE.Mesh(new THREE.CircleGeometry(R * r, 12), shine);
        h.position.copy(d).multiplyScalar(R * 1.035); h.lookAt(d.multiplyScalar(2)); g.add(h);
      }
      const lidU = new THREE.Group(), lidL = new THREE.Group(); g.add(lidU, lidL);
      lidU.add(new THREE.Mesh(new THREE.SphereGeometry(R * 1.1, 28, 12, 0, TAU, 0, Math.PI / 2), lidMat));
      lidL.add(new THREE.Mesh(new THREE.SphereGeometry(R * 1.09, 28, 10, 0, TAU, Math.PI / 2, Math.PI / 2), lidMat));
      const lash = new THREE.Mesh(new THREE.TorusGeometry(R * 1.1, 0.0015 + 0.0016 * (e.lash || 0), 6, 22, Math.PI), lashMat);
      lash.rotation.x = Math.PI / 2; lidU.add(lash);
      if ((e.lash || 0) > 0.5) { // 눈꼬리
        const tip = new THREE.Mesh(new THREE.ConeGeometry(0.0028, 0.012, 6), lashMat);
        tip.position.set(s * R * 1.1, 0.002, R * 0.12); tip.rotation.z = -s * 1.1; lidU.add(tip);
      }
      this.eyes.push({ s, g, ball, pupil, lidU, lidL });
    }
  }

  _buildBrows() {
    const b = this.look.brow || {};
    this.browMat = this._mat(b.color || this.look.hair.color, { roughness: 0.7 });
    this.brows = [];
    const N = 9;
    for (const s of [-1, 1]) {
      const geo = new THREE.BufferGeometry(), idx = [];
      geo.setAttribute('position', new THREE.BufferAttribute(new Float32Array((N + 1) * 4 * 3), 3));
      for (let i = 0; i < N; i++) for (let k = 0; k < 4; k++) {
        const a = i * 4 + k, c = i * 4 + ((k + 1) % 4), d = a + 4, f = c + 4;
        if (s > 0) idx.push(a, c, d, c, f, d); else idx.push(a, d, c, c, d, f);
      }
      geo.setIndex(idx);
      const m = new THREE.Mesh(geo, this.browMat); m.frustumCulled = false; this.face.add(m);
      this.brows.push({ s, geo, N });
    }
  }

  _updateBrows() {
    const c = this.cur, b = this.look.brow || {}, R = this.eyeR;
    const T = 0.0062 * (b.thick || 1), by = this.eyeY + R * 1.62 + 0.004 + (b.y || 0);
    for (const br of this.brows) {
      const s = br.s, raise = s < 0 ? c.browR : c.browL, pos = br.geo.attributes.position.array;
      const knit = Math.max(0, -c.browIn);
      const inner = c.browIn * 0.0085 + raise * 0.006, outer = raise * 0.0078 - Math.max(0, c.browIn) * 0.004 + knit * 0.003;
      const xi = s * (this.eyeX - R * 1.08 - knit * 0.004), xo = s * (this.eyeX + R * 1.38 * (b.len || 1));
      for (let i = 0; i <= br.N; i++) {
        const u = i / br.N, x = lerp(xi, xo, u);
        const y = by + inner * (1 - u) * (1 - u) + outer * Math.pow(u, 1.3) + (0.0045 + raise * 0.002) * Math.sin(Math.PI * Math.pow(u, 0.8)) - 0.004 * u * u;
        const th = T * (1 - 0.6 * u) * (u < 0.12 ? 0.6 + 3.3 * u : 1), z = this.faceZ(x, y) + 0.003, k = i * 12;
        pos[k] = x; pos[k + 1] = y + th / 2; pos[k + 2] = z;
        pos[k + 3] = x; pos[k + 4] = y; pos[k + 5] = z + 0.0042;
        pos[k + 6] = x; pos[k + 7] = y - th / 2; pos[k + 8] = z;
        pos[k + 9] = x; pos[k + 10] = y; pos[k + 11] = z - 0.003;
      }
      br.geo.attributes.position.needsUpdate = true;
      br.geo.computeVertexNormals();
    }
  }

  _buildMouth() {
    const m = this.look.mouth || {}, N = (this.mouthN = 16);
    const lipMat = this._mat(m.color || '#b5625a', { roughness: m.gloss ? 0.22 : 0.45, clearcoat: m.gloss || 0, clearcoatRoughness: 0.1 });
    const mk = (rows, mat) => { const mesh = new THREE.Mesh(gridGeo(N, rows), mat); mesh.frustumCulled = false; this.face.add(mesh); return mesh.geometry; };
    this.mouth = {
      inner: mk(1, new THREE.MeshBasicMaterial({ color: 0x2a0709 })),
      teeth: mk(1, new THREE.MeshStandardMaterial({ color: 0xf4f0e6, roughness: 0.35, emissive: 0x2a2826 })),
      tongue: mk(1, new THREE.MeshStandardMaterial({ color: 0xc7505a, roughness: 0.5 })),
      upper: mk(2, lipMat), lower: mk(2, lipMat),
    };
    this.mouthY = -0.064 + (m.y || 0);
  }

  _updateMouth() {
    const c = this.cur, m = this.look.mouth || {}, N = this.mouthN, M = this.mouth, my = this.mouthY;
    const open = clamp(c.open + this.talkOpen, 0, 1), wide = clamp(c.wide + this.talkWide, -1, 1);
    const smile = c.smile, pucker = Math.max(0, -wide), press = c.press;
    const W = 0.027 * (m.w || 1) * (1 + 0.2 * Math.max(0, wide) + 0.2 * Math.max(0, smile) - 0.36 * pucker);
    const lipU = 0.0048 * (m.lipU || 1) * (1 - 0.6 * press) * (1 + 0.45 * pucker) * (1 - 0.22 * Math.max(0, smile));
    const lipL = 0.0066 * (m.lipL || 1) * (1 - 0.6 * press) * (1 + 0.45 * pucker) * (1 - 0.15 * Math.max(0, smile));
    const grin = Math.max(0, smile - 0.55) * 0.012; // 활짝 웃으면 이가 보인다
    const pu = M.upper.attributes.position.array, pl = M.lower.attributes.position.array, pi = M.inner.attributes.position.array, pt = M.teeth.attributes.position.array, pg = M.tongue.attributes.position.array;
    const C = N + 1;
    this._lipTop = my;
    for (let i = 0; i <= N; i++) {
      const s = (i / N) * 2 - 1, as = Math.abs(s), x = s * W;
      const side = 1 + c.asym * Math.sign(s) * 0.9;
      const yMid = my + smile * 0.0098 * side * Math.pow(as, 1.8) - smile * 0.0026 + (c.asym * s) * 0.0012;
      const bell = Math.pow(Math.max(0, 1 - s * s), 0.62 - 0.2 * pucker);
      const yU = yMid + (open * 0.0045 + c.upper * 0.0045 + grin * 0.35 + 0.0004) * bell;
      const yL = yMid - (open * 0.022 + grin * 0.65 + 0.0004) * bell;
      const tU = lipU * Math.pow(Math.max(0, 1 - Math.pow(as, 2.4)), 0.6) * (1 - 0.16 * Math.exp(-(s * s) / 0.03));
      const tL = lipL * Math.pow(Math.max(0, 1 - s * s), 0.55);
      const zp = 0.0022 + 0.007 * pucker * (1 - as * as);
      const zU = this.faceZ(x, yU) , zL = this.faceZ(x, yL);
      const a = i * 3;
      // 윗입술: 바깥 → 볼록한 가운데 → 안쪽
      pu[a] = x; pu[a + 1] = yU + tU; pu[a + 2] = this.faceZ(x, yU + tU) + 0.0008 + zp * 0.4;
      pu[a + C * 3] = x; pu[a + C * 3 + 1] = yU + tU * 0.45; pu[a + C * 3 + 2] = zU + zp + 0.0038 * (1 - as * as);
      pu[a + C * 6] = x; pu[a + C * 6 + 1] = yU; pu[a + C * 6 + 2] = zU + zp + 0.0012;
      // 아랫입술: 안쪽 → 볼록한 가운데 → 바깥
      pl[a] = x; pl[a + 1] = yL; pl[a + 2] = zL + zp + 0.0012;
      pl[a + C * 3] = x; pl[a + C * 3 + 1] = yL - tL * 0.5; pl[a + C * 3 + 2] = zL + zp + 0.0046 * (1 - as * as);
      pl[a + C * 6] = x; pl[a + C * 6 + 1] = yL - tL; pl[a + C * 6 + 2] = this.faceZ(x, yL - tL) + 0.0008 + zp * 0.4;
      // 입 안
      pi[a] = x; pi[a + 1] = yU; pi[a + 2] = zU + 0.0011 + zp * 0.5;
      pi[a + C * 3] = x; pi[a + C * 3 + 1] = yL; pi[a + C * 3 + 2] = zL + 0.0011 + zp * 0.5;
      // 윗니
      const tb = Math.max(yL, yU - 0.0072 * bell);
      pt[a] = x * 0.92; pt[a + 1] = yU; pt[a + 2] = zU + 0.0017 + zp * 0.5;
      pt[a + C * 3] = x * 0.92; pt[a + C * 3 + 1] = tb; pt[a + C * 3 + 2] = this.faceZ(x, tb) + 0.0017 + zp * 0.5;
      // 혀
      const gt = Math.min(yL + (yU - yL) * 0.42, yU - 0.0075 * bell);
      pg[a] = x * 0.7; pg[a + 1] = Math.max(gt, yL); pg[a + 2] = zL + 0.0014 + zp * 0.5;
      pg[a + C * 3] = x * 0.7; pg[a + C * 3 + 1] = yL; pg[a + C * 3 + 2] = zL + 0.0014 + zp * 0.5;
      if (i === N / 2) this._lipTop = yU + tU;
    }
    for (const k in M) M[k].attributes.position.needsUpdate = true;
    M.upper.computeVertexNormals(); M.lower.computeVertexNormals(); M.teeth.computeVertexNormals(); M.tongue.computeVertexNormals();
    if (this.stache) this.stache.position.y = (this._lipTop - my) * 0.8;
  }

  /* 머리카락 덮개: test가 양수인 곳이 머리카락이다. 가장자리는 두피 안으로 파고들게 해서 매끈한 선을 만든다 */
  _cap(test, scale = 1.05, mat = this.hairMat, lift = null, seg = [120, 80]) {
    const src = new THREE.SphereGeometry(1, seg[0], seg[1]), p = src.attributes.position, ix = src.index.array;
    const val = new Float32Array(p.count), pos = new Float32Array(p.count * 3), v = V();
    for (let i = 0; i < p.count; i++) {
      const nx = p.getX(i), ny = p.getY(i), nz = p.getZ(i);
      let t = test(nx, ny, nz); if (t === true) t = 1; else if (t === false) t = -1;
      val[i] = t;
      const k = clamp((t + 0.05) / 0.1), sm = k * k * (3 - 2 * k);
      this.shape(nx, ny, nz, lerp(0.955, scale, sm), v);
      if (lift && t > 0) lift(v, nx, ny, nz);
      pos[i * 3] = v.x; pos[i * 3 + 1] = v.y; pos[i * 3 + 2] = v.z;
    }
    const idx = [];
    for (let i = 0; i < ix.length; i += 3) if (val[ix[i]] > -0.06 || val[ix[i + 1]] > -0.06 || val[ix[i + 2]] > -0.06) idx.push(ix[i], ix[i + 1], ix[i + 2]);
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(pos, 3)); geo.setIndex(idx); geo.computeVertexNormals();
    const m = new THREE.Mesh(geo, mat); m.castShadow = true; this.face.add(m);
    return m;
  }

  _buildHair() {
    const h = this.look.hair, st = h.style;
    const mat = (this.hairMat = new THREE.MeshPhysicalMaterial({ color: h.color, roughness: 0.42, sheen: 0.6, sheenRoughness: 0.35, sheenColor: new THREE.Color(h.color).lerp(new THREE.Color('#ffffff'), 0.22), clearcoat: 0.3, clearcoatRoughness: 0.35, envMapIntensity: 0.7, side: THREE.DoubleSide }));
    const ss = (a, b, x) => { const t = clamp((x - a) / (b - a)); return t * t * (3 - 2 * t); };
    const add = (geo, x, y, z, m = mat) => { const o = new THREE.Mesh(geo, m); o.position.set(x, y, z); o.castShadow = true; this.face.add(o); return o; };
    // 기본 머리선: 이마선 hl, 옆은 귀 앞까지, 뒤는 목덜미까지 (양수면 머리카락)
    const line = (hl, nape = 0.45, burn = 0.5) => (nx, ny, nz) => {
      const front = hl - burn * ss(0.6, 0.92, Math.abs(nx)), back = lerp(hl - burn, -nape, ss(0.12, -0.45, nz));
      return ny - (nz > 0.12 ? front : back);
    };
    if (st === 'slick') {
      // 뒤로 넘긴 머리: M자 이마
      const f = line(0.5, 0.5, 0.6);
      this._cap((nx, ny, nz) => f(nx, ny - (nz > 0.12 ? 0.1 * Math.exp(-Math.pow((Math.abs(nx) - 0.42) / 0.16, 2)) : 0), nz), 1.075, mat, (v, nx, ny, nz) => { if (ny > 0.3) v.y += 0.006; v.z -= Math.max(0, ny) * 0.008; });
    } else if (st === 'tufts') {
      // 옆과 뒤만 남은 흰머리
      this._cap((nx, ny, nz) => Math.min(0.5 - ny, ny + 0.42, 0.3 - 0.35 * Math.max(0, ny) - nz), 1.075, mat, v => { v.x *= 1.03; });
      this._cap((nx, ny, nz) => Math.min(ny - 0.82, 0.45 - nz), 1.012, mat);
    } else if (st === 'spiky') {
      const dark = mat.clone(); dark.color.multiplyScalar(0.5);
      this._cap(line(0.56, 0.4, 0.45), 1.022, dark);
      this._cap((nx, ny, nz) => Math.min(ny - 0.52, 0.6 - Math.abs(nx)), 1.075, mat, v => { v.y += 0.012; });
      const cone = new THREE.ConeGeometry(0.02, 0.07, 7);
      for (let i = 0; i < 16; i++) {
        const a = ((i % 4) - 1.5) * 0.3 + rand(-0.06, 0.06), row = Math.floor(i / 4), fz = 0.55 - row * 0.42;
        const d = V(Math.sin(a) * 0.5, 0.85, fz * 0.6).normalize(), p = this.shape(d.x, d.y, d.z, 1.05), sp = add(cone, p.x, p.y + 0.015, p.z);
        sp.quaternion.setFromUnitVectors(Y_AXIS, V(d.x * 0.8, 1, 0.5 - row * 0.25).normalize()); sp.scale.setScalar(rand(0.85, 1.25));
      }
    } else if (st === 'bob') {
      // 단발: 앞머리가 눈썹 위까지, 옆과 뒤는 턱선까지
      this._cap((nx, ny, nz) => {
        const fr = ny - (0.47 + 0.03 * Math.sin(nx * 24) - 0.62 * ss(0.5, 0.8, Math.abs(nx)));
        return nz > 0.3 ? fr : Math.min(ny + 0.8, Math.max(fr, 0.34 - nz));
      }, 1.085, mat, (v, nx, ny, nz) => { if (ny < -0.2 && nz <= 0.3) { v.x *= 1 + 0.16 * -ny; v.z *= 1 + 0.08 * -ny; } if (nz > 0.3 && ny < 0.6) v.z += 0.004; });
    } else if (st === 'long') {
      // 긴 머리: 옆으로 넘긴 앞머리와 어깨까지 내려오는 머리
      this._cap((nx, ny, nz) => {
        const fr = ny - (0.38 + 0.26 * nx + 0.025 * Math.sin(nx * 20) - 0.7 * ss(0.5, 0.82, Math.abs(nx)));
        return nz > 0.25 ? fr : Math.min(ny + 0.3, Math.max(fr, 0.3 - nz));
      }, 1.075, mat, (v, nx, ny, nz) => { if (nz > 0.25) v.z += 0.004; });
      const back = this._cap((nx, ny, nz) => Math.min(0.36 - nz, 0.25 - ny), 1, mat, (v, nx, ny, nz) => {
        const k = Math.max(0, -ny + 0.25);
        v.x = nx * this.hs.rx * (1.1 + 0.25 * k); v.z = nz * this.hs.rzB * (1.08 + 0.1 * k) - 0.01; v.y = ny * 0.3 - 0.01 + Math.sin(nx * 9) * 0.006 * k;
      }, [64, 44]);
      if (h.tip) { // 끝으로 갈수록 다른 빛
        const g = back.geometry, p = g.attributes.position, col = new Float32Array(p.count * 3), c0 = new THREE.Color(h.color), c1 = new THREE.Color(h.tip), cc = new THREE.Color();
        for (let i = 0; i < p.count; i++) { cc.copy(c0).lerp(c1, ss(-0.08, -0.26, p.getY(i))); col[i * 3] = cc.r; col[i * 3 + 1] = cc.g; col[i * 3 + 2] = cc.b; }
        g.setAttribute('color', new THREE.BufferAttribute(col, 3));
        const m2 = mat.clone(); m2.color.set(0xffffff); m2.vertexColors = true; back.material = m2;
      }
    } else if (st === 'bun') {
      // 올림머리
      this._cap(line(0.56, 0.42, 0.42), 1.05, mat, (v, nx, ny, nz) => { if (ny > 0.4) v.y += 0.004; });
      const bun = add(new THREE.SphereGeometry(0.052, 20, 16), 0, 0.118, -0.075); bun.scale.set(1.1, 0.9, 1);
      const pin = add(new THREE.CylinderGeometry(0.003, 0.003, 0.16, 6), 0, 0.125, -0.075, new THREE.MeshStandardMaterial({ color: 0xd9a441, metalness: 1, roughness: 0.25 }));
      pin.rotation.z = 1.1;
    }
  }

  _buildOutfit() {
    const o = this.look.outfit, sx = this.sx;
    const B = c => this._mat(c, { roughness: 0.65 });
    const goldM = new THREE.MeshStandardMaterial({ color: 0xd9a441, metalness: 1, roughness: 0.25 });
    const addS = (geo, mat, x, y, z) => { const m = new THREE.Mesh(geo, mat); m.position.set(x, y, z); this.spine.add(m); return m; };
    if (o.style === 'suit' || o.style === 'vest' || o.style === 'leather' || o.style === 'cardigan') {
      const top = o.vTop ?? 0.075, y0 = o.vBot ?? 0.3;
      this._patch(y0, 0.598, v => -top * v, v => top * v, B(o.b)); // 셔츠
      if (o.lapel) for (const s of [-1, 1]) {
        const lm = this._mat(o.lapel, { roughness: 0.3, clearcoat: 0.6 });
        this._patch(y0 - 0.02, 0.585, v => s * (top * v + (s > 0 ? 0 : 0.05 * Math.sin(Math.PI * v) + 0.012)), v => s * (top * v + (s > 0 ? 0.05 * Math.sin(Math.PI * v) + 0.012 : 0)), lm, 0.0055, 4, 8);
      }
      if (o.tie) this._patch(y0 + 0.02, 0.585, v => -0.019 - 0.008 * Math.sin(Math.PI * v), v => 0.019 + 0.008 * Math.sin(Math.PI * v), this._mat(o.tie, { roughness: 0.35, sheen: 1 }), 0.006, 4, 8);
      if (o.bow) for (const s of [-1, 1]) { const c = addS(new THREE.ConeGeometry(0.022, 0.05, 10), this._mat(o.bow, { roughness: 0.4, sheen: 1 }), s * 0.03, 0.585, this.torsoZ(0, 0.585) + 0.014); c.rotation.z = s * Math.PI / 2; c.scale.z = 0.5; }
      if (o.bow) addS(new THREE.SphereGeometry(0.011, 10, 8), this._mat(o.bow), 0, 0.585, this.torsoZ(0, 0.585) + 0.016);
      if (o.buttons) for (let i = 0; i < 3; i++) { const y = y0 - 0.05 - i * 0.07; addS(new THREE.SphereGeometry(0.008, 10, 8), goldM, 0, y, this.torsoZ(0, y) + 0.004); }
      if (o.chain) for (let i = 0; i < 25; i++) { const a = (i / 24 - 0.5) * 2.3, x = Math.sin(a) * 0.06, y = 0.6 - (1 - Math.abs(a) / 1.15) * 0.1; addS(new THREE.SphereGeometry(0.0045, 8, 6), goldM, x, y, Math.max(this.torsoZ(x, y), 0.02) + 0.007); }
    } else if (o.style === 'hoodie') {
      const hood = addS(new THREE.TorusGeometry(0.085, 0.036, 12, 28), this.cloth, 0, 0.59, -0.035); hood.rotation.x = Math.PI / 2 - 0.45; hood.scale.set(1.1, 1.15, 1);
      const zip = new THREE.MeshBasicMaterial({ color: new THREE.Color(...(o.glow || [1.5, 0.4, 2.4])) });
      this.glowMats = [zip];
      this._patch(0.02, 0.57, () => -0.005, () => 0.005, zip, 0.004, 1, 10);
      for (const s of [-1, 1]) this._patch(0.3, 0.5, v => s * (0.15 * sx) - 0.004, v => s * (0.15 * sx) + 0.004, zip, 0.004, 1, 6);
      this._patch(0.53, 0.598, v => -0.04 * v, v => 0.04 * v, B(o.b));
    } else if (o.style === 'dress') {
      // 진주 목걸이
      const pearl = new THREE.MeshPhysicalMaterial({ color: 0xfff6ea, roughness: 0.18, clearcoat: 1, sheen: 1 });
      for (let i = 0; i < 22; i++) {
        const a = (i / 21 - 0.5) * 2.5, x = Math.sin(a) * 0.075, y = 0.6 - (1 - Math.abs(a) / 1.25) * 0.07;
        addS(new THREE.SphereGeometry(0.0065, 10, 8), pearl, x, y, Math.max(this.torsoZ(x, y), 0.02) + 0.006);
      }
      this._patch(0.36, 0.447, v => -0.14 * sx, v => 0.14 * sx, this._mat(o.b || o.a, { roughness: 0.25, clearcoat: 0.6 }), 0.004, 12, 3);
    }
  }

  _buildExtras() {
    const ex = this.look.extras || [], R = this.eyeR, goldM = new THREE.MeshStandardMaterial({ color: 0xd9a441, metalness: 1, roughness: 0.22 });
    const add = (geo, mat, x, y, z, parent = this.face) => { const m = new THREE.Mesh(geo, mat); m.position.set(x, y, z); parent.add(m); return m; };
    if (ex.includes('glasses') || ex.includes('shades')) {
      const shades = ex.includes('shades'), g = new THREE.Group();
      const zf = this.faceZ(this.eyeX, this.eyeY) + R * 0.62;
      const lens = new THREE.MeshPhysicalMaterial(shades ? { color: 0x08080c, roughness: 0.05, metalness: 0.6, clearcoat: 1 } : { color: 0xcfe8ff, roughness: 0.02, transparent: true, opacity: 0.14, envMapIntensity: 3 });
      const frame = shades ? new THREE.MeshStandardMaterial({ color: 0x111111, metalness: 0.6, roughness: 0.3 }) : goldM;
      for (const s of [-1, 1]) {
        add(new THREE.TorusGeometry(R * 1.3, 0.002, 8, 28), frame, s * this.eyeX, this.eyeY, zf, g);
        add(new THREE.CircleGeometry(R * 1.3, 24), lens, s * this.eyeX, this.eyeY, zf, g);
        const arm = add(new THREE.CylinderGeometry(0.0016, 0.0016, 0.1, 6), frame, s * (this.eyeX + R * 1.45), this.eyeY + 0.002, zf - 0.05, g); arm.rotation.x = Math.PI / 2; arm.rotation.z = s * 0.14;
      }
      const br = add(new THREE.CylinderGeometry(0.0018, 0.0018, this.eyeX * 2 - R * 2.6, 6), frame, 0, this.eyeY + 0.004, zf, g); br.rotation.z = Math.PI / 2;
      if (shades) { g.position.set(0, 0.078, -0.03); g.rotation.x = -0.62; } // 머리 위에 걸친 선글라스
      this.face.add(g); this.glasses = g;
    }
    if (ex.includes('mustache')) {
      const st = (this.stache = new THREE.Group()), m = this.hairMat.clone(); m.side = THREE.FrontSide;
      if (this.look.brow?.color) m.color.set(this.look.brow.color);
      for (const s of [-1, 1]) {
        const y = this.mouthY + 0.0125, x = s * 0.014;
        const h = add(new THREE.SphereGeometry(1, 14, 10), m, x, y, this.faceZ(x, y) + 0.004, st);
        h.scale.set(0.019, 0.0065, 0.008); h.rotation.z = -s * 0.28;
      }
      this.face.add(st);
    }
    if (ex.includes('earrings')) {
      this.earrings = [];
      for (const s of [-1, 1]) {
        const piv = new THREE.Group(); piv.position.set(s * this.hs.rx * 0.99, -0.03, -0.012); this.face.add(piv);
        add(new THREE.CylinderGeometry(0.0012, 0.0012, 0.03, 5), goldM, 0, -0.015, 0, piv);
        add(new THREE.OctahedronGeometry(0.009, 0), new THREE.MeshBasicMaterial({ color: new THREE.Color(2.2, 1.7, 0.8) }), 0, -0.036, 0, piv).scale.y = 1.6;
        this.earrings.push(piv);
      }
    }
    if (ex.includes('stud')) add(new THREE.SphereGeometry(0.005, 8, 6), new THREE.MeshBasicMaterial({ color: new THREE.Color(1.6, 2.0, 2.4) }), this.hs.rx * 0.99, -0.024, -0.008);
    if (ex.includes('hairpin')) {
      const pin = add(new THREE.OctahedronGeometry(0.014, 0), new THREE.MeshBasicMaterial({ color: new THREE.Color(2.4, 1.9, 0.5) }), 0.078, 0.07, 0.085); pin.scale.set(1.5, 0.6, 0.5); pin.rotation.z = 0.5;
    }
    if (ex.includes('mole')) add(new THREE.SphereGeometry(0.0022, 8, 6), new THREE.MeshBasicMaterial({ color: 0x2a1410 }), 0.03, -0.052, this.faceZ(0.03, -0.052) + 0.0006);
    if (ex.includes('headphones')) { // 목에 건 헤드폰
      const blk = new THREE.MeshPhysicalMaterial({ color: 0x0c0c10, roughness: 0.3, clearcoat: 0.8 });
      const glow = new THREE.MeshBasicMaterial({ color: new THREE.Color(...(this.look.outfit.glow || [0.4, 2.2, 2.4])) });
      (this.glowMats = this.glowMats || []).push(glow);
      const band = add(new THREE.TorusGeometry(0.078, 0.01, 8, 28, Math.PI * 1.25), blk, 0, 0.6, -0.012, this.spine);
      band.rotation.set(Math.PI / 2 - 0.3, 0, Math.PI * 0.875 + Math.PI);
      for (const s of [-1, 1]) {
        const cup = add(new THREE.CylinderGeometry(0.036, 0.036, 0.03, 20), blk, s * 0.072, 0.57, 0.045, this.spine); cup.rotation.z = Math.PI / 2; cup.rotation.y = s * 0.5;
        const ring = add(new THREE.TorusGeometry(0.025, 0.0045, 6, 24), glow, s * 0.087, 0.57, 0.053, this.spine); ring.rotation.y = Math.PI / 2 + s * 0.5;
      }
    }
    if (ex.includes('wrinkles')) {
      const lm = new THREE.LineBasicMaterial({ color: new THREE.Color(this.look.skin).multiplyScalar(0.62) });
      const arc = (pts) => { const g = new THREE.BufferGeometry().setFromPoints(pts.map(([x, y]) => V(x, y, this.faceZ(x, y) + 0.0008))); this.face.add(new THREE.Line(g, lm)); };
      for (const y of [0.082, 0.094]) arc(Array.from({ length: 13 }, (_, i) => [(i / 12 - 0.5) * 0.09, y + Math.sin((i / 12) * Math.PI) * 0.003]));
      for (const s of [-1, 1]) arc(Array.from({ length: 8 }, (_, i) => [s * (0.022 + i * 0.0022), -0.032 - i * 0.0042]));
    }
  }

  /* ---------- 바깥에서 부르는 것 ---------- */

  /* 표정을 바꾼다. hold초 뒤에는 평소 얼굴(rest)로 돌아간다 */
  setMood(name, k = 1, hold = 0) {
    const e = EXPR[name] || EXPR.neutral;
    for (const key of PARAM_KEYS) this.goal[key] = (this.base[key] || 0) * (1 - 0.6 * k) + (e[key] || 0) * k;
    this.moodName = name; this.moodK = k;
    this.moodUntil = hold > 0 ? this.t + hold : 0;
    this.blinkRate = name === 'nervous' || name === 'afraid' ? 3 : name === 'bored' ? 0.6 : name === 'poker' || name === 'tense' ? 0.5 : 1;
    this.jitter = name === 'nervous' || name === 'afraid' ? 1 : name === 'angry' ? 0.4 : 0;
    if (name === 'laugh') this.bob = 1;
  }
  /* 평소 얼굴을 정한다 (판의 흐름에 따라 바뀌는 기본 기분) */
  setRest(name, k = 0.6) { this.rest = name; this.restK = k; if (!this.moodUntil) this.setMood(name, k); }

  /* 눈길 */
  lookAt(mode, hold = 0, point = null) {
    this.gazeMode = mode; if (point) this.gazePoint = point.clone();
    this.gazeHold = hold > 0 ? this.t + hold : 0;
  }

  /* 말하기: 입 모양을 음절에 맞춘다. 끝나면 풀리는 약속을 돌려준다 */
  say(text, onSyllable) {
    const vis = visemesOf(text), rate = this.def.voice?.rate || 6.5;
    let t = 0;
    const seq = vis.map(v => { const start = t; t += v.v ? 1 / rate : (v.pause || 0.3) * 0.16; return { ...v, start, end: t }; });
    this.talk = { seq, t: 0, dur: t, i: -1, onSyllable };
    return wait(t + 0.15);
  }
  stopTalk() { this.talk = null; }

  nodYes(k = 1) { this.nod = k; this.nodPhase = 0; }
  shakeNo(k = 1) { this.shake = k; this.nodPhase = 0; }
  winkOnce() { this.wink = 1; }

  headWorld(out = V()) { return this.face.getWorldPosition(out); }
  toLocal(world) { return this.root.worldToLocal(world.clone()); }

  /* 손을 목표로 보낸다 */
  async _hand(side, pos, { curl, flat, speed = 7, hold = 0.3 } = {}) {
    this.handGoal[side].copy(pos); this.handSpeed[side] = speed;
    if (curl !== undefined) this.curlGoal[side] = curl;
    if (flat !== undefined) this.flatGoal[side] = flat;
    await wait(hold);
  }
  _restHand(side, speed = 6) { this.handGoal[side].copy(this.handRest[side]); this.curlGoal[side] = 0.25; this.flatGoal[side] = 0.85; this.handSpeed[side] = speed; }

  /* 손짓. opt.at, opt.to 는 세계 좌표 */
  async gesture(name, opt = {}) {
    const id = ++this.gestureId, alive = () => id === this.gestureId;
    const at = opt.at ? this.toLocal(opt.at) : null, to = opt.to ? this.toLocal(opt.to) : null;
    const R = 'R', Lh = 'L';
    const step = async (side, pos, o) => { if (alive()) await this._hand(side, pos, o); };
    switch (name) {
      case 'bet': // 칩 더미에서 집어 앞으로 민다
        await step(R, V(at.x, at.y + 0.07, at.z - 0.03), { curl: 0.55, speed: 9, hold: 0.28 });
        await step(R, V(to.x, to.y + 0.06, to.z - 0.05), { curl: 0.3, speed: 8, hold: 0.32 });
        break;
      case 'peek': // 덮인 카드를 살짝 들춰 본다
        await step(Lh, V(at.x + 0.03, at.y + 0.035, at.z - 0.04), { curl: 0.5, speed: 8, hold: 0.25 });
        await step(R, V(at.x - 0.06, at.y + 0.05, at.z + 0.01), { curl: 0.2, speed: 8, hold: opt.hold || 0.9 });
        break;
      case 'tap': // 체크: 테이블을 두 번 두드린다
        for (let i = 0; i < 2 && alive(); i++) {
          await step(R, V(-0.12, 0.13, 0.46), { curl: 0.7, speed: 14, hold: 0.11 });
          await step(R, V(-0.12, 0.045, 0.46), { curl: 0.7, speed: 22, hold: 0.1 });
          opt.onTap && alive() && opt.onTap();
        }
        break;
      case 'fold': // 카드를 밀어 버린다
        await step(R, V(at.x, at.y + 0.04, at.z - 0.04), { curl: 0.3, speed: 9, hold: 0.25 });
        await step(R, V(at.x * 0.6, at.y + 0.05, at.z + 0.16), { curl: 0.1, speed: 12, hold: 0.25 });
        break;
      case 'think': // 턱을 괸다
        await step(R, V(-0.035, 0.5, 0.13), { curl: 0.75, flat: 0, speed: 6, hold: opt.hold || 1.6 });
        break;
      case 'cheer':
        for (let i = 0; i < 3 && alive(); i++) {
          this._hand(Lh, V(0.27, 0.74 + (i % 2) * 0.05, 0.12), { curl: 1, flat: 0, speed: 12 });
          await step(R, V(-0.27, 0.74 + (i % 2) * 0.05, 0.12), { curl: 1, flat: 0, speed: 12, hold: 0.26 });
          this._hand(Lh, V(0.25, 0.62, 0.14), { curl: 1, flat: 0, speed: 12 });
          await step(R, V(-0.25, 0.62, 0.14), { curl: 1, flat: 0, speed: 12, hold: 0.2 });
        }
        break;
      case 'pump':
        await step(R, V(-0.24, 0.6, 0.2), { curl: 1, flat: 0, speed: 12, hold: 0.25 });
        await step(R, V(-0.2, 0.36, 0.26), { curl: 1, flat: 0, speed: 20, hold: 0.3 });
        break;
      case 'facepalm':
        await step(R, V(-0.01, 0.66, 0.16), { curl: 0.2, flat: 0, speed: 8, hold: opt.hold || 1.4 });
        break;
      case 'shrug':
        this._hand(Lh, V(0.3, 0.26, 0.38), { curl: 0.05, flat: 0.5, speed: 9 });
        await step(R, V(-0.3, 0.26, 0.38), { curl: 0.05, flat: 0.5, speed: 9, hold: 0.8 });
        break;
      case 'point':
        await step(R, V(-0.08, 0.36, 0.62), { curl: 0.6, flat: 0.6, speed: 10, hold: opt.hold || 0.9 });
        break;
      case 'wave':
        for (let i = 0; i < 3 && alive(); i++) {
          await step(R, V(-0.34, 0.62, 0.22), { curl: 0, flat: 0, speed: 11, hold: 0.17 });
          await step(R, V(-0.24, 0.64, 0.22), { curl: 0, flat: 0, speed: 11, hold: 0.17 });
        }
        break;
      case 'clap':
        for (let i = 0; i < 4 && alive(); i++) {
          this._hand(Lh, V(0.09, 0.32, 0.36), { curl: 0.1, flat: 0.2, speed: 16 });
          await step(R, V(-0.09, 0.32, 0.36), { curl: 0.1, flat: 0.2, speed: 16, hold: 0.12 });
          this._hand(Lh, V(0.025, 0.32, 0.36), { curl: 0.1, flat: 0.2, speed: 22 });
          await step(R, V(-0.025, 0.32, 0.36), { curl: 0.1, flat: 0.2, speed: 22, hold: 0.1 });
          opt.onTap && alive() && opt.onTap();
        }
        break;
      case 'touchFace': // 안경, 수염, 코 등을 만진다
        await step(R, V(opt.x ?? -0.03, opt.y ?? 0.6, 0.15), { curl: 0.55, flat: 0, speed: 8, hold: opt.hold || 0.8 });
        break;
      case 'hair':
        await step(Lh, V(0.11, 0.63, 0.06), { curl: 0.6, flat: 0, speed: 7, hold: opt.hold || 1.1 });
        break;
      case 'riffle': // 칩을 만지작거린다
        for (let i = 0; i < (opt.n || 3) && alive(); i++) {
          await step(R, V(at.x, at.y + 0.075, at.z - 0.03), { curl: 0.6, speed: 9, hold: 0.2 });
          await step(R, V(at.x, at.y + 0.05, at.z - 0.03), { curl: 0.7, speed: 12, hold: 0.16 });
          opt.onTap && alive() && opt.onTap();
        }
        break;
      case 'slam':
        await step(R, V(-0.1, 0.3, 0.4), { curl: 1, flat: 0.4, speed: 12, hold: 0.2 });
        await step(R, V(-0.1, 0.06, 0.44), { curl: 1, flat: 0.8, speed: 26, hold: 0.25 });
        opt.onTap && alive() && opt.onTap();
        break;
      case 'cross':
        this._hand(Lh, V(-0.07, 0.25, 0.27), { curl: 0.4, flat: 0.3, speed: 6 });
        await step(R, V(0.07, 0.21, 0.29), { curl: 0.4, flat: 0.3, speed: 6, hold: opt.hold || 2.5 });
        break;
      default: break;
    }
    if (alive() && !opt.keep) { this._restHand(R); this._restHand(Lh); }
  }

  /* ---------- 매 프레임 ---------- */
  update(dt) {
    const t = (this.t += dt), c = this.cur;
    if (this.moodUntil && t > this.moodUntil) { this.moodUntil = 0; this.setMood(this.rest, this.restK); }

    // 말하기
    this._talkTargetOpen = 0; this._talkTargetWide = 0;
    if (this.talk) {
      const tk = this.talk; tk.t += dt;
      while (tk.i + 1 < tk.seq.length && tk.seq[tk.i + 1].start <= tk.t) {
        tk.i++;
        const sy = tk.seq[tk.i];
        if (sy.v) { tk.onSyllable && tk.onSyllable(sy.v); this.bob = Math.max(this.bob, 0.22); }
      }
      const sy = tk.seq[tk.i];
      if (sy && sy.v && tk.t < sy.end) {
        const k = (tk.t - sy.start) / (sy.end - sy.start), env = sy.close ? Math.sin(Math.PI * Math.min(1, k * 1.5)) : Math.sin(Math.PI * (0.15 + 0.85 * k));
        this._talkTargetOpen = VISEME[sy.v][0] * env * 0.85; this._talkTargetWide = VISEME[sy.v][1] * 0.8;
      }
      if (tk.t >= tk.dur) this.talk = null;
    }
    this.talkOpen = damp(this.talkOpen, this._talkTargetOpen, 30, dt);
    this.talkWide = damp(this.talkWide, this._talkTargetWide, 20, dt);

    // 표정 값이 목표를 따라간다
    for (const k of PARAM_KEYS) c[k] = damp(c[k], this.goal[k] + this.over[k], k === 'sweat' || k === 'blush' ? 3 : 9, dt);

    // 눈 깜빡임
    this.blinkAt -= dt * this.blinkRate;
    if (this.blinkAt <= 0) { this.blink = 1; this.blinkAt = rand(2.2, 5.5) * (chance(0.15) ? 0.12 : 1); }
    this.blink = Math.max(0, this.blink - dt * 7.5);
    this.wink = Math.max(0, this.wink - dt * 2.2);
    const blinkK = Math.sin(Math.min(1, this.blink) * Math.PI);

    // 시선 목표
    if (this.gazeHold && t > this.gazeHold) { this.gazeHold = 0; this.gazeMode = 'player'; }
    const target = this._gazeTarget();
    const local = this.spine.worldToLocal(target.clone()).sub(V(0, 0.83, 0.02));
    let yaw = Math.atan2(local.x, local.z), pitch = -Math.atan2(local.y, Math.hypot(local.x, local.z));
    if (t > this.saccAt) { this.saccAt = t + rand(0.4, 2.2) / (1 + this.jitter * 2); const a = 0.03 + this.jitter * 0.1; this.sacc.set(rand(-a, a), rand(-a * 0.6, a * 0.6), 0); }
    yaw = clamp(yaw + this.sacc.x, -1.2, 1.2); pitch = clamp(pitch + this.sacc.y, -0.6, 0.9);
    const hShare = 0.62;
    this.headYaw = damp(this.headYaw, clamp(yaw * hShare, -0.75, 0.75), 4.5, dt);
    this.headPitch = damp(this.headPitch, clamp(pitch * hShare, -0.35, 0.55), 4.5, dt);
    this.eyeYaw = damp(this.eyeYaw, clamp(yaw - this.headYaw, -0.5, 0.5), 22, dt);
    this.eyePitch = damp(this.eyePitch, clamp(pitch - this.headPitch, -0.32, 0.4), 22, dt);

    // 고개 끄덕임, 가로젓기, 웃을 때 들썩임
    this.nodPhase += dt;
    const nodV = this.nod * Math.sin(this.nodPhase * 13) * 0.11, shakeV = this.shake * Math.sin(this.nodPhase * 12) * 0.16;
    this.nod = damp(this.nod, 0, 2.6, dt); this.shake = damp(this.shake, 0, 2.4, dt);
    const laughing = this.moodName === 'laugh';
    this.bob = damp(this.bob, laughing ? 1 : 0, laughing ? 4 : 7, dt);
    const bobV = this.bob * Math.sin(t * (laughing ? 19 : 14)) * (laughing ? 0.035 : 0.014);
    const tremble = this.jitter * Math.sin(t * 31) * 0.006;

    // 몸과 머리
    const breath = Math.sin(t * 1.55 + this.seat), sway = Math.sin(t * 0.43 + this.seat * 2);
    this.spine.rotation.x = c.lean * 0.16 + breath * 0.006 + bobV * 0.6;
    this.spine.rotation.z = sway * 0.012 + c.roll * 0.15;
    this.spine.rotation.y = this.headYaw * 0.18;
    this.spine.scale.y = 1 + breath * 0.006 + c.shrug * 0.012;
    this.head.rotation.set(this.headPitch + c.pitch + nodV + bobV + tremble, this.headYaw * 0.82 + c.yaw + shakeV, c.roll + sway * 0.01, 'YXZ');

    // 눈과 눈꺼풀
    for (const e of this.eyes) {
      e.ball.rotation.set(this.eyePitch, this.eyeYaw - e.s * 0.15, 0, 'YXZ');
      const open = (this.look.eye?.open ?? 1);
      let top = c.lidTop;
      const closeK = Math.max(blinkK, e.s > 0 ? this.wink > 0 ? Math.sin(Math.min(1, this.wink * 1.6) * Math.PI) : 0 : 0);
      const aOpen = -0.56 * open + this.eyePitch * 0.55; // 아래를 보면 눈꺼풀도 따라 내려온다
      let aU = top >= 0 ? lerp(aOpen, -1.15, top) : lerp(aOpen, 0.42, -top);
      aU = lerp(aU, 0.44, closeK);
      e.lidU.rotation.x = aU;
      e.lidL.rotation.x = lerp(lerp(0.7, 0.34, clamp(c.lidBot)), 0.44, closeK * 0.6);
      const pk = 1 + c.pupil * 0.35; e.pupil.scale.set(pk, 1, pk);
    }
    this._updateBrows();
    this._updateMouth();

    // 홍조와 식은땀
    this.blushMat.opacity = clamp((this.look.blush || 0) + c.blush * 0.6, 0, 0.8);
    if (c.sweat > 0.08) {
      const k = (t * 0.33) % 1, x = this.hs.rx * 0.62, y = 0.062 - k * 0.07;
      this.sweat.position.set(x, y, this.faceZ(x, y) + 0.004);
      this.sweat.scale.setScalar(0.0075 * clamp(c.sweat) * Math.sin(Math.min(1, k * 4) * Math.PI / 2) * (1 - Math.max(0, k - 0.8) * 5));
    } else this.sweat.scale.setScalar(0.0001);
    if (this.earrings) for (const p of this.earrings) p.rotation.z = Math.sin(t * 2.3) * 0.06 + this.head.rotation.z * -0.8 + shakeV * 2;

    // 팔
    this._updateArms(dt, t);
  }

  _gazeTarget() {
    const m = this.gazeMode;
    if (m === 'point' && this.gazePoint) return this.gazePoint;
    if (m === 'cards') return this.root.localToWorld(V(0.02, 0.0, 0.52));
    if (m === 'chips') return this.root.localToWorld(V(-0.2, 0.0, 0.5));
    if (m === 'pot') return V(0, 0.02, 0);
    if (m === 'away') return this.root.localToWorld(V(this.root.position.x > 0.3 ? -0.9 : 0.9, 0.75, 0.9));
    if (m === 'down') return this.root.localToWorld(V(0, 0.2, 0.5));
    if (m === 'up') return this.root.localToWorld(V(0.3, 1.5, 1.2));
    return this.gazeTarget; // 나(카메라)
  }

  _updateArms(dt, t) {
    const sx = this.sx;
    for (const side of ['R', 'L']) {
      const sg = side === 'R' ? -1 : 1, a = this.arm[side];
      const fid = Math.sin(t * 0.9 + sg) * 0.004;
      this.hand[side].x = damp(this.hand[side].x, this.handGoal[side].x, this.handSpeed[side], dt);
      this.hand[side].y = damp(this.hand[side].y, this.handGoal[side].y + fid, this.handSpeed[side], dt);
      this.hand[side].z = damp(this.hand[side].z, this.handGoal[side].z, this.handSpeed[side], dt);
      this.handCurl[side] = damp(this.handCurl[side], this.curlGoal[side], 10, dt);
      this.handFlat[side] = damp(this.handFlat[side], this.flatGoal[side], 8, dt);
      // 어깨 (척추가 움직이면 따라간다)
      const S = this.spine.localToWorld(V(sg * 0.18 * sx, 0.485 + this.cur.shrug * 0.025, 0)); this.root.worldToLocal(S);
      const H = this.hand[side].clone(), d = H.clone().sub(S);
      let len = d.length(); const max = L1 + L2 - 0.004;
      if (len > max) { d.multiplyScalar(max / len); len = max; H.copy(S).add(d); }
      const dir = d.clone().multiplyScalar(1 / len), k = (L1 * L1 - L2 * L2 + len * len) / (2 * len), hgt = Math.sqrt(Math.max(0, L1 * L1 - k * k));
      const pole = V(sg * 0.8, -0.5, -0.35); pole.addScaledVector(dir, -pole.dot(dir)).normalize();
      const E = S.clone().addScaledVector(dir, k).addScaledVector(pole, hgt);
      between(a.up, S, E); between(a.fo, E, H);
      // 손: 아래팔 방향과 평평한 방향 사이
      const fdir = H.clone().sub(E).normalize(), flat = V(fdir.x - sg * 0.25, 0, fdir.z).normalize();
      const z = fdir.lerp(flat, this.handFlat[side]).normalize(), x = V().crossVectors(Y_AXIS, z).normalize(), y = V().crossVectors(z, x);
      a.hand.quaternion.setFromRotationMatrix(new THREE.Matrix4().makeBasis(x, y, z));
      a.hand.position.copy(H).addScaledVector(z, -0.02);
      const curl = this.handCurl[side];
      for (const f of a.fingers) f.rotation.x = curl * 1.5;
    }
  }

  dispose() {
    this.root.traverse(o => { if (o.geometry) o.geometry.dispose(); if (o.material) (Array.isArray(o.material) ? o.material : [o.material]).forEach(m => { if (m.map && m.map !== softDotTex) m.map.dispose(); m.dispose(); }); });
    this.root.removeFromParent();
  }
}
