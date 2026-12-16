/* 칩: 한 번에 그리는 인스턴스 더미와, 날아다니는 칩 몇 개 */
import * as THREE from 'three';
import { CHIP_R, CHIP_T } from './layout.js';
import { makeCanvas, tween, ease, rand, TAU, lerp } from './util.js';

const DENOMS = [1, 5, 25, 100, 500, 2500, 10000];
const COLORS = ['#b4b4b0', '#c61c2c', '#178a4c', '#18181e', '#7a28c0', '#e0a418', '#19b4c8'];
const MAX = 1300;

function topTexture() {
  const S = 128, [c, g] = makeCanvas(S, S);
  g.fillStyle = '#808080'; g.fillRect(0, 0, S, S);
  g.translate(S / 2, S / 2);
  g.fillStyle = '#ffffff';
  for (let i = 0; i < 8; i++) { g.save(); g.rotate((i / 8) * TAU); g.fillRect(-9, -64, 18, 15); g.restore(); }
  g.strokeStyle = '#ffffff'; g.lineWidth = 3; g.beginPath(); g.arc(0, 0, 42, 0, TAU); g.stroke();
  g.strokeStyle = '#404040'; g.lineWidth = 2; g.beginPath(); g.arc(0, 0, 46, 0, TAU); g.stroke();
  g.fillStyle = '#9a9a9a'; g.beginPath(); g.arc(0, 0, 34, 0, TAU); g.fill();
  g.fillStyle = '#ffffff';
  for (let i = 0; i < 4; i++) { g.save(); g.rotate((i / 4) * TAU + Math.PI / 4); g.beginPath(); g.moveTo(0, -24); g.lineTo(7, -13); g.lineTo(0, -2); g.lineTo(-7, -13); g.closePath(); g.fill(); g.restore(); }
  const t = new THREE.CanvasTexture(c); t.anisotropy = 4;
  return t;
}
function edgeTexture() {
  const [c, g] = makeCanvas(128, 8);
  g.fillStyle = '#808080'; g.fillRect(0, 0, 128, 8);
  g.fillStyle = '#ffffff'; for (let i = 0; i < 8; i++) g.fillRect(i * 16 + 4, 0, 8, 8);
  g.fillStyle = '#505050'; g.fillRect(0, 3, 128, 1);
  const t = new THREE.CanvasTexture(c); t.wrapS = THREE.RepeatWrapping;
  return t;
}

/* 회색 무늬 위에 칩 빛깔을 입힌다: 흰 띠는 흰색으로 남는다 */
function tintPatch(mat) {
  mat.onBeforeCompile = sh => {
    sh.fragmentShader = sh.fragmentShader.replace('#include <color_fragment>',
      '#ifdef USE_COLOR\n float mk = diffuseColor.r; diffuseColor.rgb = mix(vColor.rgb * (0.4 + 0.42 * mk), vec3(0.5), smoothstep(0.72, 0.95, mk));\n#endif');
  };
  return mat;
}

export class Chips {
  constructor(scene) {
    const geo = new THREE.CylinderGeometry(CHIP_R, CHIP_R, CHIP_T, 22);
    const side = tintPatch(new THREE.MeshStandardMaterial({ map: edgeTexture(), roughness: 0.42, metalness: 0.05 }));
    const top = tintPatch(new THREE.MeshStandardMaterial({ map: topTexture(), roughness: 0.38, metalness: 0.05 }));
    this.mats = [side, top, top];
    this.mesh = new THREE.InstancedMesh(geo, this.mats, MAX);
    this.mesh.castShadow = true; this.mesh.receiveShadow = true; this.mesh.frustumCulled = false;
    this.mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.mesh.count = 0;
    const col = new THREE.Color();
    for (let i = 0; i < MAX; i++) this.mesh.setColorAt(i, col.set('#ffffff'));
    scene.add(this.mesh);
    this.unit = 10; this.perRow = 4;
    this.piles = new Map();
    this.dirty = true;
    this.colors = COLORS.map(c => new THREE.Color(c));
    // 날아다니는 칩
    this.fliers = [];
    for (let i = 0; i < 26; i++) {
      const m = new THREE.Mesh(geo, [side.clone(), top.clone(), top.clone()]);
      m.material.forEach(tintFlier);
      m.visible = false; m.castShadow = true; scene.add(m);
      this.fliers.push({ m, busy: false });
    }
  }

