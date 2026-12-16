/* 카드: 그림은 도화지에 직접 그리고, 한 장의 큰 무늬판(아틀라스)에 모아 쓴다 */
import * as THREE from 'three';
import { CARD_W, CARD_H, CARD_T } from './layout.js';
import { makeCanvas, tween, ease, TAU, lerp } from './util.js';

const COLS = 13, ROWS = 5;
const BASE = 0.36; // 흰 종이가 조명 아래서 번지지 않게 살짝 어둡게
export const SUIT_KEYS = ['spade', 'diamond', 'heart', 'club']; // 높은 무늬부터
const RANK_TEXT = { 11: 'J', 12: 'Q', 13: 'K', 14: 'A' };
export const rankText = r => RANK_TEXT[r] || String(r);

/* 무늬를 선으로 그린다 (기기마다 글꼴이 달라도 같은 모양) */
export function suitPath(g, suit, cx, cy, s) {
  g.beginPath();
  if (suit === 'heart') {
    g.moveTo(cx, cy + s * 0.46);
    g.bezierCurveTo(cx - s * 0.62, cy + s * 0.05, cx - s * 0.5, cy - s * 0.52, cx - s * 0.22, cy - s * 0.46);
    g.bezierCurveTo(cx - s * 0.08, cy - s * 0.44, cx, cy - s * 0.3, cx, cy - s * 0.2);
    g.bezierCurveTo(cx, cy - s * 0.3, cx + s * 0.08, cy - s * 0.44, cx + s * 0.22, cy - s * 0.46);
    g.bezierCurveTo(cx + s * 0.5, cy - s * 0.52, cx + s * 0.62, cy + s * 0.05, cx, cy + s * 0.46);
  } else if (suit === 'diamond') {
    g.moveTo(cx, cy - s * 0.5); g.quadraticCurveTo(cx + s * 0.16, cy - s * 0.16, cx + s * 0.36, cy);
    g.quadraticCurveTo(cx + s * 0.16, cy + s * 0.16, cx, cy + s * 0.5); g.quadraticCurveTo(cx - s * 0.16, cy + s * 0.16, cx - s * 0.36, cy);
    g.quadraticCurveTo(cx - s * 0.16, cy - s * 0.16, cx, cy - s * 0.5);
  } else if (suit === 'spade') {
    g.moveTo(cx, cy - s * 0.5);
    g.bezierCurveTo(cx + s * 0.1, cy - s * 0.3, cx + s * 0.5, cy - s * 0.1, cx + s * 0.46, cy + s * 0.14);
    g.bezierCurveTo(cx + s * 0.42, cy + s * 0.38, cx + s * 0.14, cy + s * 0.36, cx + s * 0.05, cy + s * 0.2);
    g.quadraticCurveTo(cx + s * 0.06, cy + s * 0.4, cx + s * 0.18, cy + s * 0.5);
    g.lineTo(cx - s * 0.18, cy + s * 0.5);
    g.quadraticCurveTo(cx - s * 0.06, cy + s * 0.4, cx - s * 0.05, cy + s * 0.2);
    g.bezierCurveTo(cx - s * 0.14, cy + s * 0.36, cx - s * 0.42, cy + s * 0.38, cx - s * 0.46, cy + s * 0.14);
    g.bezierCurveTo(cx - s * 0.5, cy - s * 0.1, cx - s * 0.1, cy - s * 0.3, cx, cy - s * 0.5);
  } else {
    const r = s * 0.2;
    g.arc(cx, cy - s * 0.26, r, 0, TAU); g.moveTo(cx - s * 0.03, cy + s * 0.06);
    g.arc(cx - s * 0.23, cy + s * 0.06, r, 0, TAU); g.moveTo(cx + s * 0.43, cy + s * 0.06);
    g.arc(cx + s * 0.23, cy + s * 0.06, r, 0, TAU);
    g.moveTo(cx - s * 0.07, cy - s * 0.1); g.lineTo(cx + s * 0.07, cy - s * 0.1); g.lineTo(cx + s * 0.05, cy + s * 0.2);
    g.quadraticCurveTo(cx + s * 0.06, cy + s * 0.4, cx + s * 0.18, cy + s * 0.5); g.lineTo(cx - s * 0.18, cy + s * 0.5);
    g.quadraticCurveTo(cx - s * 0.06, cy + s * 0.4, cx - s * 0.05, cy + s * 0.2); g.closePath();
  }
  g.closePath();
}
function fillSuit(g, suit, cx, cy, s, flip = false) {
  if (flip) { g.save(); g.translate(cx, cy); g.rotate(Math.PI); suitPath(g, suit, 0, 0, s); g.fill(); g.restore(); }
  else { suitPath(g, suit, cx, cy, s); g.fill(); }
}

