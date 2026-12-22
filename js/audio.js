/* 소리: 녹음 파일 없이 그 자리에서 만들어 낸다. 효과음, 라운지 음악, 인물의 목소리 */
import { rand, clamp } from './util.js';

const NOTE = n => 440 * Math.pow(2, (n - 69) / 12);

/* 라운지 음악의 화음 진행 (미디 음 번호). 한 마디에 화음 하나 */
const CHORDS = [
  { root: 38, tones: [53, 57, 60, 64] },  // Dm9
  { root: 43, tones: [53, 57, 59, 64] },  // G13
  { root: 36, tones: [52, 55, 59, 62] },  // Cmaj9
  { root: 45, tones: [52, 55, 58, 61] },  // A7(b9)
  { root: 38, tones: [53, 57, 60, 64] },  // Dm9
  { root: 43, tones: [53, 56, 59, 63] },  // G7 alt
  { root: 36, tones: [52, 55, 57, 62] },  // C6/9
  { root: 36, tones: [52, 55, 59, 62] },  // Cmaj9
  { root: 41, tones: [52, 57, 60, 64] },  // Fmaj7
  { root: 41, tones: [53, 56, 60, 62] },  // Fm6
  { root: 40, tones: [50, 55, 59, 62] },  // Em7
  { root: 45, tones: [49, 55, 58, 64] },  // A7
  { root: 38, tones: [53, 57, 60, 64] },  // Dm9
  { root: 43, tones: [53, 57, 59, 64] },  // G13
  { root: 36, tones: [52, 55, 59, 64] },  // C
  { root: 43, tones: [53, 56, 59, 63] },  // G7 alt
];
const MELODY = [76, 74, 72, 69, 67, 72, 74, 79, 81, 77, 76, 72]; // 가끔 얹는 가락

export class Sound {
  constructor() {
    this.ctx = null; this.vol = { music: 0.5, sfx: 0.7 }; this.voiceMode = 'babble';
    this.mood = 'normal'; this.step = 0; this.nextT = 0; this.playing = false;
  }

  /* 첫 손길에서 불러야 소리가 난다 */
  unlock() {
    if (this.ctx) { if (this.ctx.state === 'suspended') this.ctx.resume(); return; }
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return;
    const c = (this.ctx = new AC());
    this.master = c.createDynamicsCompressor();
    this.master.threshold.value = -14; this.master.ratio.value = 5; this.master.attack.value = 0.004; this.master.release.value = 0.2;
    this.master.connect(c.destination);
    this.sfx = c.createGain(); this.sfx.gain.value = this.vol.sfx; this.sfx.connect(this.master);
    this.musicFilter = c.createBiquadFilter(); this.musicFilter.type = 'lowpass'; this.musicFilter.frequency.value = 5200;
    this.music = c.createGain(); this.music.gain.value = this.vol.music * 0.5; this.music.connect(this.musicFilter); this.musicFilter.connect(this.master);
    // 잔향 (만든 충격 응답)
    const len = Math.floor(c.sampleRate * 1.7), ir = c.createBuffer(2, len, c.sampleRate);
    for (let ch = 0; ch < 2; ch++) { const d = ir.getChannelData(ch); for (let i = 0; i < len; i++) d[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / len, 2.6); }
    this.reverb = c.createConvolver(); this.reverb.buffer = ir;
    const wet = c.createGain(); wet.gain.value = 0.2; this.reverb.connect(wet); wet.connect(this.master);
    this.sfx.connect(this.reverb); this.music.connect(this.reverb);
    // 잡음 원천
    const nb = c.createBuffer(1, c.sampleRate, c.sampleRate), nd = nb.getChannelData(0);
    for (let i = 0; i < nd.length; i++) nd[i] = Math.random() * 2 - 1;
    this.noiseBuf = nb;
    document.addEventListener('visibilitychange', () => { if (!this.ctx) return; if (document.hidden) this.ctx.suspend(); else this.ctx.resume(); });
  }

  setVolume(kind, v) {
    this.vol[kind] = v;
    if (!this.ctx) return;
    if (kind === 'sfx') this.sfx.gain.value = v; else this.music.gain.value = v * 0.5;
  }

