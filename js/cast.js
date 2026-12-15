/* 등장인물 여섯 명: 생김새, 성격, 버릇 */

export const CAST = {
  baek: {
    id: 'baek', name: '백 사장', title: '목소리 큰 허풍쟁이',
    hint: '말이 많아질 때를 조심하세요.',
    look: {
      skin: '#d6a07a', headW: 1.08, jaw: 0.26,
      eye: { size: 0.92, color: '#3a2414' }, brow: { thick: 1.55, color: '#17120f' },
      nose: { w: 1.25, h: 1.05, d: 1.15 }, mouth: { w: 1.05, lipU: 0.8, lipL: 0.85, color: '#a2594f' },
      hair: { style: 'slick', color: '#14100e' }, build: { sx: 1.14 },
      outfit: { style: 'suit', a: '#3d0a14', b: '#0d0d12', lapel: '#16040a', chain: true, vTop: 0.085, vBot: 0.26, sheen: 0.6 },
      extras: ['mustache', 'wrinkles'],
    },
    base: { smile: 0.12, browIn: -0.12 },
    voice: { pitch: 92, rate: 6.2, wave: 'sawtooth' },
    // 성격: tight 조이는 정도, aggr 공격성, bluff 허풍, skill 계산력, face 포커페이스(1이면 안 드러남)
    play: { tight: 0.28, aggr: 0.75, bluff: 0.34, skill: 0.45, face: 0.45, curious: 0.5 },
  },
  eunha: {
    id: 'eunha', name: '은하', title: '계산이 빠른 승부사',
    hint: '입꼬리가 올라가면 진짜입니다.',
    look: {
      skin: '#e6bda2', headW: 0.96, jaw: 0.44,
      eye: { size: 1.12, color: '#7a55e0', lash: 0.8, shadow: '#7a3aa0' }, brow: { thick: 0.75, color: '#3a2050' },
      nose: { w: 0.8, h: 0.8, d: 0.8 }, mouth: { w: 0.92, lipL: 1.05, color: '#c0506a', gloss: 0.5 },
      hair: { style: 'long', color: '#5a25c8', tip: '#ff4fb0' }, build: { sx: 0.9 },
      outfit: { style: 'hoodie', a: '#101018', b: '#c8c8d0', glow: [1.7, 0.4, 2.8] },
      extras: ['headphones', 'stud'],
    },
    base: { lidTop: -0.12 },
    voice: { pitch: 232, rate: 7.6, wave: 'triangle' },
    play: { tight: 0.62, aggr: 0.66, bluff: 0.14, skill: 0.85, face: 0.7, curious: 0.25 },
  },
  han: {
    id: 'han', name: '한 선생', title: '점잖은 노신사',
    hint: '좋은 패를 잡으면 안경을 고쳐 씁니다.',
    look: {
      skin: '#dcb08f', headW: 1.0, headH: 1.02, jaw: 0.36,
      eye: { size: 0.88, color: '#4a3a2a' }, brow: { thick: 1.25, color: '#e8e6e0' },
      nose: { w: 1.1, h: 1.2, d: 1.15 }, mouth: { w: 0.95, lipU: 0.7, lipL: 0.8, color: '#a8685c' },
      hair: { style: 'tufts', color: '#eeeae4' }, build: { sx: 1.0 },
      outfit: { style: 'vest', a: '#3a3f4a', sleeve: '#b9b6b0', b: '#c9c6c0', bow: '#7a1626', buttons: true, vTop: 0.07, vBot: 0.34 },
      extras: ['glasses', 'mustache', 'wrinkles'],
    },
    base: { smile: 0.22, browL: 0.1, browR: 0.1 },
    voice: { pitch: 112, rate: 5.3, wave: 'triangle' },
    play: { tight: 0.72, aggr: 0.3, bluff: 0.06, skill: 0.6, face: 0.55, curious: 0.35 },
  },
  jay: {
    id: 'jay', name: '제이', title: '겁 없는 승부광',
    hint: '허풍을 칠 때는 눈을 피합니다.',
    look: {
      skin: '#dfb391', headW: 0.98, jaw: 0.42,
      eye: { size: 1.0, color: '#2f4a5e' }, brow: { thick: 1.1, color: '#1a1412' },
      nose: { w: 0.95 }, mouth: { w: 1.0, lipU: 0.8, lipL: 0.9, color: '#b0645a' },
      hair: { style: 'spiky', color: '#d8d0b8' }, build: { sx: 1.06 },
      outfit: { style: 'leather', a: '#0c0c0e', coat: 0.7, rough: 0.35, b: '#c8c8c8', vTop: 0.1, vBot: 0.34, chain: true },
      extras: ['shades', 'stud'],
    },
    base: { smile: 0.2, asym: 0.5, browL: 0.2 },
    voice: { pitch: 138, rate: 7.9, wave: 'square' },
    play: { tight: 0.15, aggr: 0.9, bluff: 0.42, skill: 0.5, face: 0.5, curious: 0.7 },
  },
  sodam: {
    id: 'sodam', name: '소담', title: '얼굴에 다 쓰여 있는 새내기',
    hint: '표정을 그대로 믿어도 됩니다.',
    look: {
      skin: '#ecc2aa', headW: 1.0, headH: 0.98, jaw: 0.4, blush: 0.22,
      eye: { size: 1.22, color: '#5a3418', lash: 0.6 }, brow: { thick: 0.7, color: '#4a2a18' },
      nose: { w: 0.75, h: 0.7, d: 0.7 }, mouth: { w: 0.85, lipU: 0.9, color: '#e07a80', gloss: 0.3 },
      hair: { style: 'bob', color: '#5a3220' }, build: { sx: 0.86 },
      outfit: { style: 'cardigan', a: '#f0b4c4', b: '#d8d2cc', vTop: 0.06, vBot: 0.4, buttons: true, sheen: 0.8 },
      extras: ['hairpin'],
    },
    base: { smile: 0.25, browIn: 0.3 },
    voice: { pitch: 292, rate: 7.1, wave: 'sine' },
    play: { tight: 0.4, aggr: 0.22, bluff: 0.04, skill: 0.3, face: 0.08, curious: 0.6 },
  },
  seo: {
    id: 'seo', name: '마담 서', title: '속을 알 수 없는 고수',
    hint: '거의 드러내지 않습니다. 눈썹 끝만 보세요.',
    look: {
      skin: '#e5bea3', headW: 0.97, jaw: 0.43,
      eye: { size: 1.05, color: '#3a2a1a', lash: 1, shadow: '#3a1a2a', open: 0.84 }, brow: { thick: 0.65, color: '#1a1210', y: 0.002 },
      nose: { w: 0.8, h: 0.9 }, mouth: { w: 0.95, lipU: 1.1, lipL: 1.15, color: '#c01428', gloss: 0.8 },
      hair: { style: 'bun', color: '#120e10' }, build: { sx: 0.9 },
      outfit: { style: 'dress', a: '#a00d22', coat: 0.5, sheen: 1, rough: 0.4, bare: true, sleeve: 'skin' },
      extras: ['earrings', 'mole'],
    },
    base: { lidTop: -0.2, smile: 0.08 },
    voice: { pitch: 198, rate: 5.8, wave: 'triangle' },
    play: { tight: 0.55, aggr: 0.6, bluff: 0.22, skill: 0.95, face: 0.92, curious: 0.3 },
  },
};

export const CAST_IDS = Object.keys(CAST);