  setUnit(u) { this.unit = u; this.dirty = true; }

  /* 금액을 칩 종류별 개수로. 더미가 풍성해 보이게 큰 칩을 작은 칩으로 바꿔 want개쯤 채운다 */
  breakdown(amount, cap = 60, want = 18) {
    let n = Math.max(0, Math.round(amount / this.unit));
    const cnt = new Array(DENOMS.length).fill(0);
    for (let d = DENOMS.length - 1; d >= 0; d--) { cnt[d] = Math.floor(n / DENOMS[d]); n -= cnt[d] * DENOMS[d]; }
    let total = cnt.reduce((a, b) => a + b, 0), guard = 0;
    while (total < want && guard++ < 60) {
      let d = DENOMS.length - 1;
      while (d > 0 && cnt[d] === 0) d--;
      if (d === 0) break;
      const k = DENOMS[d] / DENOMS[d - 1];
      if (total + k - 1 > cap) break;
      cnt[d]--; cnt[d - 1] += k; total += k - 1;
    }
    const out = [];
    for (let d = DENOMS.length - 1; d >= 0; d--) for (let i = 0; i < cnt[d]; i++) out.push(d);
    while (out.length > cap) out.pop(); // 너무 많으면 작은 칩부터 덜어낸다
    return out;
  }

  /* 더미 하나를 정한다. style: stack(가지런한 기둥), pot(흩어진 판돈), bet(앞에 내민 판돈) */
  setPile(key, amount, pos, style = 'stack', dir = null) {
    const prev = this.piles.get(key);
    const pile = prev && prev.style === style ? prev : { style, seed: rand(1000), layout: [] };
    pile.amount = amount; if (pos) pile.pos = pos.clone(); if (dir) pile.dir = dir.clone();
    this._layout(pile);
    this.piles.set(key, pile);
    this.dirty = true;
  }
  remove(key) { if (this.piles.delete(key)) this.dirty = true; }
  clear() { this.piles.clear(); this.dirty = true; for (const f of this.fliers) { f.m.visible = false; f.busy = false; f.landed = false; } }
  topOf(key) { const p = this.piles.get(key); if (!p) return null; return p.pos.clone().setY(p.pos.y + CHIP_T * 6); }

  _layout(pile) {
    const chips = pile.style === 'pot' ? this.breakdown(pile.amount, 120, 40) : pile.style === 'bet' ? this.breakdown(pile.amount, 40, 8) : this.breakdown(pile.amount, 90, 30);
    const out = [], rnd = mulberry(pile.seed);
    if (pile.style === 'pot') {
      // 여러 개의 낮은 기둥이 뭉친 더미
      const cols = [];
      const nCols = Math.max(1, Math.ceil(chips.length / 7));
      for (let i = 0; i < nCols; i++) { const a = i * 2.39996, r = CHIP_R * 2.15 * Math.sqrt(i) * 0.82; cols.push({ x: Math.cos(a) * r + (rnd() - 0.5) * 0.008, z: Math.sin(a) * r + (rnd() - 0.5) * 0.008, h: 0 }); }
      chips.sort((a, b) => b - a);
      chips.forEach((d, i) => {
        const c = cols[i % nCols];
        out.push({ d, x: c.x + (rnd() - 0.5) * 0.004, y: CHIP_T * (c.h + 0.5), z: c.z + (rnd() - 0.5) * 0.004, r: rnd() * TAU });
        c.h++;
      });
    } else {
      // 종류별 기둥
      const by = new Map();
      for (const d of chips) by.set(d, (by.get(d) || 0) + 1);
      const stacks = [];
      for (const [d, n] of [...by].sort((a, b) => b[0] - a[0])) for (let k = n; k > 0; k -= 14) stacks.push({ d, n: Math.min(14, k) });
      const perRow = pile.style === 'bet' ? Math.min(3, this.perRow) : this.perRow, gap = CHIP_R * 2.12;
      stacks.forEach((s, i) => {
        const row = Math.floor(i / perRow), colI = i % perRow, cnt = Math.min(perRow, stacks.length - row * perRow);
        const lx = (colI - (cnt - 1) / 2) * gap, lz = -row * gap;
        for (let k = 0; k < s.n; k++) out.push({ d: s.d, x: lx + (rnd() - 0.5) * 0.0016, y: CHIP_T * (k + 0.5), z: lz + (rnd() - 0.5) * 0.0016, r: rnd() * TAU });
      });
    }
    pile.layout = out;
  }