function rr(g, x, y, w, h, r) { g.beginPath(); g.roundRect(x, y, w, h, r); }

const PIPS = {
  2: [[0, -1], [0, 1]], 3: [[0, -1], [0, 0], [0, 1]], 4: [[-1, -1], [1, -1], [-1, 1], [1, 1]],
  5: [[-1, -1], [1, -1], [0, 0], [-1, 1], [1, 1]], 6: [[-1, -1], [1, -1], [-1, 0], [1, 0], [-1, 1], [1, 1]],
  7: [[-1, -1], [1, -1], [0, -0.5], [-1, 0], [1, 0], [-1, 1], [1, 1]],
  8: [[-1, -1], [1, -1], [0, -0.5], [-1, 0], [1, 0], [0, 0.5], [-1, 1], [1, 1]],
  9: [[-1, -1], [1, -1], [-1, -0.33], [1, -0.33], [0, 0], [-1, 0.33], [1, 0.33], [-1, 1], [1, 1]],
  10: [[-1, -1], [1, -1], [0, -0.67], [-1, -0.33], [1, -0.33], [-1, 0.33], [1, 0.33], [0, 0.67], [-1, 1], [1, 1]],
};

function drawFace(g, x0, y0, W, H, rank, suit) {
  const red = suit === 'heart' || suit === 'diamond', ink = red ? '#c4102a' : '#15151d', u = W / 240;
  g.save(); g.translate(x0, y0);
  const bg = g.createLinearGradient(0, 0, W, H); bg.addColorStop(0, '#fffdf6'); bg.addColorStop(1, '#f1eadb');
  g.fillStyle = bg; g.fillRect(0, 0, W, H);
  g.fillStyle = ink;
  const label = rankText(rank);
  // 귀퉁이 숫자와 무늬 (멀리서도 읽히게 크게)
  const corner = () => {
    g.font = `800 ${label.length > 1 ? 62 * u : 70 * u}px "Arial Narrow", Arial, "Helvetica Neue", sans-serif`;
    g.textAlign = 'center'; g.textBaseline = 'middle';
    g.fillText(label, 41 * u, 46 * u);
    fillSuit(g, suit, 41 * u, 104 * u, 46 * u);
  };
  corner();
  g.save(); g.translate(W, H); g.rotate(Math.PI); corner(); g.restore();
  const cx = W / 2 + 22 * u, cy = H / 2;
  if (rank >= 11 && rank <= 13) {
    // 그림 카드: 금테 액자 안에 큰 글자와 왕관
    rr(g, 82 * u, 40 * u, 136 * u, H - 80 * u, 10 * u);
    const fr = g.createLinearGradient(0, 40 * u, 0, H - 40 * u);
    fr.addColorStop(0, red ? '#7a0c1c' : '#141a3c'); fr.addColorStop(1, red ? '#c4102a' : '#2a3a8c');
    g.fillStyle = fr; g.fill();
    g.strokeStyle = '#d9a441'; g.lineWidth = 5 * u; g.stroke();
    rr(g, 92 * u, 50 * u, 116 * u, H - 100 * u, 6 * u); g.lineWidth = 1.5 * u; g.stroke();
    g.fillStyle = '#f2cf7a'; g.font = `italic 700 ${120 * u}px Georgia, "Times New Roman", serif`;
    g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText(label, 150 * u, cy + 14 * u);
    // 왕관
    g.beginPath(); const cw = 34 * u, ty = 84 * u;
    g.moveTo(150 * u - cw, ty + 22 * u); g.lineTo(150 * u - cw, ty); g.lineTo(150 * u - cw / 2, ty + 12 * u); g.lineTo(150 * u, ty - 8 * u);
    g.lineTo(150 * u + cw / 2, ty + 12 * u); g.lineTo(150 * u + cw, ty); g.lineTo(150 * u + cw, ty + 22 * u); g.closePath(); g.fill();
    if (rank >= 12) { g.beginPath(); g.arc(150 * u, ty - 14 * u, 5 * u, 0, TAU); g.fill(); }
    if (rank === 13) for (const dx of [-cw, cw]) { g.beginPath(); g.arc(150 * u + dx, ty - 6 * u, 4 * u, 0, TAU); g.fill(); }
    g.fillStyle = '#f2cf7a'; fillSuit(g, suit, 150 * u, H - 84 * u, 44 * u);
  } else if (rank === 14) {
    g.strokeStyle = '#d9a441'; g.lineWidth = 3 * u;
    g.beginPath(); g.arc(cx - 2 * u, cy, 78 * u, 0, TAU); g.stroke();
    g.lineWidth = 1.2 * u; g.beginPath(); g.arc(cx - 2 * u, cy, 86 * u, 0, TAU); g.stroke();
    g.fillStyle = ink; fillSuit(g, suit, cx - 2 * u, cy, 124 * u);
  } else {
    const sx = 40 * u, sy = 104 * u, size = 50 * u;
    for (const [px, py] of PIPS[rank]) fillSuit(g, suit, cx + px * sx, cy + py * sy, size, py > 0);
  }
  g.restore();
}

