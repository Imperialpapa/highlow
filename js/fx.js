/* 눈요기: 불꽃 가루, 색종이, 테이블 위로 퍼지는 빛 고리 */
import * as THREE from 'three';
import { rand, TAU, makeCanvas } from './util.js';

const GOLD = [[2.6, 1.9, 0.6], [2.8, 2.3, 1.2], [2.2, 1.3, 0.3], [3, 2.8, 2]];
const PARTY = [[1, 0.25, 0.4], [1, 0.8, 0.2], [0.25, 0.85, 1], [0.6, 0.4, 1], [0.3, 1, 0.6], [1, 1, 1]];

class Pool {
  constructor(scene, n, additive) {
    this.n = n; this.additive = additive;
    this.pos = new Float32Array(n * 3); this.col = new Float32Array(n * 3); this.aux = new Float32Array(n * 3); // 크기, 남은 정도(0~1), 흔들림 위상
    this.vel = new Float32Array(n * 3); this.life = new Float32Array(n); this.max = new Float32Array(n); this.grav = new Float32Array(n); this.drag = new Float32Array(n);
    const geo = (this.geo = new THREE.BufferGeometry());
    geo.setAttribute('position', new THREE.BufferAttribute(this.pos, 3).setUsage(THREE.DynamicDrawUsage));
    geo.setAttribute('color', new THREE.BufferAttribute(this.col, 3).setUsage(THREE.DynamicDrawUsage));
    geo.setAttribute('aux', new THREE.BufferAttribute(this.aux, 3).setUsage(THREE.DynamicDrawUsage));
    this.mat = new THREE.ShaderMaterial({
      uniforms: { uScale: { value: 600 }, uTime: { value: 0 } },
      vertexShader: `attribute vec3 aux; varying vec3 vCol; varying float vK; varying float vFlip; uniform float uScale, uTime;
        void main(){ vCol = color; vK = aux.y; vFlip = ${additive ? '1.0' : 'abs(sin(uTime * 9.0 + aux.z))'};
          vec4 mv = modelViewMatrix * vec4(position, 1.0); gl_Position = projectionMatrix * mv;
          gl_PointSize = aux.x * uScale / max(0.1, -mv.z) * ${additive ? '(0.4 + 0.6 * aux.y)' : '1.0'}; }`,
      fragmentShader: additive
        ? `varying vec3 vCol; varying float vK; void main(){ vec2 d = gl_PointCoord - 0.5; float r = length(d) * 2.0; float a = smoothstep(1.0, 0.0, r); a = a * a + smoothstep(0.35, 0.0, r) * 0.8; gl_FragColor = vec4(vCol * a * vK, 1.0); }`
        : `varying vec3 vCol; varying float vK; varying float vFlip; void main(){ vec2 d = abs(gl_PointCoord - 0.5); if (d.x > 0.5 || d.y > 0.12 + 0.38 * vFlip) discard; gl_FragColor = vec4(vCol * (0.55 + 0.6 * vFlip), min(1.0, vK * 4.0)); }`,
      vertexColors: true, transparent: true, depthWrite: false, blending: additive ? THREE.AdditiveBlending : THREE.NormalBlending,
    });
    this.points = new THREE.Points(geo, this.mat); this.points.frustumCulled = false; this.points.renderOrder = 5;
    scene.add(this.points);
    this.cursor = 0; this.alive = 0;
  }
  spawn(p, v, color, size, life, grav = 1, drag = 0.6) {
    const i = this.cursor; this.cursor = (this.cursor + 1) % this.n;
    this.pos[i * 3] = p.x; this.pos[i * 3 + 1] = p.y; this.pos[i * 3 + 2] = p.z;
    this.vel[i * 3] = v.x; this.vel[i * 3 + 1] = v.y; this.vel[i * 3 + 2] = v.z;
    this.col[i * 3] = color[0]; this.col[i * 3 + 1] = color[1]; this.col[i * 3 + 2] = color[2];
    this.aux[i * 3] = size; this.aux[i * 3 + 1] = 1; this.aux[i * 3 + 2] = Math.random() * TAU;
    this.life[i] = this.max[i] = life; this.grav[i] = grav; this.drag[i] = drag;
  }
  update(dt, time, scale) {
    let any = false;
    const { pos, vel, aux, life } = this;
    for (let i = 0; i < this.n; i++) {
      if (life[i] <= 0) continue;
      any = true;
      life[i] -= dt;
      const k = Math.exp(-this.drag[i] * dt), j = i * 3;
      vel[j] *= k; vel[j + 2] *= k; vel[j + 1] = vel[j + 1] * k - 1.9 * this.grav[i] * dt;
      pos[j] += vel[j] * dt; pos[j + 1] += vel[j + 1] * dt; pos[j + 2] += vel[j + 2] * dt;
      if (!this.additive) { pos[j] += Math.sin(time * 5 + aux[j + 2]) * 0.12 * dt; if (pos[j + 1] < 0.004 && vel[j + 1] < 0 && Math.abs(pos[j]) < 1 && Math.abs(pos[j + 2]) < 1) { pos[j + 1] = 0.004; vel[j] = vel[j + 1] = vel[j + 2] = 0; } }
      aux[j + 1] = life[i] <= 0 ? 0 : Math.min(1, life[i] / this.max[i] * 1.6);
      if (life[i] <= 0) pos[j + 1] = -99;
    }
    this.points.visible = any || this._was;
    if (any || this._was) { this.geo.attributes.position.needsUpdate = true; this.geo.attributes.aux.needsUpdate = true; this.geo.attributes.color.needsUpdate = true; }
    this._was = any;
    this.mat.uniforms.uTime.value = time; this.mat.uniforms.uScale.value = scale;
  }
  clear() { this.life.fill(0); for (let i = 0; i < this.n; i++) { this.pos[i * 3 + 1] = -99; this.aux[i * 3 + 1] = 0; } this._was = true; }
}