  _rebuild() {
    const m4 = new THREE.Matrix4(), q = new THREE.Quaternion(), e = new THREE.Euler(), sc = new THREE.Vector3(1, 1, 1), p = new THREE.Vector3();
    let n = 0;
    for (const pile of this.piles.values()) {
      const yaw = pile.dir ? Math.atan2(pile.dir.x, pile.dir.z) : 0, cs = Math.cos(yaw), sn = Math.sin(yaw);
      for (const c of pile.layout) {
        if (n >= MAX) break;
        p.set(pile.pos.x + c.x * cs + c.z * sn, pile.pos.y + c.y, pile.pos.z - c.x * sn + c.z * cs);
        m4.compose(p, q.setFromEuler(e.set(0, c.r, 0)), sc);
        this.mesh.setMatrixAt(n, m4); this.mesh.setColorAt(n, this.colors[c.d]); n++;
      }
    }
    this.mesh.count = n;
    this.mesh.instanceMatrix.needsUpdate = true;
    if (this.mesh.instanceColor) this.mesh.instanceColor.needsUpdate = true;
    this.dirty = false;
  }

  /* 칩 몇 개가 from에서 to로 포물선을 그리며 날아간다 */
  fly(from, to, amount, { dur = 0.5, spread = 0.03, stagger = 0.03, arc = 0.12, onLand } = {}) {
    const kinds = this.breakdown(amount, 12, 6), n = Math.max(1, Math.min(10, kinds.length || 1)), jobs = [];
    for (let i = 0; i < n; i++) {
      const f = this.fliers.find(x => !x.busy); if (!f) break;
      f.busy = true;
      const d = kinds[Math.floor((i / n) * kinds.length)] ?? 0, col = this.colors[d];
      f.m.material.forEach(m => m.color.copy(col));
      const a = from.clone().add(new THREE.Vector3(rand(-spread, spread) * 0.4, 0.01, rand(-spread, spread) * 0.4));
      const b = to.clone().add(new THREE.Vector3(rand(-spread, spread), CHIP_T * (0.5 + i * 0.4), rand(-spread, spread)));
      const sx = rand(4, 9), sz = rand(-3, 3), delay = i * stagger, total = dur + delay;
      jobs.push(tween(total, k => {
        const t = Math.max(0, (k * total - delay) / dur);
        if (t <= 0) { f.m.visible = false; return; }
        f.m.visible = true;
        const e2 = ease.out(t);
        f.m.position.set(lerp(a.x, b.x, e2), lerp(a.y, b.y, e2) + Math.sin(Math.PI * t) * arc, lerp(a.z, b.z, e2));
        f.m.rotation.set(sx * (1 - t) * 1.4, 0, sz * (1 - t));
        if (t >= 1 && !f.landed) { f.landed = true; onLand && onLand(i); }
      }, ease.lin).then(() => { f.m.visible = false; f.busy = false; f.landed = false; }));
    }
    return Promise.all(jobs);
  }

  tick() { if (this.dirty) this._rebuild(); }
}

function tintFlier(m) {
  m.onBeforeCompile = sh => {
    sh.fragmentShader = sh.fragmentShader.replace('#include <map_fragment>',
      '#ifdef USE_MAP\n float mk = texture2D(map, vMapUv).r; diffuseColor.rgb = mix(diffuseColor.rgb * (0.4 + 0.42 * mk), vec3(0.5), smoothstep(0.72, 0.95, mk));\n#endif');
  };
  m.customProgramCacheKey = () => 'chip-flier';
}

function mulberry(seed) {
  let s = Math.floor(seed * 1e6) >>> 0 || 1;
  return () => { s = (s + 0x6d2b79f5) >>> 0; let t = s; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}
