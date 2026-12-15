/* 무대: 그리기 장치, 후처리, 펜트하우스 라운지, 창밖 야경, 조명 분위기 */
import * as THREE from 'three';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { ShaderPass } from 'three/addons/postprocessing/ShaderPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { FELT_R, RAIL_R, RAIL_OUT, FLOOR_Y, CAM_HOME, CAM_LOOK, seatPos } from './layout.js';
import { clamp, damp, rand, makeCanvas, TAU } from './util.js';

export const QUALITY = {
  high: { dpr: 2, shadow: 2048, bloom: true, msaa: 4, motes: 340, crystals: 260, fullLights: true, cityCount: 110 },
  mid: { dpr: 1.5, shadow: 1024, bloom: true, msaa: 0, motes: 170, crystals: 150, fullLights: false, cityCount: 70 },
  low: { dpr: 1, shadow: 0, bloom: false, msaa: 0, motes: 60, crystals: 90, fullLights: false, cityCount: 40 },
};

/* 테이블마다 바뀌는 빛깔 */
export const THEMES = [
  { name: '에메랄드', felt: '#0c6a45', feltDark: '#06341f', led: [0.2, 1.0, 0.62], neonA: [0.25, 0.85, 1.0], neonB: [1.0, 0.25, 0.62], sky: ['#0b1030', '#3a1a5c', '#ff6a8a'] },
  { name: '사파이어', felt: '#17479e', feltDark: '#081c46', led: [0.3, 0.6, 1.0], neonA: [1.0, 0.75, 0.25], neonB: [0.35, 0.65, 1.0], sky: ['#060b26', '#14306a', '#4fc3ff'] },
  { name: '루비', felt: '#8c1430', feltDark: '#3d0613', led: [1.0, 0.28, 0.4], neonA: [1.0, 0.82, 0.4], neonB: [1.0, 0.2, 0.35], sky: ['#12061c', '#4a1030', '#ff9a5a'] },
  { name: '자수정', felt: '#4a2390', feltDark: '#1c0b3c', led: [0.75, 0.45, 1.0], neonA: [0.45, 1.0, 0.9], neonB: [0.85, 0.4, 1.0], sky: ['#0a0624', '#2c1466', '#c77dff'] },
  { name: '흑요석', felt: '#1a1c22', feltDark: '#07080b', led: [1.0, 0.78, 0.32], neonA: [1.0, 0.8, 0.35], neonB: [1.0, 1.0, 1.0], sky: ['#05060c', '#1a1c2c', '#ffd27a'] },
  { name: '황금', felt: '#6a1020', feltDark: '#240408', led: [1.0, 0.7, 0.2], neonA: [1.0, 0.84, 0.3], neonB: [1.0, 0.35, 0.3], sky: ['#0c0414', '#501828', '#ffcf6a'] },
];

const GOLD = 0xd9a441;
const KEY_I = 9, BOUNCE_I = 0.6, FRONT_I = 5;

function canvasTex(c, { srgb = true, repeat, aniso = 4 } = {}) {
  const t = new THREE.CanvasTexture(c);
  if (srgb) t.colorSpace = THREE.SRGBColorSpace;
  if (repeat) { t.wrapS = t.wrapT = THREE.RepeatWrapping; t.repeat.set(repeat[0], repeat[1]); }
  t.anisotropy = aniso;
  return t;
}

/* ---------- 그림으로 만드는 무늬 ---------- */

function drawArcText(g, text, cx, cy, r, centerAngle, spacing, flip = false) {
  const chars = [...text];
  const total = spacing * (chars.length - 1);
  chars.forEach((ch, i) => {
    const a = centerAngle + (flip ? -1 : 1) * (-total / 2 + spacing * i);
    g.save();
    g.translate(cx + Math.sin(a) * r, cy - Math.cos(a) * r);
    g.rotate(a + (flip ? Math.PI : 0));
    g.fillText(ch, 0, 0);
    g.restore();
  });
}

function feltTexture(theme) {
  const S = 1024, [c, g] = makeCanvas(S, S);
  const grd = g.createRadialGradient(S / 2, S / 2, 40, S / 2, S / 2, S / 2);
  grd.addColorStop(0, theme.felt);
  grd.addColorStop(0.72, theme.felt);
  grd.addColorStop(1, theme.feltDark);
  g.fillStyle = grd; g.fillRect(0, 0, S, S);
  // 천의 결
  const img = g.getImageData(0, 0, S, S), d = img.data;
  for (let i = 0; i < d.length; i += 4) {
    const n = (Math.random() - 0.5) * 22;
    d[i] = clamp(d[i] + n, 0, 255); d[i + 1] = clamp(d[i + 1] + n, 0, 255); d[i + 2] = clamp(d[i + 2] + n, 0, 255);
  }
  g.putImageData(img, 0, 0);
  const gold = 'rgba(232,190,104,0.85)', goldSoft = 'rgba(232,190,104,0.28)';
  g.translate(S / 2, S / 2);
  // 부챗살 무늬
  g.strokeStyle = goldSoft; g.lineWidth = 1.2;
  for (let i = 0; i < 72; i++) {
    const a = (i / 72) * TAU;
    g.beginPath(); g.moveTo(Math.cos(a) * 150, Math.sin(a) * 150); g.lineTo(Math.cos(a) * (i % 2 ? 250 : 300), Math.sin(a) * (i % 2 ? 250 : 300)); g.stroke();
  }
  // 베팅 선
  g.strokeStyle = gold; g.lineWidth = 5; g.beginPath(); g.arc(0, 0, 372, 0, TAU); g.stroke();
  g.lineWidth = 1.5; g.beginPath(); g.arc(0, 0, 384, 0, TAU); g.stroke();
  g.beginPath(); g.arc(0, 0, 306, 0, TAU); g.stroke();
  g.strokeStyle = goldSoft; g.lineWidth = 2; g.beginPath(); g.arc(0, 0, 148, 0, TAU); g.stroke();
  // 글자
  g.fillStyle = gold; g.textAlign = 'center'; g.textBaseline = 'middle';
  g.font = '600 36px Georgia, "Times New Roman", serif';
  drawArcText(g, 'MIDNIGHT  SEVEN', 0, 0, 338, 0, 0.108);
  g.font = '500 24px Georgia, "Times New Roman", serif';
  drawArcText(g, 'POKER  ·  HIGH  LOW', 0, 0, 338, Math.PI, 0.085, true);
  // 무늬 네 개
  g.font = '64px "Segoe UI Symbol", "Apple Symbols", serif';
  ['♠', '♦', '♥', '♣'].forEach((s, i) => {
    const a = (i / 4) * TAU + Math.PI / 2;
    g.fillStyle = goldSoft;
    g.fillText(s, Math.cos(a) * 338, Math.sin(a) * 338 + 4);
  });
  // 가운데 문장
  g.strokeStyle = gold; g.lineWidth = 3;
  g.beginPath();
  for (let i = 0; i < 4; i++) { const a = (i / 4) * TAU; g.lineTo(Math.cos(a) * 92, Math.sin(a) * 92); }
  g.closePath(); g.stroke();
  g.lineWidth = 1.2; g.beginPath();
  for (let i = 0; i < 4; i++) { const a = (i / 4) * TAU; g.lineTo(Math.cos(a) * 110, Math.sin(a) * 110); }
  g.closePath(); g.stroke();
  g.fillStyle = gold; g.font = 'italic 700 96px Georgia, "Times New Roman", serif';
  g.fillText('7', 0, 6);
  return canvasTex(c, { aniso: 8 });
}

