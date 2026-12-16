/* 화면 위의 글자와 단추: 이름표, 말풍선, 행동 단추, 알림, 덧창 */
import { fmt } from './util.js';
import { rankOf, suitOf, SUIT_CHAR, rankStr, isRed, cardStr } from './rules.js';

const $ = id => document.getElementById(id);
const esc = t => String(t ?? '').replace(/[&<>"']/g, c => `&#${c.charCodeAt(0)};`); // 닉네임은 남이 적은 글이다
const el = (tag, cls, html) => { const e = document.createElement(tag); if (cls) e.className = cls; if (html != null) e.innerHTML = html; return e; };

export const mini = (id, cls = '') => `<span class="mini${isRed(id) ? ' r' : ''}${cls ? ' ' + cls : ''}">${SUIT_CHAR[suitOf(id)]}${rankStr(rankOf(id))}</span>`;

const ACT_LABEL = { die: '다이', check: '체크', call: '콜', bbing: '삥', ddadang: '따당', quarter: '쿼터', half: '하프', full: '풀' };
const ACT_KEY = { die: 'd', check: 'c', call: 'c', bbing: 'b', ddadang: 't', quarter: 'q', half: 'h', full: 'f' };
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
  /* 함께하는 방: 그 자리에 누가 앉았는지. x = { name, human, away, next } */
  setWho(seat, x) {
    const p = this.plates.get(seat); if (!p) return;
    p.name = x.name; p.root.classList.toggle('human', x.human); p.root.classList.toggle('away', x.human && x.away);
    this._name(p); p.w = 0;
  }
  /* 고르는 시간이 줄어드는 막대. ms가 0이면 치운다 */
  setClock(seat, ms) {
    const box = seat === 0 ? $('my-clock') : this.plates.get(seat)?.tm; if (!box) return;
    const bar = box.firstElementChild;
    box.classList.toggle('on', ms > 0); bar.style.animation = 'none';
    if (!(ms > 0)) return;
    void bar.offsetWidth;
    bar.style.setProperty('--from', Math.min(1, ms / 20000));
    bar.style.animation = `drain ${Math.round(ms)}ms linear both, hurry .5s ${Math.round(Math.max(0, ms - 5000))}ms both`;
  }
  stopClocks() { this.setClock(0, 0); for (const s of this.plates.keys()) this.setClock(s, 0); }
  /* 위쪽 오른편: 방이면 초대 단추와 함께하는 사람 수, 아니면 목표 */
  setRoom(n) { $('goal').hidden = n != null; $('btn-invite').hidden = n == null; if (n != null) $('invite-count').textContent = n > 1 ? `${n}명이 함께하는 중` : '나 혼자 있습니다'; }
  /* 알림표: 방금 한 행동. hold가 0이면 지울 때까지 남는다 */
  badge(seat, text, cls = '', hold = 2.2) {
    const p = this.plates.get(seat); if (!p) return;
    clearTimeout(p.badgeT);
    if (!text) { p.badge.classList.remove('on'); return; }
    p.badge.textContent = text; p.badge.className = 'sbadge on ' + cls;
    if (hold > 0) p.badgeT = setTimeout(() => p.badge.classList.remove('on'), hold * 1000);
  }
  clearBadges() { for (const p of this.plates.values()) { clearTimeout(p.badgeT); p.badge.classList.remove('on'); } }
  /* 이름표는 머리 위에 놓는다 (x, y는 이름표 아랫변의 가운데). 화면 밖으로 나가지 않게 붙든다 */
  placePlate(seat, x, y, show = true, high = false) {
    const p = this.plates.get(seat); if (!p || p.me) return;
    if (!p.w) { p.w = p.root.offsetWidth || 110; p.h = p.root.offsetHeight || 60; }
    if (x < p.w * 0.2 || x > innerWidth - p.w * 0.2) show = false; // 화면 밖에 앉은 사람의 이름표는 숨긴다
    x = Math.max(p.w / 2 + 4, Math.min(innerWidth - p.w / 2 - 4, x)); if (high) y -= p.h + 5; y = Math.max((high ? 58 : 64) + p.h, y);
    p.root.style.transform = `translate(${Math.round(x)}px, ${Math.round(y)}px) translate(-50%, -100%)`;
    p.root.style.visibility = show ? '' : 'hidden';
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
  showHud(on) { $('hud-top').hidden = !on; $('hud-bottom').hidden = !on; $('pot').hidden = !on; if (!on) { this.prompt(null); this.clearActions(); } }
  setWhere(a, b) { $('where-table').textContent = a; $('where-sub').textContent = b; }
  setGoal(cur, goal) { $('goal-bar').firstElementChild.style.width = Math.max(0, Math.min(100, (cur / goal) * 100)) + '%'; $('goal-text').textContent = `목표 ${fmt(goal)}까지 ${fmt(Math.max(0, goal - cur))}`; }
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
    this.cardsKey = key; box.classList.toggle('pick', pick); box.innerHTML = '';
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
  prompt(text) { const p = $('prompt'); p.hidden = !text; if (text) p.textContent = text; }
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
  anySheet() { return [...document.querySelectorAll('.sheet')].some(s => !s.hidden); }
  showTitle(on) { $('title').classList.toggle('off', !on); }

  tables(title, rows, onPick) {
    $('tables-title').textContent = title;
    const ol = $('table-list'); ol.innerHTML = '';
    rows.forEach((r, i) => {
      const li = el('li', r.locked ? 'locked' : r.done ? 'done' : '');
      li.innerHTML = `<span class="no">${i + 1}</span><span class="t">${r.name}<small>기본 판돈 ${fmt(r.ante)}</small></span><span class="who">${r.who}</span>`;
      const b = el('button', '', r.locked ? '잠김' : r.done ? '다시' : '입장'); b.type = 'button'; b.disabled = r.locked;
      b.addEventListener('click', () => { this.onSound('click'); onPick(i); });
      li.appendChild(b); ol.appendChild(li);
    });
    this.openSheet('sheet-tables');
  }

  result({ eyebrow, title, text, stats, next, again }) {
    $('result-eyebrow').textContent = eyebrow; $('result-title').textContent = title; $('result-text').textContent = text;
    $('result-stats').innerHTML = stats.map(([k, v]) => `<div><dt>${k}</dt><dd>${v}</dd></div>`).join('');
    const nb = $('result-next'), ab = $('result-again');
    nb.hidden = !next; if (next) nb.innerHTML = `<b>${next}</b>`;
    ab.hidden = !again; if (again) ab.textContent = again;
    this.openSheet('sheet-result');
    return new Promise(res => {
      const done = v => { nb.onclick = ab.onclick = $('result-quit').onclick = null; this.closeSheet('sheet-result'); this.onSound('click'); res(v); };
      nb.onclick = () => done('next'); ab.onclick = () => done('again'); $('result-quit').onclick = () => done('quit');
    });
  }
}