function drawBack(g, x0, y0, W, H) {
  const u = W / 240;
  g.save(); g.translate(x0, y0);
  g.fillStyle = '#f4eedf'; g.fillRect(0, 0, W, H);
  rr(g, 10 * u, 10 * u, W - 20 * u, H - 20 * u, 12 * u);
  const bg = g.createLinearGradient(0, 0, W, H); bg.addColorStop(0, '#1b2260'); bg.addColorStop(0.5, '#0c1034'); bg.addColorStop(1, '#2a1250');
  g.fillStyle = bg; g.fill();
  g.save(); g.clip();
  g.strokeStyle = '#d9a441'; g.lineWidth = 1.6 * u;
  for (let i = -8; i < 16; i++) { // 마름모 격자
    g.beginPath(); g.moveTo(i * 34 * u, 0); g.lineTo(i * 34 * u + H * 0.6, H); g.stroke();
    g.beginPath(); g.moveTo(i * 34 * u, 0); g.lineTo(i * 34 * u - H * 0.6, H); g.stroke();
  }
  g.restore();
  g.strokeStyle = '#e8be68'; g.lineWidth = 4 * u; rr(g, 16 * u, 16 * u, W - 32 * u, H - 32 * u, 9 * u); g.stroke();
  g.fillStyle = '#0c1034'; g.beginPath(); g.ellipse(W / 2, H / 2, 54 * u, 70 * u, 0, 0, TAU); g.fill(); g.stroke();
  g.fillStyle = '#e8be68'; g.font = `italic 700 ${96 * u}px Georgia, "Times New Roman", serif`; g.textAlign = 'center'; g.textBaseline = 'middle';
  g.fillText('7', W / 2, H / 2 + 6 * u);
  g.restore();
}

function buildAtlas(cell) {
  const CW = cell, CH = Math.round(cell * 1.4), [c, g] = makeCanvas(CW * COLS, CH * ROWS);
  g.fillStyle = '#f4eedf'; g.fillRect(0, 0, c.width, c.height);
  for (let s = 0; s < 4; s++) for (let r = 2; r <= 14; r++) drawFace(g, (r - 2) * CW, s * CH, CW, CH, r, SUIT_KEYS[s]);
  drawBack(g, 0, 4 * CH, CW, CH);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 8; t.generateMipmaps = true;
  // 뒷면의 금박: 거칠기(G)와 금속성(B)
  const [c2, g2] = makeCanvas(c.width / 4, c.height / 4);
  g2.fillStyle = 'rgb(0,120,0)'; g2.fillRect(0, 0, c2.width, c2.height);
  const img = g.getImageData(0, 4 * CH, CW, CH), q = CW / 4, qh = CH / 4, out = g2.getImageData(0, 4 * qh, q, qh);
  for (let y = 0; y < qh; y++) for (let x = 0; x < q; x++) {
    const i = ((y * 4 + 2) * CW + x * 4 + 2) * 4, R = img.data[i], G = img.data[i + 1], B = img.data[i + 2], gold = R > 170 && G > 130 && B < 150;
    const o = (y * q + x) * 4; out.data[o] = 0; out.data[o + 1] = gold ? 60 : 95; out.data[o + 2] = gold ? 255 : 0; out.data[o + 3] = 255;
  }
  g2.putImageData(out, 0, 4 * qh);
  const orm = new THREE.CanvasTexture(c2);
  return { map: t, orm, canvas: c, CW, CH };
}