function marbleTexture() {
  const S = 1024, [c, g] = makeCanvas(S, S);
  g.fillStyle = '#0a0a10'; g.fillRect(0, 0, S, S);
  for (let i = 0; i < 46; i++) {
    g.strokeStyle = `rgba(${200 + rand(55) | 0},${170 + rand(60) | 0},${130 + rand(90) | 0},${rand(0.03, 0.16)})`;
    g.lineWidth = rand(0.5, 2.6);
    g.beginPath();
    let x = rand(S), y = rand(S);
    g.moveTo(x, y);
    for (let k = 0; k < 6; k++) { x += rand(-220, 220); y += rand(-220, 220); g.quadraticCurveTo(x + rand(-80, 80), y + rand(-80, 80), x, y); }
    g.stroke();
  }
  g.strokeStyle = 'rgba(217,164,65,0.55)'; g.lineWidth = 3;
  for (let i = 0; i <= 2; i++) { g.beginPath(); g.moveTo(i * S / 2, 0); g.lineTo(i * S / 2, S); g.stroke(); g.beginPath(); g.moveTo(0, i * S / 2); g.lineTo(S, i * S / 2); g.stroke(); }
  return canvasTex(c, { repeat: [5, 5], aniso: 8 });
}

function carpetTexture() {
  const S = 512, [c, g] = makeCanvas(S, S);
  g.fillStyle = '#3a0a16'; g.fillRect(0, 0, S, S);
  g.translate(S / 2, S / 2);
  for (let r = 250; r > 20; r -= 26) {
    g.strokeStyle = r % 52 < 26 ? 'rgba(217,164,65,0.5)' : 'rgba(120,20,40,0.8)';
    g.lineWidth = r % 52 < 26 ? 2 : 10;
    g.beginPath(); g.arc(0, 0, r, 0, TAU); g.stroke();
  }
  g.strokeStyle = 'rgba(217,164,65,0.35)'; g.lineWidth = 1.5;
  for (let i = 0; i < 48; i++) { const a = (i / 48) * TAU; g.beginPath(); g.moveTo(Math.cos(a) * 60, Math.sin(a) * 60); g.lineTo(Math.cos(a) * 250, Math.sin(a) * 250); g.stroke(); }
  return canvasTex(c);
}

function woodTexture() {
  const [c, g] = makeCanvas(512, 512);
  g.fillStyle = '#1d120c'; g.fillRect(0, 0, 512, 512);
  for (let i = 0; i < 260; i++) {
    g.strokeStyle = `rgba(${90 + rand(60) | 0},${50 + rand(30) | 0},${24 + rand(20) | 0},${rand(0.05, 0.22)})`;
    g.lineWidth = rand(0.5, 2.5);
    const x = rand(512);
    g.beginPath(); g.moveTo(x, 0); g.bezierCurveTo(x + rand(-12, 12), 170, x + rand(-12, 12), 340, x + rand(-8, 8), 512); g.stroke();
  }
  return canvasTex(c, { repeat: [2, 1] });
}

function panelTexture() {
  const [c, g] = makeCanvas(512, 512);
  g.fillStyle = '#120c10'; g.fillRect(0, 0, 512, 512);
  for (let i = 0; i < 180; i++) {
    g.strokeStyle = `rgba(${70 + rand(40) | 0},${40 + rand(24) | 0},${40 + rand(20) | 0},${rand(0.04, 0.16)})`;
    const x = rand(512); g.lineWidth = rand(0.5, 2);
    g.beginPath(); g.moveTo(x, 0); g.lineTo(x + rand(-6, 6), 512); g.stroke();
  }
  g.strokeStyle = 'rgba(0,0,0,0.75)'; g.lineWidth = 6;
  for (let i = 0; i <= 4; i++) { g.beginPath(); g.moveTo(i * 128, 0); g.lineTo(i * 128, 512); g.stroke(); }
  g.strokeStyle = 'rgba(217,164,65,0.5)'; g.lineWidth = 1.5;
  for (let i = 0; i < 4; i++) g.strokeRect(i * 128 + 16, 18, 96, 476);
  return canvasTex(c, { repeat: [3, 1] });
}

function buildingTexture() {
  const W = 256, H = 512, [c, g] = makeCanvas(W, H);
  g.fillStyle = '#05060c'; g.fillRect(0, 0, W, H);
  const cols = 8, rows = 16, cw = W / cols, rh = H / rows;
  const warm = ['#ffd9a0', '#ffc070', '#fff0c8', '#ffb060'], cool = ['#a8d8ff', '#c8e8ff', '#7fc4ff', '#e0f0ff'], hot = ['#ff6aa8', '#7dffd8', '#b08aff'];
  for (let y = 0; y < rows; y++) for (let x = 0; x < cols; x++) {
    const r = Math.random();
    if (r > 0.42) continue;
    const pal = r < 0.25 ? warm : r < 0.39 ? cool : hot;
    g.globalAlpha = rand(0.35, 1);
    g.fillStyle = pal[Math.floor(rand(pal.length))];
    g.fillRect(x * cw + 6, y * rh + 8, cw - 12, rh - 16);
  }
  g.globalAlpha = 1;
  g.fillStyle = '#05060c'; g.fillRect(0, H - 6, W, 6); g.fillRect(0, 0, 6, H);
  const t = canvasTex(c, { aniso: 2 });
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  return t;
}

function farSkylineTexture(theme) {
  const W = 2048, H = 256, [c, g] = makeCanvas(W, H);
  g.clearRect(0, 0, W, H);
  // 지평선의 빛 번짐
  const glow = g.createLinearGradient(0, 0, 0, H);
  glow.addColorStop(0, 'rgba(0,0,0,0)'); glow.addColorStop(0.55, 'rgba(0,0,0,0)'); glow.addColorStop(1, theme.sky[2] + '66');
  g.fillStyle = glow; g.fillRect(0, 0, W, H);
  for (let layer = 0; layer < 2; layer++) {
    let x = 0;
    while (x < W) {
      const w = rand(14, 46), h = rand(30, layer ? 120 : 190) * (Math.random() < 0.08 ? 1.25 : 1);
      g.fillStyle = layer ? '#0a0c1a' : '#12142a';
      g.fillRect(x, H - h, w, h);
      for (let k = 0; k < (w * h) / 46; k++) {
        const px = x + 2 + Math.floor(rand(w - 4)), py = H - h + 3 + Math.floor(rand(h - 6));
        g.fillStyle = ['#ffd9a0', '#ffe8c0', '#a8d8ff', '#ff8ab8', '#8affdc'][Math.floor(rand(5))];
        g.globalAlpha = rand(0.35, 1); g.fillRect(px, py, 2, 2);
      }
      g.globalAlpha = 1;
      x += w + rand(0, 6);
    }
  }
  const t = canvasTex(c, { aniso: 2 });
  t.wrapS = THREE.RepeatWrapping;
  return t;
}

function neonTextTexture(text, font, w, h) {
  const [c, g] = makeCanvas(w, h);
  g.textAlign = 'center'; g.textBaseline = 'middle'; g.font = font; g.lineJoin = 'round';
  g.strokeStyle = '#fff';
  for (const [blur, lw, alpha] of [[38, 12, 0.5], [18, 9, 0.75], [6, 6, 1]]) {
    g.shadowColor = '#fff'; g.shadowBlur = blur; g.lineWidth = lw; g.globalAlpha = alpha;
    g.strokeText(text, w / 2, h / 2);
  }
  g.shadowBlur = 0; g.globalAlpha = 1;
  return canvasTex(c, { srgb: false });
}