  /* --- 기본 재료 --- */
  tone(freq, { t = 0, dur = 0.2, type = 'sine', gain = 0.2, attack = 0.004, to = null, out = null, detune = 0 } = {}) {
    const c = this.ctx; if (!c) return;
    const t0 = c.currentTime + t, o = c.createOscillator(), g = c.createGain();
    o.type = type; o.frequency.setValueAtTime(freq, t0); o.detune.value = detune;
    if (to) o.frequency.exponentialRampToValueAtTime(Math.max(20, to), t0 + dur);
    g.gain.setValueAtTime(0.0001, t0); g.gain.exponentialRampToValueAtTime(gain, t0 + attack); g.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
    o.connect(g); g.connect(out || this.sfx); o.start(t0); o.stop(t0 + dur + 0.03);
  }
  noise({ t = 0, dur = 0.1, gain = 0.2, type = 'bandpass', freq = 3000, to = null, q = 1, attack = 0.003, out = null } = {}) {
    const c = this.ctx; if (!c) return;
    const t0 = c.currentTime + t, s = c.createBufferSource(), f = c.createBiquadFilter(), g = c.createGain();
    s.buffer = this.noiseBuf; s.loop = true; s.loopStart = Math.random() * 0.5;
    f.type = type; f.frequency.setValueAtTime(freq, t0); f.Q.value = q;
    if (to) f.frequency.exponentialRampToValueAtTime(to, t0 + dur);
    g.gain.setValueAtTime(0.0001, t0); g.gain.exponentialRampToValueAtTime(gain, t0 + attack); g.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
    s.connect(f); f.connect(g); g.connect(out || this.sfx); s.start(t0, Math.random() * 0.5); s.stop(t0 + dur + 0.03);
  }