/* 둥근 모서리 카드 한 장의 모양. 앞면은 +Y, 윗변은 -Z 쪽 */
function cardGeometry(col, row) {
  const w = CARD_W / 2, h = CARD_H / 2, r = 0.0075, seg = 5, t = CARD_T / 2, out = [];
  const corners = [[w - r, -h + r, -Math.PI / 2], [w - r, h - r, 0], [-w + r, h - r, Math.PI / 2], [-w + r, -h + r, Math.PI]];
  for (const [cx, cz, a0] of corners) for (let i = 0; i <= seg; i++) { const a = a0 + (i / seg) * (Math.PI / 2); out.push([cx + Math.cos(a) * r, cz + Math.sin(a) * r]); }
  const n = out.length, pos = [], uv = [], nor = [], idx = [];
  const cellU = 1 / COLS, cellV = 1 / ROWS;
  const face = (y, ny, c, rw, mirror) => {
    const base = pos.length / 3;
    const put = (x, z) => {
      pos.push(x, y, z); nor.push(0, ny, 0);
      const fu = (mirror ? -x : x) / CARD_W + 0.5, fv = 0.5 - z / CARD_H; // 윗변(-Z)이 그림의 위
      uv.push((c + 0.01 + fu * 0.98) * cellU, 1 - (rw + 1 - 0.008 - fv * 0.984) * cellV);
    };
    put(0, 0);
    for (const [x, z] of out) put(x, z);
    for (let i = 0; i < n; i++) { const a = base + 1 + i, b = base + 1 + ((i + 1) % n); if (ny > 0) idx.push(base, b, a); else idx.push(base, a, b); }
  };
  face(t, 1, col, row, false);
  face(-t, -1, 0, 4, true);
  // 옆면은 흰 종이 빛 (아틀라스의 빈 칸)
  const eu = (1 + 0.5) * cellU, ev = 1 - (4 + 0.5) * cellV, base = pos.length / 3;
  for (let i = 0; i < n; i++) {
    const [x, z] = out[i], len = Math.hypot(x, z) || 1;
    pos.push(x, t, z, x, -t, z); nor.push(x / len, 0, z / len, x / len, 0, z / len); uv.push(eu, ev, eu, ev);
  }
  for (let i = 0; i < n; i++) { const a = base + i * 2, b = base + ((i + 1) % n) * 2; idx.push(a, b, a + 1, b, b + 1, a + 1); }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  geo.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  geo.setIndex(idx);
  return geo;
}

let glowTex = null;
function glowTexture() {
  if (glowTex) return glowTex;
  const [c, g] = makeCanvas(128, 176);
  const gr = g.createRadialGradient(64, 88, 20, 64, 88, 88);
  gr.addColorStop(0, 'rgba(255,255,255,1)'); gr.addColorStop(0.55, 'rgba(255,255,255,0.55)'); gr.addColorStop(1, 'rgba(255,255,255,0)');
  g.fillStyle = gr; g.fillRect(0, 0, 128, 176);
  return (glowTex = new THREE.CanvasTexture(c));
}