function softDot() {
  const [c, g] = makeCanvas(64, 64);
  const gr = g.createRadialGradient(32, 32, 0, 32, 32, 32);
  gr.addColorStop(0, 'rgba(255,255,255,1)'); gr.addColorStop(0.3, 'rgba(255,255,255,0.55)'); gr.addColorStop(1, 'rgba(255,255,255,0)');
  g.fillStyle = gr; g.fillRect(0, 0, 64, 64);
  return canvasTex(c, { srgb: false });
}

/* 무늬 네 가지의 윤곽 (네온 관용) */
function suitOutline(kind, n = 96) {
  const pts = [];
  if (kind === 'heart' || kind === 'spade') {
    for (let i = 0; i < n; i++) {
      const t = (i / n) * TAU;
      const x = 16 * Math.pow(Math.sin(t), 3), y = 13 * Math.cos(t) - 5 * Math.cos(2 * t) - 2 * Math.cos(3 * t) - Math.cos(4 * t);
      pts.push(new THREE.Vector3(x / 34, (kind === 'spade' ? -y : y) / 34 + (kind === 'spade' ? -0.05 : 0.08), 0));
    }
  } else if (kind === 'diamond') {
    const c = [[0, 0.5], [0.36, 0], [0, -0.5], [-0.36, 0]];
    for (let i = 0; i < 4; i++) for (let k = 0; k < n / 4; k++) {
      const a = c[i], b = c[(i + 1) % 4], t = k / (n / 4);
      pts.push(new THREE.Vector3(a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, 0));
    }
  } else {
    // 클로버: 원 세 개의 바깥 윤곽
    const cs = [[0, 0.2], [-0.23, -0.12], [0.23, -0.12]], r = 0.2;
    for (let i = 0; i < n; i++) {
      const a = (i / n) * TAU, dx = Math.sin(a), dy = Math.cos(a);
      let best = 0;
      for (const [cx, cy] of cs) {
        const b = dx * cx + dy * cy, disc = b * b - (cx * cx + cy * cy - r * r);
        if (disc >= 0) best = Math.max(best, b + Math.sqrt(disc));
      }
      pts.push(new THREE.Vector3(dx * Math.max(best, 0.12), dy * Math.max(best, 0.12), 0));
    }
  }
  return pts;
}

/* ---------- 무대 ---------- */

export class Stage {
  constructor(canvas, qualityName = 'high') {
    this.canvas = canvas;
    this.qualityName = qualityName;
    this.Q = QUALITY[qualityName];
    this.time = 0;
    this.theme = THEMES[0];
    this.mood = { key: 1, fill: 1, neon: 1, sat: 1.08, vig: 0.95, flash: 0, ca: 0.0004, warm: 0, cone: 1 };
    this.moodTo = { ...this.mood };
    this.pulse = 0; // 축하할 때 네온이 달리는 세기

    const r = (this.renderer = new THREE.WebGLRenderer({ canvas, antialias: false, powerPreference: 'high-performance', alpha: false }));
    r.outputColorSpace = THREE.SRGBColorSpace;
    r.toneMapping = THREE.ACESFilmicToneMapping;
    r.toneMappingExposure = 0.98;
    r.shadowMap.enabled = this.Q.shadow > 0;
    r.shadowMap.type = THREE.PCFShadowMap;

    this.scene = new THREE.Scene();
    this.scene.background = new THREE.Color(0x05050a);
    this.scene.fog = new THREE.FogExp2(0x1a1030, 0.0052);
    this.camera = new THREE.PerspectiveCamera(48, 1, 0.05, 600);
    this.camera.position.copy(CAM_HOME);
    this.camera.lookAt(CAM_LOOK);

    const pm = new THREE.PMREMGenerator(r);
    this.scene.environment = pm.fromScene(new RoomEnvironment(), 0.04).texture;
    this.scene.environmentIntensity = 0.42;
    pm.dispose();

    this.dot = softDot();
    this._build();
    this._post();
    this.setSize();
  }

  /* --- 후처리 --- */
  _post() {
    const r = this.renderer, Q = this.Q;
    const size = r.getDrawingBufferSize(new THREE.Vector2());
    const rt = new THREE.WebGLRenderTarget(Math.max(2, size.x), Math.max(2, size.y), { type: THREE.HalfFloatType, samples: Q.msaa });
    const comp = (this.composer = new EffectComposer(r, rt));
    comp.addPass(new RenderPass(this.scene, this.camera));
    this.bloom = new UnrealBloomPass(new THREE.Vector2(size.x, size.y), 0.62, 0.72, 1.0);
    this.bloom.enabled = Q.bloom;
    comp.addPass(this.bloom);
    this.final = new ShaderPass({
      uniforms: { tDiffuse: { value: null }, uTime: { value: 0 }, uVig: { value: 0.95 }, uCA: { value: 0.0004 }, uSat: { value: 1.08 }, uFlash: { value: 0 }, uWarm: { value: 0 }, uGrain: { value: 0.035 } },
      vertexShader: 'varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
      fragmentShader: `
        uniform sampler2D tDiffuse; uniform float uTime, uVig, uCA, uSat, uFlash, uWarm, uGrain; varying vec2 vUv;
        float hash(vec2 p){ return fract(sin(dot(p, vec2(12.9898, 78.233))) * 43758.5453); }
        void main(){
          vec2 d = vUv - 0.5; float r2 = dot(d, d);
          vec2 off = d * r2 * uCA * 28.0;
          vec3 col = vec3(texture2D(tDiffuse, vUv + off).r, texture2D(tDiffuse, vUv).g, texture2D(tDiffuse, vUv - off).b);
          float l = dot(col, vec3(0.2126, 0.7152, 0.0722));
          col = mix(vec3(l), col, uSat);
          col *= mix(vec3(1.0), vec3(1.12, 1.0, 0.86), uWarm);
          col *= 1.0 - uVig * smoothstep(0.12, 0.85, r2 * 1.9);
          col += uFlash * vec3(1.0, 0.92, 0.78);
          col += (hash(vUv * 900.0 + uTime) - 0.5) * uGrain * (0.4 + l);
          gl_FragColor = vec4(max(col, 0.0), 1.0);
        }`,
    });
    comp.addPass(this.final);
    comp.addPass(new OutputPass());
  }

  setSize() {
    const w = this.canvas.clientWidth || window.innerWidth, h = this.canvas.clientHeight || window.innerHeight;
    const dpr = Math.min(window.devicePixelRatio || 1, this.Q.dpr);
    this.renderer.setPixelRatio(dpr);
    this.renderer.setSize(w, h, false);
    this.composer.setPixelRatio(dpr);
    this.composer.setSize(w, h);
    this.aspect = w / h;
    this.camera.aspect = this.aspect;
    // 세 사람이 다 들어오게 화면 비율에 맞춰 세로 화각을 정한다
    const need = 2 * Math.atan((seatPos(3).x + 0.36) / (CAM_HOME.z - seatPos(3).z));
    this.baseFov = clamp(THREE.MathUtils.radToDeg(2 * Math.atan(Math.tan(need / 2) / this.aspect)), 46, 80);
    if (!this.fovHeld) this.camera.fov = this.baseFov;
    this.camera.updateProjectionMatrix();
    this.width = w; this.height = h;
  }