  /* --- 효과음 --- */
  card(t = 0) { this.noise({ t, dur: 0.09, gain: 0.2, freq: rand(2600, 3400), to: 900, q: 0.8 }); this.noise({ t: t + 0.07, dur: 0.035, gain: 0.12, type: 'highpass', freq: 5200 }); }
  flip(t = 0) { this.noise({ t, dur: 0.06, gain: 0.16, freq: 1800, to: 4200, q: 1.2 }); this.tone(190, { t: t + 0.05, dur: 0.05, gain: 0.07, type: 'triangle' }); }
  chip(t = 0, g = 1) {
    const f = rand(2900, 3700);
    this.tone(f, { t, dur: 0.07, gain: 0.085 * g, type: 'triangle' }); this.tone(f * 1.52, { t, dur: 0.05, gain: 0.05 * g }); this.noise({ t, dur: 0.018, gain: 0.07 * g, type: 'highpass', freq: 6000 });
  }
  chips(n = 6, t = 0, spread = 0.3) { for (let i = 0; i < n; i++) this.chip(t + (i / n) * spread + rand(0.02), rand(0.6, 1)); }
  knock(t = 0) { this.tone(150, { t, dur: 0.09, gain: 0.3, to: 62 }); this.noise({ t, dur: 0.03, gain: 0.12, type: 'lowpass', freq: 900 }); }
  click() { this.tone(1250, { dur: 0.045, gain: 0.1, type: 'triangle' }); this.tone(1900, { t: 0.02, dur: 0.04, gain: 0.05 }); }
  fold() { this.noise({ dur: 0.26, gain: 0.14, type: 'lowpass', freq: 2400, to: 300 }); }
  whoosh(t = 0) { this.noise({ t, dur: 0.42, gain: 0.16, freq: 400, to: 3200, q: 0.7, attack: 0.15 }); }
  /* 내 차례라고 부르는 소리. 다시 부를 때(again)는 두 번 두드린다. 다른 창을 보고 있어 소리가 멈춰 있으면 잠깐 깨운다 */
  call(again = false) {
    const ring = () => { if (again) { for (const t of [0, 0.16, 0.45, 0.61]) this.bell(88, t, 0.24, 0.35); } else { [76, 81, 88].forEach((n, i) => this.bell(n, i * 0.12, 0.26, 0.9)); this.tone(NOTE(57), { dur: 0.5, gain: 0.2, type: 'triangle' }); } };
    if (this.ctx?.state !== 'suspended') { ring(); return; }
    this.muted = true; // 음악은 빼고 부르는 소리만
    this.ctx.resume().then(() => { ring(); setTimeout(() => { this.muted = false; if (document.hidden) this.ctx.suspend(); }, 1600); });
  }
  tick(left = 3) { this.tone(left > 2 ? 1050 : 1400, { dur: 0.09, gain: 0.2, type: 'triangle' }); this.noise({ dur: 0.03, gain: 0.1, type: 'highpass', freq: 4000 }); }
  bell(n, t = 0, gain = 0.14, dur = 0.9) { const f = NOTE(n); this.tone(f, { t, dur, gain }); this.tone(f * 2.01, { t, dur: dur * 0.6, gain: gain * 0.35 }); this.tone(f * 3.02, { t, dur: dur * 0.3, gain: gain * 0.14 }); }
  win() { [72, 76, 79, 84].forEach((n, i) => this.bell(n, i * 0.09)); this.chips(8, 0.2, 0.5); }
  bigWin() {
    [60, 64, 67, 72, 76, 79, 84, 88].forEach((n, i) => this.bell(n, i * 0.075, 0.15, 1.3));
    [72, 76, 79, 84].forEach(n => this.bell(n, 0.75, 0.1, 2.2));
    this.chips(18, 0.3, 1.4); this.noise({ t: 0.7, dur: 1.6, gain: 0.05, type: 'highpass', freq: 7000, attack: 0.3 });
  }
  lose() { this.tone(NOTE(63), { dur: 0.45, gain: 0.12, type: 'triangle' }); this.tone(NOTE(58), { t: 0.22, dur: 0.7, gain: 0.12, type: 'triangle' }); this.tone(NOTE(51), { t: 0.22, dur: 0.8, gain: 0.08 }); }
  allin() { this.noise({ dur: 0.5, gain: 0.2, freq: 300, to: 5000, q: 2, attack: 0.3 }); this.tone(70, { t: 0.45, dur: 0.6, gain: 0.5, to: 38 }); this.bell(57, 0.45, 0.16, 1.4); this.bell(64, 0.45, 0.12, 1.4); }
  hit(t = 0) { this.tone(95, { t, dur: 0.35, gain: 0.42, to: 42 }); this.noise({ t, dur: 0.12, gain: 0.16, type: 'lowpass', freq: 1800 }); }
  reveal(t = 0) { this.noise({ t, dur: 0.3, gain: 0.1, freq: 900, to: 5200, q: 1.4, attack: 0.2 }); this.bell(91, t + 0.26, 0.07, 0.5); }
  boom(t = 0) { this.tone(130, { t, dur: 0.5, gain: 0.3, to: 40 }); this.noise({ t, dur: 0.6, gain: 0.16, type: 'lowpass', freq: 1400, to: 200 }); for (let i = 0; i < 6; i++) this.noise({ t: t + 0.25 + rand(0.5), dur: 0.04, gain: 0.06, type: 'highpass', freq: 5000 }); }
  sparkle(t = 0) { for (let i = 0; i < 5; i++) this.tone(rand(3200, 6400), { t: t + i * 0.05, dur: 0.12, gain: 0.035 }); }
  declare() { this.bell(74, 0, 0.12, 0.6); this.bell(81, 0.08, 0.1, 0.7); }
  heartbeat(t = 0) { this.tone(58, { t, dur: 0.16, gain: 0.36, to: 40 }); this.tone(52, { t: t + 0.2, dur: 0.2, gain: 0.26, to: 36 }); }

  /* --- 목소리 --- */
  /* 옹알이: 음절마다 짧은 소리 하나 */
  babble(voice, open = 0.5) {
    const c = this.ctx; if (!c || this.voiceMode === 'off') return;
    const t0 = c.currentTime, o = c.createOscillator(), f = c.createBiquadFilter(), g = c.createGain();
    const p = voice.pitch * rand(0.9, 1.22);
    o.type = voice.wave || 'triangle'; o.frequency.setValueAtTime(p, t0); o.frequency.exponentialRampToValueAtTime(p * rand(0.86, 1.08), t0 + 0.09);
    f.type = 'bandpass'; f.frequency.value = 520 + open * 900 + rand(260); f.Q.value = 1.6;
    const vol = voice.wave === 'square' || voice.wave === 'sawtooth' ? 0.1 : 0.2;
    g.gain.setValueAtTime(0.0001, t0); g.gain.exponentialRampToValueAtTime(vol, t0 + 0.012); g.gain.exponentialRampToValueAtTime(0.0001, t0 + 0.1);
    o.connect(f); f.connect(g); g.connect(this.sfx); o.start(t0); o.stop(t0 + 0.13);
  }
  /* 읽어주기: 기기에 한국어 목소리가 있을 때만 */
  hasTTS() { try { return 'speechSynthesis' in window && speechSynthesis.getVoices().some(v => /^ko/i.test(v.lang)); } catch { return false; } }
  speak(text, voice) {
    if (this.voiceMode !== 'tts' || !('speechSynthesis' in window)) return false;
    try {
      const v = speechSynthesis.getVoices().find(x => /^ko/i.test(x.lang));
      if (!v) return false;
      const u = new SpeechSynthesisUtterance(text.replace(/[…·]/g, ' '));
      u.voice = v; u.lang = 'ko-KR'; u.pitch = clamp(0.55 + (voice.pitch - 90) / 200, 0.4, 1.9); u.rate = clamp(0.7 + voice.rate / 14, 0.8, 1.35); u.volume = clamp(this.vol.sfx * 1.2, 0, 1);
      speechSynthesis.speak(u);
      return true;
    } catch { return false; }
  }
  hush() { try { 'speechSynthesis' in window && speechSynthesis.cancel(); } catch { /* 없으면 그만 */ } }