function ringTexture() {
  const [c, g] = makeCanvas(256, 256), gr = g.createRadialGradient(128, 128, 60, 128, 128, 128);
  gr.addColorStop(0, 'rgba(255,255,255,0)'); gr.addColorStop(0.78, 'rgba(255,255,255,0)'); gr.addColorStop(0.9, 'rgba(255,255,255,1)'); gr.addColorStop(1, 'rgba(255,255,255,0)');
  g.fillStyle = gr; g.fillRect(0, 0, 256, 256);
  return new THREE.CanvasTexture(c);
}

export class FX {
  constructor(scene, quality = 'high') {
    const k = quality === 'low' ? 0.35 : quality === 'mid' ? 0.65 : 1;
    this.k = k;
    this.glow = new Pool(scene, Math.round(1400 * k), true);
    this.paper = new Pool(scene, Math.round(700 * k), false);
    const tex = ringTexture();
    this.rings = [];
    for (let i = 0; i < 4; i++) {
      const m = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), new THREE.MeshBasicMaterial({ map: tex, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, opacity: 0 }));
      m.rotation.x = -Math.PI / 2; m.visible = false; m.renderOrder = 4; scene.add(m);
      this.rings.push({ m, t: 0, dur: 0 });
    }
    this.v = new THREE.Vector3(); this.p = new THREE.Vector3();
  }

  /* 한 점에서 터지는 빛 가루 */
  burst(pos, { count = 40, colors = GOLD, speed = 1.1, up = 1.2, size = 0.03, life = 1, grav = 1, spread = 0.02 } = {}) {
    const n = Math.round(count * this.k);
    for (let i = 0; i < n; i++) {
      const a = Math.random() * TAU, e = Math.random(), s = speed * (0.35 + 0.65 * Math.random());
      this.v.set(Math.cos(a) * s * (1 - e * 0.5), up * (0.3 + e) * (0.6 + 0.6 * Math.random()), Math.sin(a) * s * (1 - e * 0.5));
      this.p.set(pos.x + rand(-spread, spread), pos.y + rand(spread), pos.z + rand(-spread, spread));
      this.glow.spawn(this.p, this.v, colors[i % colors.length], size * rand(0.5, 1.3), life * rand(0.6, 1.2), grav);
    }
  }
  /* 칩이 내려앉을 때의 작은 반짝임 */
  spark(pos, color = GOLD[1]) { this.burst(pos, { count: 7, colors: [color], speed: 0.35, up: 0.5, size: 0.016, life: 0.4 }); }
  /* a에서 b로 흐르는 빛줄기 (판돈이 승자에게 갈 때) */
  stream(a, b, count = 46, colors = GOLD) {
    const n = Math.round(count * this.k);
    for (let i = 0; i < n; i++) {
      const t = rand(0.5, 0.95);
      this.v.set((b.x - a.x) / t + rand(-0.15, 0.15), (b.y - a.y) / t + 1.9 * 0.35 * t * 0.5 + rand(0.2, 0.6), (b.z - a.z) / t + rand(-0.15, 0.15));
      this.p.set(a.x + rand(-0.08, 0.08), a.y + rand(0.02, 0.08), a.z + rand(-0.08, 0.08));
      this.glow.spawn(this.p, this.v, colors[i % colors.length], rand(0.015, 0.035), t, 0.35, 0);
    }
  }
  /* 위에서 쏟아지는 색종이 */
  confetti(center, { count = 220, width = 1.6, height = 1.5 } = {}) {
    const n = Math.round(count * this.k);
    for (let i = 0; i < n; i++) {
      this.p.set(center.x + rand(-width, width) / 2, center.y + height + rand(0.6), center.z + rand(-width, width) / 2);
      this.v.set(rand(-0.3, 0.3), rand(-0.5, 0.2), rand(-0.3, 0.3));
      this.paper.spawn(this.p, this.v, PARTY[i % PARTY.length], rand(0.018, 0.03), rand(3.5, 6), 0.16, 0.9);
    }
  }
  /* 아래에서 뿜는 금빛 분수 */
  fountain(pos, { count = 90, power = 2.6 } = {}) {
    const n = Math.round(count * this.k);
    for (let i = 0; i < n; i++) {
      const a = Math.random() * TAU, s = rand(0.1, 0.55);
      this.v.set(Math.cos(a) * s, power * rand(0.55, 1), Math.sin(a) * s);
      this.glow.spawn(pos, this.v, GOLD[i % GOLD.length], rand(0.018, 0.04), rand(0.9, 1.7), 1, 0.3);
    }
  }
  /* 테이블 위로 퍼지는 고리 */
  ring(pos, color = [2.4, 1.7, 0.6], size = 1.5, dur = 0.8) {
    const r = this.rings.find(x => !x.m.visible) || this.rings[0];
    r.m.position.set(pos.x, pos.y + 0.004, pos.z); r.m.material.color.setRGB(...color); r.t = 0; r.dur = dur; r.size = size; r.m.visible = true;
  }
  update(dt, time, camera, viewH) {
    const scale = viewH / (2 * Math.tan((camera.fov * Math.PI) / 360));
    this.glow.update(dt, time, scale); this.paper.update(dt, time, scale);
    for (const r of this.rings) {
      if (!r.m.visible) continue;
      r.t += dt; const k = r.t / r.dur;
      if (k >= 1) { r.m.visible = false; continue; }
      const e = 1 - Math.pow(1 - k, 3); r.m.scale.setScalar(0.08 + e * r.size); r.m.material.opacity = (1 - k) * 0.9;
    }
  }
  clear() { this.glow.clear(); this.paper.clear(); for (const r of this.rings) r.m.visible = false; }
}