  /* --- 방 짓기 --- */
  _build() {
    const sc = this.scene, Q = this.Q;
    const gold = (this.matGold = new THREE.MeshStandardMaterial({ color: GOLD, metalness: 1, roughness: 0.24 }));
    const goldDim = new THREE.MeshStandardMaterial({ color: 0x9a6f22, metalness: 1, roughness: 0.4 });
    const add = (geo, mat, x = 0, y = 0, z = 0, opt = {}) => {
      const m = new THREE.Mesh(geo, mat);
      m.position.set(x, y, z);
      if (opt.rx) m.rotation.x = opt.rx; if (opt.ry) m.rotation.y = opt.ry; if (opt.rz) m.rotation.z = opt.rz;
      if (opt.cast) m.castShadow = true; if (opt.recv) m.receiveShadow = true;
      (opt.parent || sc).add(m);
      return m;
    };

    /* 테이블 */
    const table = (this.table = new THREE.Group());
    sc.add(table);
    this.feltMat = new THREE.MeshPhysicalMaterial({ map: feltTexture(this.theme), roughness: 0.95, sheen: 0.35, sheenRoughness: 0.6, sheenColor: new THREE.Color(0.35, 0.45, 0.4), envMapIntensity: 0.25 });
    add(new THREE.CylinderGeometry(FELT_R + 0.02, FELT_R + 0.02, 0.04, 96), this.feltMat, 0, -0.02, 0, { recv: true, parent: table, ry: Math.PI / 2 });
    const leather = new THREE.MeshPhysicalMaterial({ color: 0x1a0d0a, roughness: 0.42, clearcoat: 0.35, clearcoatRoughness: 0.4 });
    // 팔걸이 양 끝에 뒤쪽 조명이 스치면 하얗게 번지므로 조명의 직접 반사를 줄인다
    leather.onBeforeCompile = sh => { sh.fragmentShader = sh.fragmentShader.replace('#include <lights_fragment_end>', '#include <lights_fragment_end>\n reflectedLight.directSpecular *= 0.15;'); };
    const rail = add(new THREE.TorusGeometry(RAIL_R, 0.078, 22, 120), leather, 0, 0.012, 0, { rx: Math.PI / 2, cast: true, recv: true, parent: table });
    rail.scale.z = 0.62;
    add(new THREE.TorusGeometry(FELT_R + 0.004, 0.007, 10, 120), gold, 0, 0.006, 0, { rx: Math.PI / 2, parent: table });
    this.ledMat = new THREE.MeshBasicMaterial({ color: 0xffffff });
    add(new THREE.TorusGeometry(RAIL_OUT + 0.012, 0.006, 8, 120), this.ledMat, 0, -0.028, 0, { rx: Math.PI / 2, parent: table });
    add(new THREE.TorusGeometry(FELT_R - 0.004, 0.0028, 6, 120), this.ledMat, 0, 0.003, 0, { rx: Math.PI / 2, parent: table });
    const wood = new THREE.MeshStandardMaterial({ map: woodTexture(), roughness: 0.4, metalness: 0.1 });
    add(new THREE.CylinderGeometry(RAIL_OUT + 0.005, 0.98, 0.12, 96, 1, true), wood, 0, -0.085, 0, { parent: table });
    add(new THREE.TorusGeometry(1.04, 0.012, 8, 120), gold, 0, -0.1, 0, { rx: Math.PI / 2, parent: table });
    const ped = [[0.98, -0.145], [0.5, -0.2], [0.2, -0.3], [0.16, -0.56], [0.22, -0.66], [0.52, -0.72], [0.56, -0.76]].map(p => new THREE.Vector2(p[0], p[1]));
    add(new THREE.LatheGeometry(ped, 64), wood, 0, 0, 0, { parent: table, cast: true });
    add(new THREE.TorusGeometry(0.19, 0.016, 8, 48), gold, 0, -0.33, 0, { rx: Math.PI / 2, parent: table });
    add(new THREE.TorusGeometry(0.54, 0.014, 8, 64), gold, 0, -0.73, 0, { rx: Math.PI / 2, parent: table });

    /* 카드 통 (카드가 나오는 곳) */
    const shoe = (this.shoe = new THREE.Group());
    shoe.position.set(0.5, 0, -0.5); shoe.rotation.y = -0.75;
    table.add(shoe);
    const black = new THREE.MeshPhysicalMaterial({ color: 0x08080c, roughness: 0.25, clearcoat: 1, clearcoatRoughness: 0.15 });
    add(new THREE.BoxGeometry(0.12, 0.05, 0.17), black, 0, 0.025, 0, { parent: shoe, cast: true });
    add(new THREE.BoxGeometry(0.124, 0.006, 0.174), gold, 0, 0.052, 0, { parent: shoe });
    add(new THREE.BoxGeometry(0.124, 0.006, 0.174), gold, 0, 0.003, 0, { parent: shoe });

    /* 바닥과 깔개 */
    const floorMat = new THREE.MeshStandardMaterial({ map: marbleTexture(), roughness: 0.16, metalness: 0.35, envMapIntensity: 1.4 });
    // 매끈한 바닥에 조명이 그대로 비치면 화면이 하얗게 번진다. 주변 풍경의 반사는 두고 조명의 직접 반사만 줄인다
    floorMat.onBeforeCompile = sh => { sh.fragmentShader = sh.fragmentShader.replace('#include <lights_fragment_end>', '#include <lights_fragment_end>\n reflectedLight.directSpecular *= 0.04;'); };
    add(new THREE.PlaneGeometry(16, 14), floorMat, 0, FLOOR_Y, -0.5, { rx: -Math.PI / 2, recv: true });
    add(new THREE.CircleGeometry(2.5, 64), new THREE.MeshStandardMaterial({ map: carpetTexture(), roughness: 0.95 }), 0, FLOOR_Y + 0.004, 0, { rx: -Math.PI / 2, recv: true });

    /* 벽과 천장 */
    const panel = new THREE.MeshStandardMaterial({ map: panelTexture(), roughness: 0.5, metalness: 0.2 });
    const WX = 4.4, WZ = -4.4, CEIL = 2.55, BACKZ = 4.2;
    for (const s of [-1, 1]) add(new THREE.PlaneGeometry(BACKZ - WZ, CEIL - FLOOR_Y), panel, s * WX, (CEIL + FLOOR_Y) / 2, (BACKZ + WZ) / 2, { ry: -s * Math.PI / 2, recv: true });
    add(new THREE.PlaneGeometry(WX * 2, CEIL - FLOOR_Y), panel, 0, (CEIL + FLOOR_Y) / 2, BACKZ, { ry: Math.PI });
    const ceilMat = new THREE.MeshStandardMaterial({ color: 0x0b0a10, roughness: 0.7, metalness: 0.3 });
    add(new THREE.PlaneGeometry(WX * 2, BACKZ - WZ), ceilMat, 0, CEIL, (BACKZ + WZ) / 2, { rx: Math.PI / 2 });
    // 천장 둘레의 간접 조명과 금빛 둥근 테
    this.coveMat = new THREE.MeshBasicMaterial({ color: 0xffffff });
    for (const s of [-1, 1]) add(new THREE.BoxGeometry(0.04, 0.02, BACKZ - WZ), this.coveMat, s * (WX - 0.12), CEIL - 0.06, (BACKZ + WZ) / 2);
    add(new THREE.BoxGeometry(WX * 2, 0.02, 0.04), this.coveMat, 0, CEIL - 0.06, WZ + 0.12);
    add(new THREE.TorusGeometry(1.5, 0.03, 10, 96), gold, 0, CEIL - 0.03, 0, { rx: Math.PI / 2 });
    add(new THREE.TorusGeometry(1.42, 0.012, 8, 96), this.coveMat, 0, CEIL - 0.02, 0, { rx: Math.PI / 2 });

    /* 창 쪽: 금빛 창살, 유리, 위아래 보 */
    const beam = new THREE.MeshStandardMaterial({ color: 0x0d0b10, roughness: 0.35, metalness: 0.6 });
    add(new THREE.BoxGeometry(WX * 2, 0.5, 0.2), beam, 0, CEIL - 0.25, WZ);
    add(new THREE.BoxGeometry(WX * 2, 0.28, 0.2), beam, 0, FLOOR_Y + 0.14, WZ);
    add(new THREE.BoxGeometry(WX * 2, 0.03, 0.22), gold, 0, CEIL - 0.5, WZ);
    add(new THREE.BoxGeometry(WX * 2, 0.03, 0.22), gold, 0, FLOOR_Y + 0.28, WZ);
    this.mullionMat = new THREE.MeshBasicMaterial({ color: 0xffffff });
    for (let i = -3; i <= 3; i++) {
      add(new THREE.BoxGeometry(0.07, CEIL - FLOOR_Y, 0.1), beam, i * 1.25, (CEIL + FLOOR_Y) / 2, WZ);
      add(new THREE.BoxGeometry(0.014, CEIL - FLOOR_Y - 0.8, 0.02), this.mullionMat, i * 1.25, (CEIL + FLOOR_Y) / 2, WZ + 0.06);
    }
    const glass = new THREE.MeshPhysicalMaterial({ color: 0x223040, roughness: 0.04, metalness: 0, transparent: true, opacity: 0.1, envMapIntensity: 2.2 });
    add(new THREE.PlaneGeometry(WX * 2, CEIL - FLOOR_Y), glass, 0, (CEIL + FLOOR_Y) / 2, WZ - 0.02);

    /* 벨벳 커튼 */
    const curtainGeo = new THREE.PlaneGeometry(1.5, CEIL - FLOOR_Y - 0.5, 40, 12);
    {
      const p = curtainGeo.attributes.position;
      for (let i = 0; i < p.count; i++) {
        const x = p.getX(i), y = p.getY(i);
        p.setZ(i, Math.sin(x * 22) * 0.06 + Math.sin(x * 9 + y * 0.6) * 0.03);
        p.setX(i, x * (0.8 + 0.2 * Math.abs(y) / 1.4));
      }
      curtainGeo.computeVertexNormals();
    }
    const velvet = new THREE.MeshPhysicalMaterial({ color: 0x5a0a18, roughness: 0.85, sheen: 1, sheenColor: new THREE.Color(1, 0.3, 0.35), sheenRoughness: 0.4, side: THREE.DoubleSide });
    for (const s of [-1, 1]) {
      add(curtainGeo, velvet, s * 3.78, (CEIL + FLOOR_Y) / 2 - 0.2, WZ + 0.3);
      add(new THREE.TorusGeometry(0.16, 0.02, 8, 32), gold, s * 3.78, 0.2, WZ + 0.36, { rx: 0.2 });
    }

    /* 네온 간판 */
    this.neon = [];
    const neonPlane = (text, font, w, h, x, y, which) => {
      const mat = new THREE.MeshBasicMaterial({ map: neonTextTexture(text, font, 1024, Math.round((1024 * h) / w)), transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, fog: false });
      add(new THREE.PlaneGeometry(w, h), mat, x, y, WZ + 0.14);
      this.neon.push({ mat, which, phase: rand(10), base: 1.5 });
    };
    neonPlane('Midnight', 'italic 700 170px Georgia, "Times New Roman", serif', 2.0, 0.5, -0.78, 1.5, 'A');
    neonPlane('Seven', 'italic 700 190px Georgia, "Times New Roman", serif', 1.5, 0.5, 0.98, 1.5, 'B');
    const suits = [['spade', -3.05, 'A'], ['heart', -2.35, 'B'], ['diamond', 2.35, 'B'], ['club', 3.05, 'A']];
    for (const [kind, x, which] of suits) {
      const curve = new THREE.CatmullRomCurve3(suitOutline(kind), true, 'centripetal');
      const mat = new THREE.MeshBasicMaterial({ color: 0xffffff, fog: false });
      const m = add(new THREE.TubeGeometry(curve, 160, 0.016, 8, true), mat, x, 1.48, WZ + 0.16);
      m.scale.setScalar(0.5);
      this.neon.push({ mat, which, phase: rand(10), base: 3.2 });
    }
    // 옆벽의 세로 등
    this.sconce = [];
    for (const s of [-1, 1]) for (let i = 0; i < 4; i++) {
      const mat = new THREE.MeshBasicMaterial({ color: 0xffffff });
      add(new THREE.BoxGeometry(0.02, 1.5, 0.1), mat, s * (WX - 0.02), 0.95, -3.1 + i * 1.5);
      add(new THREE.BoxGeometry(0.03, 1.6, 0.03), goldDim, s * (WX - 0.02), 0.95, -3.1 + i * 1.5 - 0.075);
      add(new THREE.BoxGeometry(0.03, 1.6, 0.03), goldDim, s * (WX - 0.02), 0.95, -3.1 + i * 1.5 + 0.075);
      this.sconce.push({ mat, i, s });
    }

    /* 왼쪽 술 진열장 */
    const bar = new THREE.Group(); bar.position.set(-WX + 0.25, 0, -2.2); sc.add(bar);
    this.barMat = new THREE.MeshBasicMaterial({ color: 0xffffff });
    add(new THREE.PlaneGeometry(2.6, 1.7), this.barMat, 0.02, 1.05, 0, { ry: Math.PI / 2, parent: bar });
    for (let k = 0; k < 4; k++) add(new THREE.BoxGeometry(0.22, 0.02, 2.6), goldDim, 0.12, 0.3 + k * 0.48, 0, { parent: bar });
    const bottleGeo = new THREE.LatheGeometry([[0.001, 0], [0.034, 0], [0.036, 0.13], [0.014, 0.19], [0.012, 0.26], [0.001, 0.26]].map(p => new THREE.Vector2(p[0], p[1])), 12);
    const bottles = new THREE.InstancedMesh(bottleGeo, new THREE.MeshPhysicalMaterial({ roughness: 0.08, metalness: 0.1, transparent: true, opacity: 0.82, envMapIntensity: 2.5 }), 72);
    const m4 = new THREE.Matrix4(), col = new THREE.Color();
    let bi = 0;
    for (let k = 0; k < 4; k++) for (let j = 0; j < 18; j++) {
      const s = rand(0.85, 1.25);
      m4.compose(new THREE.Vector3(0.13 + rand(-0.03, 0.03), 0.31 + k * 0.48, -1.2 + j * 0.141 + rand(-0.02, 0.02)), new THREE.Quaternion(), new THREE.Vector3(s, rand(0.9, 1.3), s));
      bottles.setMatrixAt(bi, m4);
      bottles.setColorAt(bi, col.setHSL([0.08, 0.1, 0.33, 0.55, 0.0, 0.12][Math.floor(rand(6))], 0.85, rand(0.22, 0.5)));
      bi++;
    }
    bar.add(bottles);
    add(new THREE.BoxGeometry(0.7, 1.05, 3.0), new THREE.MeshPhysicalMaterial({ color: 0x0a0a0e, roughness: 0.2, clearcoat: 1 }), 0.55, FLOOR_Y + 0.52, 0, { parent: bar });
    add(new THREE.BoxGeometry(0.76, 0.03, 3.06), gold, 0.55, FLOOR_Y + 1.06, 0, { parent: bar });

    /* 샹들리에 */
    const chand = (this.chand = new THREE.Group());
    chand.position.set(0, 1.92, 0); sc.add(chand);
    const rings = [[0.62, 0.26], [0.42, 0.1], [0.22, -0.06]];
    for (const [rr, yy] of rings) {
      add(new THREE.TorusGeometry(rr, 0.014, 8, 72), gold, 0, yy, 0, { rx: Math.PI / 2, parent: chand });
      add(new THREE.TorusGeometry(rr - 0.016, 0.005, 6, 72), this.coveMat, 0, yy - 0.012, 0, { rx: Math.PI / 2, parent: chand });
    }
    add(new THREE.CylinderGeometry(0.012, 0.012, 0.5, 8), gold, 0, 0.5, 0, { parent: chand });
    const N = Q.crystals;
    const crystals = (this.crystals = new THREE.InstancedMesh(new THREE.OctahedronGeometry(0.014, 0), new THREE.MeshBasicMaterial({ color: 0xffffff }), N));
    this.crystalData = [];
    const q4 = new THREE.Quaternion(), e4 = new THREE.Euler();
    for (let i = 0; i < N; i++) {
      const ring = rings[i % 3], a = rand(TAU), drop = rand(0.02, 0.2) + (i % 3) * 0.02;
      const pos = new THREE.Vector3(Math.cos(a) * ring[0], ring[1] - drop, Math.sin(a) * ring[0]);
      e4.set(rand(0.3), rand(TAU), rand(0.3));
      m4.compose(pos, q4.setFromEuler(e4), new THREE.Vector3(1, rand(1.6, 2.8), 1));
      crystals.setMatrixAt(i, m4);
      crystals.setColorAt(i, col.setRGB(2.2, 1.8, 1.2));
      this.crystalData.push({ phase: rand(TAU), speed: rand(1.2, 4.5) });
    }
    crystals.frustumCulled = false;
    chand.add(crystals);
    this.chandCore = add(new THREE.SphereGeometry(0.06, 20, 14), new THREE.MeshBasicMaterial({ color: new THREE.Color(3.2, 2.5, 1.5) }), 0, -0.02, 0, { parent: chand });

    /* 빛기둥과 떠다니는 먼지 */
    this.coneMat = new THREE.ShaderMaterial({
      transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide, fog: false,
      uniforms: { uTime: { value: 0 }, uPower: { value: 1 }, uColor: { value: new THREE.Color(1, 0.86, 0.6) } },
      vertexShader: 'varying vec3 vN, vV; varying vec2 vUv; void main(){ vUv = uv; vec4 mv = modelViewMatrix * vec4(position, 1.0); vN = normalize(normalMatrix * normal); vV = normalize(-mv.xyz); gl_Position = projectionMatrix * mv; }',
      fragmentShader: `uniform float uTime, uPower; uniform vec3 uColor; varying vec3 vN, vV; varying vec2 vUv;
        void main(){ float rim = abs(dot(normalize(vN), normalize(vV))); float a = pow(rim, 2.4) * smoothstep(0.0, 0.25, vUv.y) * (0.25 + 0.75 * vUv.y);
          a *= 0.8 + 0.2 * sin(vUv.x * 60.0 + uTime * 0.35) * sin(vUv.x * 23.0 - uTime * 0.2);
          gl_FragColor = vec4(uColor * a * 0.04 * uPower, 1.0); }`,
    });
    add(new THREE.CylinderGeometry(0.2, 1.3, 1.95, 64, 1, true), this.coneMat, 0, 0.95, 0);
    {
      const n = Q.motes, pos = new Float32Array(n * 3), seed = new Float32Array(n);
      for (let i = 0; i < n; i++) {
        const a = rand(TAU), rr = Math.sqrt(Math.random()) * 1.15;
        pos[i * 3] = Math.cos(a) * rr; pos[i * 3 + 1] = rand(0.05, 1.8); pos[i * 3 + 2] = Math.sin(a) * rr; seed[i] = rand(100);
      }
      const geo = new THREE.BufferGeometry();
      geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
      geo.setAttribute('aSeed', new THREE.BufferAttribute(seed, 1));
      this.moteMat = new THREE.ShaderMaterial({
        transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, fog: false,
        uniforms: { uTime: { value: 0 }, uTex: { value: this.dot }, uScale: { value: 1 }, uPower: { value: 1 } },
        vertexShader: `attribute float aSeed; uniform float uTime, uScale; varying float vA;
          void main(){ vec3 p = position; p.x += sin(uTime * 0.11 + aSeed) * 0.12; p.z += cos(uTime * 0.09 + aSeed * 1.7) * 0.12; p.y = mod(p.y + uTime * (0.006 + fract(aSeed) * 0.012), 1.8) + 0.04;
            float rr = length(p.xz); float inCone = 1.0 - smoothstep(0.15 + (1.8 - p.y) * 0.5, 0.35 + (1.8 - p.y) * 0.62, rr);
            vA = inCone * (0.35 + 0.65 * pow(0.5 + 0.5 * sin(uTime * (0.6 + fract(aSeed * 3.1)) + aSeed * 9.0), 3.0));
            vec4 mv = modelViewMatrix * vec4(p, 1.0); gl_Position = projectionMatrix * mv; gl_PointSize = uScale * (1.4 + fract(aSeed * 7.3) * 2.2) / -mv.z; }`,
        fragmentShader: 'uniform sampler2D uTex; uniform float uPower; varying float vA; void main(){ float a = texture2D(uTex, gl_PointCoord).r * vA; gl_FragColor = vec4(vec3(1.0, 0.9, 0.7) * a * 1.5 * uPower, 1.0); }',
      });
      const pts = new THREE.Points(geo, this.moteMat);
      pts.frustumCulled = false;
      sc.add(pts);
    }

    /* 조명 */
    this.hemi = new THREE.HemisphereLight(0x6a7090, 0x241418, 0.75); sc.add(this.hemi);
    const key = (this.key = new THREE.SpotLight(0xffe2b8, KEY_I, 6, 0.86, 0.75, 1.6));
    key.position.set(0, 2.05, 0.25); key.target.position.set(0, 0, -0.05);
    if (Q.shadow) {
      key.castShadow = true; key.shadow.mapSize.set(Q.shadow, Q.shadow); key.shadow.bias = -0.0006; key.shadow.normalBias = 0.012;
      key.shadow.camera.near = 0.6; key.shadow.camera.far = 4.5; key.shadow.radius = 3.2;
    }
    sc.add(key, key.target);
    // 천에 튕긴 빛이 얼굴을 아래에서 받쳐 준다
    this.bounce = new THREE.PointLight(0xffd2a0, BOUNCE_I, 3.4, 1.6); this.bounce.position.set(0, 0.34, 0.15); sc.add(this.bounce);
    // 뒤에서 들어오는 네온 빛 (인물 윤곽을 물들인다)
    this.rimA = new THREE.DirectionalLight(0xffffff, 1.3); this.rimA.position.set(-3.2, 1.6, -4); sc.add(this.rimA);
    this.rimB = new THREE.DirectionalLight(0xffffff, 1.3); this.rimB.position.set(3.2, 1.6, -4); sc.add(this.rimB);
    // 내 쪽에서 얼굴을 비추는 부드러운 빛
    this.front = new THREE.SpotLight(0xfff0dc, FRONT_I, 7, 0.7, 0.9, 1.5);
    this.front.position.set(0, 1.5, 2.3); this.front.target.position.set(0, 0.55, -1.1); sc.add(this.front, this.front.target);

    this._buildCity();
    this._buildFireworks();
    this.setTheme(0, true);
  }