  /* --- 음악 --- */
  startMusic() {
    if (!this.ctx || this.playing) return;
    this.playing = true; this.nextT = this.ctx.currentTime + 0.1; this.step = 0;
    this.timer = setInterval(() => this._schedule(), 90);
  }
  stopMusic() { this.playing = false; clearInterval(this.timer); }
  setMood(m) {
    this.mood = m;
    if (!this.ctx) return;
    const f = m === 'tense' ? 950 : m === 'showdown' ? 1500 : m === 'lose' ? 1200 : 5200;
    this.musicFilter.frequency.setTargetAtTime(f, this.ctx.currentTime, 0.5);
  }
  _schedule() {
    const c = this.ctx; if (!c || c.state !== 'running' || this.muted) return;
    const bpm = 88, eighth = 60 / bpm / 2;
    if (this.nextT < c.currentTime - 0.5) this.nextT = c.currentTime + 0.05; // 오래 멈췄다 돌아오면 다시 맞춘다
    while (this.nextT < c.currentTime + 0.3) {
      const s = this.step, bar = Math.floor(s / 8) % CHORDS.length, pos = s % 8, ch = CHORDS[bar], next = CHORDS[(bar + 1) % CHORDS.length];
      const swing = pos % 2 ? eighth * 0.32 : 0, t = this.nextT + swing - c.currentTime, M = this.music, tense = this.mood === 'tense' || this.mood === 'showdown';
      // 베이스: 네 박자 걷기
      if (pos % 2 === 0) {
        const beat = pos / 2, n = beat === 0 ? ch.root : beat === 1 ? ch.root + 7 : beat === 2 ? ch.root + (Math.random() < 0.5 ? 4 : 3) : next.root + (Math.random() < 0.5 ? 1 : -1);
        this.tone(NOTE(n), { t, dur: eighth * 1.9, gain: 0.24, type: 'triangle', out: M }); this.tone(NOTE(n) / 2, { t, dur: eighth * 1.7, gain: 0.16, out: M });
      }
      // 건반: 첫 박과 둘째 박 뒤에 가볍게
      if ((pos === 0 || pos === 3 || (pos === 6 && Math.random() < 0.4)) && !tense) for (const n of ch.tones) {
        this.tone(NOTE(n), { t: t + rand(0.012), dur: pos === 0 ? eighth * 3.2 : eighth * 1.6, gain: 0.05, out: M }); this.tone(NOTE(n) * 2, { t, dur: eighth, gain: 0.012, type: 'triangle', out: M });
      }
      // 붓으로 쓰는 북
      this.noise({ t, dur: pos % 2 ? 0.05 : 0.09, gain: pos % 2 ? 0.02 : 0.034, type: 'highpass', freq: 6500, out: M });
      if (pos === 2 || pos === 6) this.noise({ t, dur: 0.14, gain: 0.04, freq: 1900, q: 0.6, out: M });
      if (pos === 0 && tense) this.heartbeat(t);
      // 가끔 가락 한두 음
      if (!tense && pos % 2 === 0 && Math.random() < 0.16) { const n = MELODY[(bar * 3 + pos) % MELODY.length]; this.tone(NOTE(n), { t, dur: eighth * 2.6, gain: 0.05, out: M }); this.tone(NOTE(n) * 2, { t, dur: eighth * 1.2, gain: 0.012, out: M }); }
      this.nextT += eighth; this.step++;
    }
  }
}
