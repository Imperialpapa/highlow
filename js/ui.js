/* 화면 위의 글자와 단추: 이름표, 말풍선, 행동 단추, 알림, 덧창 */
import { fmt } from './util.js';
import { rankOf, suitOf, SUIT_CHAR, rankStr, isRed, cardStr } from './rules.js';

const $ = id => document.getElementById(id);
const esc = t => String(t ?? '').replace(/[&<>"']/g, c => `&#${c.charCodeAt(0)};`); // 닉네임은 남이 적은 글이다
const el = (tag, cls, html) => { const e = document.createElement(tag); if (cls) e.className = cls; if (html != null) e.innerHTML = html; return e; };

export const mini = (id, cls = '') => `<span class="mini${isRed(id) ? ' r' : ''}${cls ? ' ' + cls : ''}">${SUIT_CHAR[suitOf(id)]}${rankStr(rankOf(id))}</span>`;

const ACT_LABEL = { die: '다이', check: '체크', call: '콜', bbing: '삥', ddadang: '따당', quarter: '쿼터', half: '하프', full: '풀' };
const ACT_KEY = { die: 'd', check: 'c', call: 'c', bbing: 'b', ddadang: 't', quarter: 'q', half: 'h', full: 'f' };
const TURN_MS = 25000; // 한 번 고르는 시간. server/src/table.js의 TIMING.turn과 같게 둔다
const C = (s, r) => s * 13 + (r - 2); // 족보 예시용 카드 번호

const RANK_EXAMPLES = [
  ['로열 스트레이트 플러시', [C(0, 14), C(0, 13), C(0, 12), C(0, 11), C(0, 10)]],
  ['백스트레이트 플러시', [C(2, 14), C(2, 2), C(2, 3), C(2, 4), C(2, 5)]],
  ['스트레이트 플러시', [C(1, 9), C(1, 8), C(1, 7), C(1, 6), C(1, 5)]],
  ['포카드', [C(0, 7), C(1, 7), C(2, 7), C(3, 7), C(0, 13)]],
  ['풀하우스', [C(0, 12), C(1, 12), C(2, 12), C(3, 5), C(0, 5)]],
  ['플러시', [C(0, 13), C(0, 11), C(0, 9), C(0, 4), C(0, 2)]],
  ['마운틴', [C(0, 14), C(1, 13), C(2, 12), C(3, 11), C(0, 10)]],
  ['백스트레이트', [C(0, 14), C(1, 2), C(2, 3), C(3, 4), C(0, 5)]],
  ['스트레이트', [C(0, 9), C(1, 8), C(2, 7), C(3, 6), C(0, 5)]],
  ['트리플', [C(0, 9), C(1, 9), C(2, 9), C(3, 13), C(0, 4)]],
  ['투페어', [C(0, 11), C(1, 11), C(2, 6), C(3, 6), C(0, 14)]],
  ['원페어', [C(0, 10), C(1, 10), C(2, 14), C(3, 7), C(0, 3)]],
  ['탑', [C(0, 14), C(1, 11), C(2, 8), C(3, 6), C(0, 3)]],
];

export class UI {
  constructor() {
    this.plates = new Map(); this.bubbles = new Map(); this.tags = new Map();
    this.pending = null; this.onSound = () => {};
    this.cardSource = null; this.onCard = null; this.faces = new Map(); this.cardsKey = '';
    $('me-cards').addEventListener('click', e => { const b = e.target.closest('.mc'); if (b && this.onCard) this.onCard(+b.dataset.id); });
    $('rank-list').innerHTML = RANK_EXAMPLES.map(([n, cs]) => `<li><b>${n}</b><span>${cs.map(c => mini(c)).join('')}</span></li>`).join('');
    document.addEventListener('click', e => {
      const b = e.target.closest('[data-close]');
      if (b) { this.closeSheet(b.closest('.sheet')); this.onSound('click'); }
    });
    addEventListener('keydown', e => {
      if (!this.pending || e.repeat || e.ctrlKey || e.metaKey || e.altKey) return;
      const b = [...$('actions').children].find(x => x.dataset.key === e.key.toLowerCase());
      if (b) b.click();
    });
  }

  /* ---------- 이름표 ---------- */
  makePlates(list) {
    $('plates').innerHTML = ''; this.plates.clear();
    $('plates').classList.toggle('six', list.length > 4);
    for (const p of list) {
      const root = el('div', 'plate');
      root.innerHTML = `<div class="nm"></div><div class="ch"></div><div class="op"></div><div class="hn"></div><div class="tm"><i></i></div>`;
      const badge = el('div', 'sbadge');
      if (!p.me) $('plates').appendChild(root); // 내 자리는 알림표만 쓴다
      $('plates').appendChild(badge);
      const q = c => root.querySelector('.' + c);
      const pl = { root, badge, nm: q('nm'), ch: q('ch'), op: q('op'), hn: q('hn'), tm: q('tm'), name: p.name, boss: false, who: '', me: !!p.me, badgeT: 0, w: 0, h: 0 };
      pl.nm.textContent = p.name || '';
      this.plates.set(p.seat, pl);
    }
  }
  setPlate(seat, s) {
    const p = this.plates.get(seat); if (!p) return;
    if (s.chips != null) p.ch.textContent = fmt(s.chips);
    if (s.open) p.op.innerHTML = s.open.map(c => (typeof c === 'number' ? mini(c) : mini(c.id, c.cls))).join('');
    if (s.turn != null) p.root.classList.toggle('turn', s.turn);
    if (s.out != null) p.root.classList.toggle('out', s.out);
    if (s.boss != null) { p.boss = s.boss; this._name(p); }
    if (s.hand != null) p.hn.innerHTML = s.hand;
    p.w = 0; // 크기가 바뀌었을 수 있다
  }
  _name(p) { p.nm.innerHTML = esc(p.name) + (p.boss ? '<i>보스</i>' : ''); }
  /* 그 자리에 누가 앉았는지. x = { name, human, away, out, next } */
  setWho(seat, x) {
    const p = this.plates.get(seat); if (!p) return;
    p.name = x.name; p.root.classList.toggle('human', x.human); p.root.classList.toggle('away', x.human && x.away); p.root.classList.toggle('gone', !!x.out);
    this._name(p); p.w = 0;
  }
  /* 남이 고르는 시간이 줄어드는 막대. ms가 0이면 치운다 */
  setClock(seat, ms) { const box = this.plates.get(seat)?.tm; if (box) this._drain(box, ms, true); }
  _drain(box, ms, hurry = false) {
    const bar = box.firstElementChild;
    box.classList.toggle('on', ms > 0); bar.style.animation = 'none';
    if (!(ms > 0)) return;
    void bar.offsetWidth;
    bar.style.setProperty('--from', Math.min(1, ms / TURN_MS));
    bar.style.animation = `drain ${Math.round(ms)}ms linear both` + (hurry ? `, hurry .5s ${Math.round(Math.max(0, ms - 5000))}ms both` : '');
  }
  stopClocks() { this.setMine('', 0); $('call').classList.remove('on'); for (const s of this.plates.keys()) this.setClock(s, 0); }
  /* 내 차례: 테두리가 빛나고 단추 위에 할 일(text)과 남은 시간이 뜬다. ms가 0이면 치운다 */
  setMine(text, ms) {
    const box = $('my-clock'), on = ms > 0, end = performance.now() + ms;
    clearInterval(this.mineT); document.body.classList.toggle('mine', on); document.body.classList.remove('late');
    this._drain(box, ms);
    if (!on) return;
    this.prompt(text);
    const tick = () => { const s = Math.max(0, Math.ceil((end - performance.now()) / 1000)); box.children[2].textContent = `${s}초`; document.body.classList.toggle('late', s <= 8); };
    tick(); this.mineT = setInterval(tick, 200);
  }
  /* 차례가 온 순간 내 카드 위에 크게 띄운다 */
  callOut(text) { const c = $('call'); c.textContent = text; c.classList.remove('on'); void c.offsetWidth; c.classList.add('on'); }
  /* 아직 고르지 않았다고 단추를 한 번 흔든다 */
  nudge() { $('act-box').animate([0, -9, 9, -6, 6, 0].map(x => ({ transform: `translateX(${x}px)` })), { duration: 420, iterations: 2 }); }
  /* 초대 단추 아래의 함께하는 사람 수 */
  setRoom(n) { $('invite-count').textContent = n > 1 ? `${n}명이 함께하는 중` : '나 혼자 있습니다'; }
  /* 알림표: 방금 한 행동. hold가 0이면 지울 때까지 남는다 */
  badge(seat, text, cls = '', hold = 2.2) {
    const p = this.plates.get(seat); if (!p) return;
    clearTimeout(p.badgeT);
    if (!text) { p.badge.classList.remove('on'); return; }
    p.badge.textContent = text; p.badge.className = 'sbadge on ' + cls;
    if (hold > 0) p.badgeT = setTimeout(() => p.badge.classList.remove('on'), hold * 1000);
  }
  clearBadges() { for (const p of this.plates.values()) { clearTimeout(p.badgeT); p.badge.classList.remove('on'); } }
  /* 이름표는 머리 위에 놓는다. list = [{ seat, x, y, show, high }] (x, y는 이름표 아랫변의 가운데, high는 한 층 위) */
  placePlates(list) {
    const W = innerWidth, low = W > innerHeight && innerHeight < 520, now = W + 'x' + innerHeight; // 눕힌 휴대폰: 위쪽 가운데의 빈 곳까지 쓴다
    if (now !== this.platesFor) { this.platesFor = now; for (const p of this.plates.values()) p.w = 0; } // 화면을 돌리면 글자 크기도 달라진다
    for (const q of list) {
      const p = (q.p = this.plates.get(q.seat));
      if (!p.w) { p.w = p.root.offsetWidth || 110; p.h = p.root.offsetHeight || 60; }
      if (q.x < p.w * 0.2 || q.x > W - p.w * 0.2) q.show = false; // 화면 밖에 앉은 사람의 이름표는 숨긴다
    }
    for (const high of [false, true]) this._apart(list.filter(q => q.show && q.high === high).sort((a, b) => a.x - b.x));
    for (const { p, x, y, show, high } of list) {
      const half = p.w / 2, cx = Math.max(half + 4, Math.min(W - half - 4, x)), top = low ? (cx - half < 186 || cx + half > W - 134 ? 56 : 4) : high ? 58 : 64; // 위쪽 단추와 방 이름을 비킨다
      p.root.style.transform = `translate(${Math.round(cx)}px, ${Math.round(Math.max(top + p.h, high ? y - p.h - 5 : y))}px) translate(-50%, -100%)`;
      p.root.style.visibility = show ? '' : 'hidden';
    }
  }
  /* 왼쪽부터 늘어놓은 이름표가 겹치지 않게, 겹친 것끼리 묶어 제자리에서 가장 덜 움직이도록 옆으로 민다 */
  _apart(row) {
    const off = [], packs = []; let o = 0, i = 0;
    row.forEach((q, k) => {
      off.push(o += k ? (row[k - 1].p.w + q.p.w) / 2 + 4 : 0); packs.push({ v: q.x - o, n: 1 });
      while (packs.length > 1 && packs.at(-2).v > packs.at(-1).v) { const b = packs.pop(), a = packs.pop(); packs.push({ v: (a.v * a.n + b.v * b.n) / (a.n + b.n), n: a.n + b.n }); }
    });
    for (const g of packs) for (let k = 0; k < g.n; k++, i++) row[i].x = g.v + off[i];
  }
  placeBadge(seat, x, y, show = true) {
    const p = this.plates.get(seat); if (!p) return;
    p.badge.style.transform = `translate(${Math.round(Math.max(50, Math.min(innerWidth - 50, x)))}px, ${Math.round(y)}px) translate(-50%, -50%)`;
    p.badge.style.visibility = show ? '' : 'hidden';
  }

  /* ---------- 말풍선 ---------- */
  bubble(seat, name, text, sec = 2.4) {
    let b = this.bubbles.get(seat);
    if (!b) { b = { root: el('div', 'bubble'), t: 0 }; $('bubbles').appendChild(b.root); this.bubbles.set(seat, b); }
    b.root.innerHTML = `<small>${esc(name)}</small>${text}`;
    b.root.classList.add('on');
    clearTimeout(b.t); b.t = setTimeout(() => b.root.classList.remove('on'), sec * 1000);
  }
  placeBubble(seat, x, y) {
    const b = this.bubbles.get(seat); if (!b) return;
    const w = innerWidth, half = Math.min(150, b.root.offsetWidth / 2 || 100);
    const cx = Math.max(half + 6, Math.min(w - half - 6, x));
    b.root.style.transform = `translate(${Math.round(cx)}px, ${Math.round(Math.max(70, y))}px) translate(-50%, -100%)`;
  }
  clearBubbles() { for (const b of this.bubbles.values()) { clearTimeout(b.t); b.root.remove(); } this.bubbles.clear(); }

  /* 카드 위에 뜨는 작은 꼬리표 (버림, 펼침) */
  tag(key, text, x, y, cls = '') {
    let t = this.tags.get(key);
    if (text == null) { if (t) { t.remove(); this.tags.delete(key); } return; }
    if (!t) { t = el('div', 'sbadge on ' + cls); t.textContent = text; $('bubbles').appendChild(t); this.tags.set(key, t); }
    t.style.transform = `translate(${Math.round(x)}px,${Math.round(y)}px) translate(-50%,-100%)`;
  }
  clearTags() { for (const t of this.tags.values()) t.remove(); this.tags.clear(); }

  /* ---------- 위아래 표시 ---------- */
  showHud(on) { $('hud-top').hidden = !on; $('hud-bottom').hidden = !on; $('pot').hidden = !on; if (!on) this.clearActions(); }
  setWhere(a, b) { $('where-table').textContent = a; $('where-sub').textContent = b; }
  /* 판돈과, 이번 베팅 바퀴에서 맞춰야 하는 금액(bet). bet을 주지 않으면 그대로 둔다 */
  setPot(n, bump = false, bet) {
    $('pot-num').textContent = fmt(n); $('pot').style.opacity = n > 0 ? 1 : 0;
    if (bet !== undefined) { $('pot-bet').hidden = !(bet > 0); $('pot-bet-num').textContent = fmt(bet); }
    if (bump) { const p = $('pot'); p.classList.remove('bump'); void p.offsetWidth; p.classList.add('bump'); }
  }
  /* 판돈 글자: 화면 옆으로 잘리거나 아래 띠에 묻히지 않게 안쪽으로 당긴다 */
  placePot(x, y, show) {
    const p = $('pot'), hw = p.offsetWidth / 2 + 8, floor = innerHeight - $('hud-bottom').offsetHeight + 20 - p.offsetHeight / 2;
    x = Math.max(hw, Math.min(innerWidth - hw, x)); y = Math.min(y, floor);
    p.style.left = Math.round(x) + 'px'; p.style.top = Math.round(y) + 'px'; p.style.visibility = show ? '' : 'hidden';
  }
  setMe(chips) { $('me-chips-num').textContent = fmt(chips); }
  setMyHand(html) { $('me-hand').innerHTML = html || ''; }
  /* 내 카드 띠: 덮은 카드(나만 보는 카드) 다음에 펼친 카드. pick이면 눌러서 고를 수 있게 조금 크게 */
  setMyCards(hid = [], open = [], pick = false) {
    const box = $('me-cards'), ids = [...hid, ...open], key = ids.join(',') + '|' + hid.length + '|' + pick;
    if (key === this.cardsKey) return;
    this.cardsKey = key; box.classList.toggle('pick', pick); box.innerHTML = ''; box.style.setProperty('--n', ids.length);
    ids.forEach((id, i) => {
      if (!this.faces.has(id)) this.faces.set(id, this.cardSource(id).toDataURL('image/png'));
      const d = el('button', 'mc' + (i < hid.length ? ' hid' : '')); d.type = 'button'; d.dataset.id = id;
      d.style.backgroundImage = `url(${this.faces.get(id)})`; d.setAttribute('aria-label', cardStr(id));
      box.appendChild(d);
    });
  }
  /* 카드 띠 위의 표시: 버릴 카드, 펼칠 카드, 승부에서 쓰인 다섯 장(lit) */
  markMyCards({ discard = null, open = null, lit = null } = {}) {
    for (const d of $('me-cards').children) {
      const id = +d.dataset.id;
      d.classList.toggle('drop', id === discard); d.classList.toggle('show', id === open);
      d.classList.toggle('lit', !!lit && lit.has(id)); d.classList.toggle('dim', !!lit && !lit.has(id));
      d.innerHTML = id === discard ? '<i>버림</i>' : id === open ? '<i>펼침</i>' : '';
    }
  }
  setWait(text) { $('actions').dataset.wait = text || ''; }
  setBackNote(text) { const s = $('actions').querySelector('.beckon small'); if (s) s.textContent = text; } // 자리로 돌아오는 단추의 작은 글
  /* 내 차례 띠의 글을 지금 할 일로 바꾼다 */
  prompt(text) { $('my-clock').children[1].textContent = text; }
  toast(text, sec = 2.2) { const t = $('toast'); t.textContent = text; t.classList.add('on'); clearTimeout(this.toastT); this.toastT = setTimeout(() => t.classList.remove('on'), sec * 1000); }
  banner(text, sub = '', { cls = '', dur = 2.2 } = {}) {
    const b = $('banner'); b.innerHTML = '';
    const d = el('div', cls); d.style.setProperty('--dur', dur + 's'); d.textContent = text;
    if (sub) { const s = el('small'); s.textContent = sub; d.appendChild(s); }
    b.appendChild(d);
    clearTimeout(this.bannerT); this.bannerT = setTimeout(() => { if (d.parentNode) d.remove(); }, dur * 1000 + 80);
  }
  fade(on) { $('fade').classList.toggle('on', on); return new Promise(r => setTimeout(r, 520)); }
  loaded() { $('loading').classList.add('off'); setTimeout(() => $('loading').remove(), 800); }

  /* ---------- 행동 단추 ---------- */
  clearActions() { $('actions').innerHTML = ''; this.pending = null; }
  _buttons(list) {
    // list: [{ id, label, sub, cls, tag, key }]
    return new Promise(res => {
      const box = $('actions'); box.innerHTML = '';
      const token = (this.pending = {});
      for (const b of list) {
        const btn = el('button', 'act ' + (b.cls || ''), `<b>${b.label}</b>${b.sub ? `<small>${b.sub}</small>` : ''}${b.tag ? `<i>${b.tag}</i>` : ''}`);
        btn.type = 'button'; if (b.key) btn.dataset.key = b.key;
        btn.addEventListener('click', () => { if (this.pending !== token) return; this.clearActions(); this.onSound('click'); res(b.id); });
        box.appendChild(btn);
      }
    });
  }
  askBet(legal) {
    const order = ['die', 'check', 'call', 'bbing', 'ddadang', 'quarter', 'half', 'full'];
    const list = legal.slice().sort((a, b) => order.indexOf(a.kind) - order.indexOf(b.kind)).map(a => ({
      id: a.kind, label: ACT_LABEL[a.kind], sub: a.cost > 0 ? fmt(a.cost) : '', key: ACT_KEY[a.kind], tag: a.allIn ? '올인' : '',
      cls: a.kind === 'die' ? 'die' : a.kind === 'check' || a.kind === 'call' ? 'go' : 'up' + (a.kind === 'full' || a.allIn ? ' hot' : ''),
    }));
    return this._buttons(list);
  }
  askDeclare(hint) {
    return this._buttons([
      { id: 'high', label: '하이', sub: hint.high, cls: 'hi', key: 'h' },
      { id: 'low', label: '로우', sub: hint.low, cls: 'lo', key: 'l' },
      { id: 'swing', label: '스윙', sub: '둘 다 이겨야 함', cls: 'sw', key: 's' },
    ]);
  }
  askChoice(list) { return this._buttons(list); }

  /* ---------- 덧창 ---------- */
  openSheet(id) { const s = $(id); s.hidden = false; return s; }
  closeSheet(s) { if (typeof s === 'string') s = $(s); if (s && !s.hidden) { s.hidden = true; s.dispatchEvent(new Event('closed')); } }
  showTitle(on) { $('title').classList.toggle('off', !on); }

  /* 게임 중의 물음. buttons: [{ id, label, sub, cls, stay }]. stay인 단추는 눌러도 물음이 남는다. ms가 30초 안쪽이면 남은 시간을 보인다
     고른 단추의 id로 풀리는 약속을 돌려준다 */
  ask({ title, text, buttons, ms, onStay }) {
    $('ask-title').textContent = title; $('ask-text').textContent = text;
    const box = $('ask-buttons'), time = $('ask-time'), end = performance.now() + ms;
    box.innerHTML = ''; clearInterval(this.askT); time.hidden = !(ms <= 30000);
    const tick = () => { time.textContent = `남은 시간 ${Math.max(0, Math.ceil((end - performance.now()) / 1000))}초`; };
    if (!time.hidden) { tick(); this.askT = setInterval(tick, 200); }
    return new Promise(res => {
      for (const b of buttons) {
        const btn = el('button', b.cls || 'plain', b.cls === 'big' ? `<b>${b.label}</b>${b.sub ? `<small>${b.sub}</small>` : ''}` : b.label); btn.type = 'button';
        btn.addEventListener('click', () => { this.onSound('click'); if (b.stay) { onStay(b.id); return; } this.closeAsk(); res(b.id); });
        box.appendChild(btn);
      }
      $('toast').classList.remove('on'); this.openSheet('sheet-ask'); box.firstElementChild.focus({ preventScroll: true });
    });
  }
  closeAsk() { clearInterval(this.askT); this.closeSheet('sheet-ask'); }
}