  /* --- 창밖 --- */
  _buildCity() {
    const sc = this.scene, Q = this.Q;
    this.skyMat = new THREE.ShaderMaterial({
      side: THREE.BackSide, depthWrite: false, fog: false,
      uniforms: { c0: { value: new THREE.Color() }, c1: { value: new THREE.Color() }, c2: { value: new THREE.Color() } },
      vertexShader: 'varying vec3 vP; void main(){ vP = normalize(position); gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
      fragmentShader: 'uniform vec3 c0, c1, c2; varying vec3 vP; void main(){ float h = vP.y; vec3 c = mix(c1, c0, smoothstep(0.02, 0.5, h)); c = mix(c2 * 0.55, c, smoothstep(-0.12, 0.1, h)); gl_FragColor = vec4(c, 1.0); }',
    });
    const sky = new THREE.Mesh(new THREE.SphereGeometry(400, 32, 16), this.skyMat);
    sky.renderOrder = -10; sc.add(sky);
    // 별
    {
      const n = 500, pos = new Float32Array(n * 3);
      for (let i = 0; i < n; i++) {
        const a = rand(Math.PI * 0.15, Math.PI * 0.85), e = rand(0.06, 0.9);
        pos[i * 3] = -Math.cos(a) * Math.cos(e) * 380; pos[i * 3 + 1] = Math.sin(e) * 380; pos[i * 3 + 2] = -Math.sin(a) * Math.cos(e) * 380;
      }
      const geo = new THREE.BufferGeometry(); geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
      sc.add(new THREE.Points(geo, new THREE.PointsMaterial({ map: this.dot, color: new THREE.Color(1.6, 1.6, 1.9), size: 2.4, sizeAttenuation: false, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, fog: false })));
    }
    // 달
    const moon = new THREE.Mesh(new THREE.CircleGeometry(9, 48), new THREE.MeshBasicMaterial({ color: new THREE.Color(2.4, 2.2, 1.9), fog: false }));
    moon.position.set(-95, 78, -300); moon.lookAt(0, 0, 0); sc.add(moon);
    const halo = new THREE.Sprite(new THREE.SpriteMaterial({ map: this.dot, color: new THREE.Color(0.9, 0.85, 1.2), transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, fog: false, opacity: 0.5 }));
    halo.position.copy(moon.position); halo.scale.setScalar(90); sc.add(halo);
    // 먼 스카이라인
    this.farMat = new THREE.MeshBasicMaterial({ transparent: true, depthWrite: false, fog: false, color: new THREE.Color(1.5, 1.5, 1.5) });
    const far = new THREE.Mesh(new THREE.CylinderGeometry(260, 260, 50, 64, 1, true, Math.PI * 0.5, Math.PI), this.farMat);
    far.position.y = 5; far.scale.x = -1; far.renderOrder = -5; sc.add(far);
    this.farMesh = far;
    // 가까운 빌딩 (하나로 합쳐 한 번에 그린다)
    const tex = buildingTexture(), geos = [], tops = [];
    for (let i = 0; i < Q.cityCount; i++) {
      const w = rand(9, 22), d = rand(9, 22), h = rand(50, 150) * (Math.random() < 0.12 ? 1.4 : 1);
      const x = rand(-190, 190), z = rand(-55, -240), top = rand(-70, -6) + (Math.abs(x) > 50 ? rand(0, 30) : 0) + (z < -140 ? rand(0, 34) : 0);
      const g = new THREE.BoxGeometry(w, h, d);
      const uv = g.attributes.uv, u0 = Math.floor(rand(8)) / 8, v0 = Math.floor(rand(16)) / 16;
      for (let f = 0; f < 6; f++) for (let k = 0; k < 4; k++) {
        const idx = f * 4 + k;
        if (f === 2 || f === 3) { uv.setXY(idx, 0.005, 0.995); continue; }
        const size = f < 2 ? d : w;
        uv.setXY(idx, u0 + uv.getX(idx) * Math.max(1, Math.round(size / 1.1)) / 8, v0 + uv.getY(idx) * Math.max(1, Math.round(h / 1.7)) / 16);
      }
      g.translate(x, top - h / 2, z);
      geos.push(g);
      if (top > -30 && Math.random() < 0.55) tops.push(x, top + 2.5, z);
    }
    this.cityMat = new THREE.MeshBasicMaterial({ map: tex, color: new THREE.Color(1.25, 1.25, 1.25) });
    sc.add(new THREE.Mesh(mergeGeometries(geos), this.cityMat));
    // 옥상의 빨간 경고등
    {
      const geo = new THREE.BufferGeometry();
      geo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(tops), 3));
      this.beaconMat = new THREE.PointsMaterial({ map: this.dot, color: new THREE.Color(4, 0.3, 0.2), size: 7, sizeAttenuation: false, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, fog: false });
      sc.add(new THREE.Points(geo, this.beaconMat));
    }
    // 도시에서 올라오는 탐조등
    this.beams = [];
    for (let i = 0; i < 3; i++) {
      const mat = new THREE.MeshBasicMaterial({ color: new THREE.Color(0.5, 0.6, 1.0), transparent: true, opacity: 0.1, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide, fog: false });
      const geo = new THREE.CylinderGeometry(9, 0.6, 300, 12, 1, true); geo.translate(0, 150, 0);
      const m = new THREE.Mesh(geo, mat);
      m.position.set([-90, 20, 105][i], -60, [-170, -210, -160][i]);
      sc.add(m);
      this.beams.push({ m, phase: i * 2.1, speed: 0.16 + i * 0.05 });
    }
  }

  _buildFireworks() {
    const MAX = 6, PER = 110;
    this.fw = { MAX, PER, bursts: [], pos: new Float32Array(MAX * PER * 3), col: new Float32Array(MAX * PER * 3), vel: new Float32Array(MAX * PER * 3) };
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(this.fw.pos, 3));
    geo.setAttribute('color', new THREE.BufferAttribute(this.fw.col, 3));
    const pts = new THREE.Points(geo, new THREE.PointsMaterial({ map: this.dot, size: 5, sizeAttenuation: false, vertexColors: true, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, fog: false }));
    pts.frustumCulled = false;
    this.scene.add(pts);
    this.fw.geo = geo;
    for (let i = 0; i < MAX; i++) this.fw.bursts.push({ life: 0, color: new THREE.Color() });
    this.fw.pos.fill(0); this.fw.pos.forEach((_, i) => { if (i % 3 === 1) this.fw.pos[i] = -999; });
  }

  /* 창밖에 불꽃 하나 */
  firework(x = rand(-70, 70), y = rand(8, 55), z = rand(-120, -170)) {
    const fw = this.fw, slot = fw.bursts.findIndex(b => b.life <= 0);
    if (slot < 0) return;
    const b = fw.bursts[slot];
    b.life = 1; b.color.setHSL(Math.random(), 1, 0.6);
    const sp = rand(20, 34);
    for (let i = 0; i < fw.PER; i++) {
      const k = (slot * fw.PER + i) * 3, a = rand(TAU), e = Math.acos(rand(-1, 1)), s = sp * rand(0.75, 1);
      fw.pos[k] = x; fw.pos[k + 1] = y; fw.pos[k + 2] = z;
      fw.vel[k] = Math.sin(e) * Math.cos(a) * s; fw.vel[k + 1] = Math.cos(e) * s; fw.vel[k + 2] = Math.sin(e) * Math.sin(a) * s * 0.4;
    }
    this.onFirework && this.onFirework();
  }

  _tickFireworks(dt) {
    const fw = this.fw;
    let any = false;
    fw.bursts.forEach((b, slot) => {
      if (b.life <= 0) return;
      any = true;
      b.life -= dt / 2.1;
      const drag = Math.exp(-1.5 * dt), glow = Math.max(0, b.life) ** 1.5 * 5;
      for (let i = 0; i < fw.PER; i++) {
        const k = (slot * fw.PER + i) * 3;
        fw.vel[k] *= drag; fw.vel[k + 1] = fw.vel[k + 1] * drag - 5.5 * dt; fw.vel[k + 2] *= drag;
        fw.pos[k] += fw.vel[k] * dt; fw.pos[k + 1] += fw.vel[k + 1] * dt; fw.pos[k + 2] += fw.vel[k + 2] * dt;
        const tw = 0.6 + 0.4 * Math.sin(i * 12.9 + this.time * 30);
        fw.col[k] = b.color.r * glow * tw; fw.col[k + 1] = b.color.g * glow * tw; fw.col[k + 2] = b.color.b * glow * tw;
        if (b.life <= 0) fw.pos[k + 1] = -999;
      }
    });
    if (any || this._fwDirty) { fw.geo.attributes.position.needsUpdate = true; fw.geo.attributes.color.needsUpdate = true; }
    this._fwDirty = any;
  }

  setTheme(i, force) {
    const th = THEMES[i % THEMES.length];
    if (th === this.theme && !force) return;
    this.theme = th;
    this.feltMat.map.dispose();
    this.feltMat.map = feltTexture(th);
    const c = new THREE.Color(th.felt);
    this.feltMat.sheenColor.setRGB(c.r * 1.4 + 0.05, c.g * 1.4 + 0.05, c.b * 1.4 + 0.05);
    this.feltMat.needsUpdate = true;
    this.skyMat.uniforms.c0.value.set(th.sky[0]); this.skyMat.uniforms.c1.value.set(th.sky[1]); this.skyMat.uniforms.c2.value.set(th.sky[2]);
    if (this.farMat.map) this.farMat.map.dispose();
    this.farMat.map = farSkylineTexture(th); this.farMat.map.repeat.set(2, 1); this.farMat.needsUpdate = true;
    this.rimA.color.setRGB(...th.neonA); this.rimB.color.setRGB(...th.neonB);
    this.scene.fog.color.set(th.sky[1]).multiplyScalar(0.45);
  }

  setMood(name) {
    const base = { key: 1, fill: 1, neon: 1, sat: 1.08, vig: 0.95, ca: 0.0004, warm: 0, cone: 1 };
    const moods = {
      normal: {},
      title: { key: 0.85, vig: 1.05, cone: 1.3 },
      tense: { key: 1.15, fill: 0.42, neon: 0.55, vig: 1.45, sat: 0.96, cone: 1.7 },
      showdown: { key: 1.25, fill: 0.5, neon: 0.7, vig: 1.3, cone: 1.9, ca: 0.0008 },
      win: { key: 1.12, fill: 1.1, neon: 1.4, sat: 1.22, vig: 0.75, warm: 0.45, cone: 1.5 },
      lose: { key: 0.8, fill: 0.7, neon: 0.6, sat: 0.72, vig: 1.3 },
    };
    Object.assign(this.moodTo, base, moods[name] || {});
    this.moodName = name;
  }

  flash(v = 0.5) { this.mood.flash = Math.max(this.mood.flash, v); }
  celebrate(v = 1) { this.pulse = Math.max(this.pulse, v); }

  update(dtReal) {
    const t = (this.time += dtReal), m = this.mood, to = this.moodTo, th = this.theme;
    for (const k in to) m[k] = damp(m[k], to[k], 2.6, dtReal);
    m.flash = damp(m.flash, 0, 5.5, dtReal);
    this.pulse = damp(this.pulse, 0, 0.45, dtReal);
    const P = this.pulse;

    this.key.intensity = KEY_I * m.key;
    this.hemi.intensity = 0.75 * m.fill;
    this.bounce.intensity = BOUNCE_I * (0.4 + 0.6 * m.fill) * m.key;
    this.front.intensity = FRONT_I * (0.35 + 0.65 * m.fill);
    this.rimA.intensity = 1.3 * m.neon * (1 + P * Math.sin(t * 9) * 0.5);
    this.rimB.intensity = 1.3 * m.neon * (1 + P * Math.sin(t * 9 + 2) * 0.5);
    this.scene.environmentIntensity = 0.42 * (0.5 + 0.5 * m.fill);

    // LED: 천천히 숨 쉬고, 축하할 때는 무지개로 달린다
    const breathe = 0.75 + 0.25 * Math.sin(t * 1.3);
    const hue = (t * 0.6) % 1;
    const rainbow = new THREE.Color().setHSL(hue, 1, 0.55);
    this.ledMat.color.setRGB(
      (th.led[0] * (1 - P) + rainbow.r * P) * 2.6 * breathe * m.neon,
      (th.led[1] * (1 - P) + rainbow.g * P) * 2.6 * breathe * m.neon,
      (th.led[2] * (1 - P) + rainbow.b * P) * 2.6 * breathe * m.neon);
    this.mullionMat.color.copy(this.ledMat.color).multiplyScalar(0.3);
    this.coveMat.color.setRGB(2.1 * m.fill, 1.5 * m.fill, 0.85 * m.fill);
    this.barMat.color.setRGB(0.95 * m.neon, 0.5 * m.neon, 0.17 * m.neon);
    for (const s of this.sconce) {
      const chase = P > 0.02 ? 0.5 + 0.5 * Math.sin(t * 10 - s.i * 1.4) : 1;
      s.mat.color.setRGB(1.9 * m.neon * chase, 1.25 * m.neon * chase, 0.6 * m.neon * chase);
    }
    for (const n of this.neon) {
      const c = n.which === 'A' ? th.neonA : th.neonB;
      const flick = Math.sin(t * 2 + n.phase) > 0.995 ? 0.35 : 1;
      const k = n.base * m.neon * flick * (0.9 + 0.1 * Math.sin(t * 3 + n.phase)) * (1 + P * (0.5 + 0.5 * Math.sin(t * 12 + n.phase)));
      n.mat.color.setRGB(c[0] * k + 0.25 * k, c[1] * k + 0.25 * k, c[2] * k + 0.25 * k);
    }
    // 샹들리에 반짝임
    const col = this._col || (this._col = new THREE.Color());
    for (let i = 0; i < this.crystalData.length; i++) {
      const d = this.crystalData[i], tw = 0.55 + 0.45 * Math.pow(0.5 + 0.5 * Math.sin(t * d.speed + d.phase), 6) * 2.2;
      this.crystals.setColorAt(i, col.setRGB(2.4 * tw * m.key, 1.95 * tw * m.key, 1.3 * tw * m.key));
    }
    this.crystals.instanceColor.needsUpdate = true;
    this.chand.rotation.y = t * 0.03;
    this.coneMat.uniforms.uTime.value = t; this.coneMat.uniforms.uPower.value = m.cone * m.key;
    this.moteMat.uniforms.uTime.value = t; this.moteMat.uniforms.uPower.value = m.cone;
    this.moteMat.uniforms.uScale.value = this.renderer.getDrawingBufferSize(this._v2 || (this._v2 = new THREE.Vector2())).y * 0.0026;
    this.beaconMat.opacity = 0.35 + 0.65 * (Math.sin(t * 2.2) > 0.3 ? 1 : 0.15);
    for (const b of this.beams) {
      b.m.rotation.z = Math.sin(t * b.speed + b.phase) * 0.55;
      b.m.rotation.x = Math.cos(t * b.speed * 0.7 + b.phase) * 0.25 - 0.1;
    }
    this._tickFireworks(dtReal);

    const u = this.final.uniforms;
    u.uTime.value = t % 100; u.uVig.value = m.vig; u.uCA.value = m.ca + m.flash * 0.004; u.uSat.value = m.sat; u.uFlash.value = m.flash * 0.35; u.uWarm.value = m.warm;
    this.bloom.strength = 0.62 + P * 0.2 + m.flash * 0.5;
  }

  render() { this.composer.render(); }
}