export class Card {
  constructor(id, set) {
    this.id = id; // 0..51: 무늬(0 스페이드,1 다이아,2 하트,3 클로버) * 13 + (숫자 - 2)
    const blank = id >= 100, suit = blank ? 4 : Math.floor(id / 13), rank = blank ? 0 : id % 13; // 100부터는 아직 모르는 남의 카드: 양쪽 다 뒷면
    this.mat = set.baseMat.clone(); this.mat.color.setScalar(BASE);
    this.mesh = new THREE.Mesh(cardGeometry(rank, suit), this.mat);
    this.mesh.rotation.order = 'YXZ';
    this.mesh.castShadow = true; this.mesh.receiveShadow = true;
    this.mesh.userData.card = this;
    this.glow = new THREE.Mesh(new THREE.PlaneGeometry(CARD_W * 1.9, CARD_H * 1.75), new THREE.MeshBasicMaterial({ map: glowTexture(), color: new THREE.Color(1.5, 1.05, 0.3), transparent: true, opacity: 0, blending: THREE.AdditiveBlending, depthWrite: false }));
    this.glow.rotation.x = -Math.PI / 2; this.glow.position.y = -0.0012; this.glow.visible = false;
    this.mesh.add(this.glow);
    this.s = { x: 0, y: 0, z: 0, yaw: 0, tilt: 0, flip: Math.PI, scale: 1 };
    this.lift = 0; this.liftTo = 0; this.glowK = 0; this.glowTo = 0; this.dim = 1; this.dimTo = 1;
    this.mesh.visible = false;
    this.moveId = 0;
  }
  apply() {
    const s = this.s, m = this.mesh;
    m.position.set(s.x, s.y + this.lift, s.z); m.rotation.set(s.tilt, s.yaw, s.flip); m.scale.setScalar(s.scale);
  }
  place(t) { Object.assign(this.s, { yaw: 0, tilt: 0, flip: 0 }, t.pos ? { x: t.pos.x, y: t.pos.y, z: t.pos.z } : {}, { yaw: t.yaw || 0, tilt: t.tilt || 0, flip: t.flip || 0, scale: t.scale || 1 }); this.mesh.visible = true; this.apply(); }
  /* 목표 자세로 날아간다. arc = 솟는 높이, spin = 도는 바퀴 수 */
  move(t, dur = 0.4, { arc = 0, spin = 0, easeFn = ease.outCubic } = {}) {
    const id = ++this.moveId, a = { ...this.s };
    const b = { x: t.pos ? t.pos.x : a.x, y: t.pos ? t.pos.y : a.y, z: t.pos ? t.pos.z : a.z, yaw: t.yaw ?? a.yaw, tilt: t.tilt ?? a.tilt, flip: t.flip ?? a.flip, scale: t.scale ?? a.scale };
    this.mesh.visible = true;
    return tween(dur, k => {
      if (id !== this.moveId) return;
      const s = this.s;
      s.x = lerp(a.x, b.x, k); s.z = lerp(a.z, b.z, k); s.y = lerp(a.y, b.y, k) + Math.sin(Math.PI * k) * arc;
      s.yaw = lerp(a.yaw, b.yaw, k) + spin * TAU * (1 - k); s.tilt = lerp(a.tilt, b.tilt, k); s.flip = lerp(a.flip, b.flip, k); s.scale = lerp(a.scale, b.scale, k);
      this.apply();
    }, easeFn);
  }
  setGlow(on) { this.glowTo = on ? 1 : 0; }
  setDim(on) { this.dimTo = on ? 0.32 : 1; }
  setLift(v) { this.liftTo = v; }
  hide() { this.mesh.visible = false; this.glowTo = this.glowK = 0; this.dim = this.dimTo = 1; this.lift = this.liftTo = 0; this.glow.visible = false; this.mat.color.setScalar(BASE); this.mat.emissiveIntensity = 0; this.held = false; this.s.scale = 1; this.moveId++; }
  tick(dt, time) {
    if (!this.mesh.visible) return;
    const k = 1 - Math.exp(-10 * dt);
    if (Math.abs(this.liftTo - this.lift) > 1e-5) { this.lift += (this.liftTo - this.lift) * k; this.apply(); }
    if (Math.abs(this.glowTo - this.glowK) > 1e-3 || this.glowK > 0.01) {
      this.glowK += (this.glowTo - this.glowK) * k;
      this.glow.visible = this.glowK > 0.01;
      this.glow.material.opacity = this.glowK * (0.42 + 0.2 * Math.sin(time * 5 + this.id));
      this.mat.emissiveIntensity = (this.held ? 0.5 : 0) + this.glowK * 0.1;
    }
    if (Math.abs(this.dimTo - this.dim) > 1e-3) { this.dim += (this.dimTo - this.dim) * k; this.mat.color.setScalar(this.dim * BASE); }
    if (this.held !== this._held) { this._held = this.held; this.mat.emissiveIntensity = (this.held ? 0.5 : 0) + this.glowK * 0.3; }
  }
}

export class CardSet {
  constructor(scene, quality = 'high') {
    this.scene = scene;
    const at = (this.atlas = buildAtlas(quality === 'low' ? 120 : quality === 'mid' ? 180 : 240));
    this.baseMat = new THREE.MeshPhysicalMaterial({ map: at.map, roughnessMap: at.orm, metalnessMap: at.orm, roughness: 1, metalness: 1, clearcoat: 0.2, clearcoatRoughness: 0.3, emissive: 0xffffff, emissiveMap: at.map, emissiveIntensity: 0, envMapIntensity: 0.45 });
    this.cards = new Map();
    this.group = new THREE.Group(); scene.add(this.group);
  }
  get(id) {
    let c = this.cards.get(id);
    if (!c) { c = new Card(id, this); this.cards.set(id, c); this.group.add(c.mesh); }
    return c;
  }
  hideAll() { for (const c of this.cards.values()) c.hide(); }
  tick(dt, time) { for (const c of this.cards.values()) c.tick(dt, time); }
  meshes() { return [...this.cards.values()].filter(c => c.mesh.visible).map(c => c.mesh); }
  /* 화면 위 단추 등에 쓰는 카드 그림 (작은 도화지) */
  faceImage(id, w = 96) {
    const { canvas, CW, CH } = this.atlas, [c, g] = makeCanvas(w, Math.round(w * 1.4));
    g.drawImage(canvas, (id % 13) * CW, Math.floor(id / 13) * CH, CW, CH, 0, 0, c.width, c.height);
    return c;
  }
}
