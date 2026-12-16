/* 버릇과 반응: 패가 얼굴, 몸짓, 말에 어떻게 새어 나오는지 정한다.
   혼자 할 때는 화면이, 함께할 때는 방 서버가 부른다. 서버는 속마음(mind) 대신 여기서 정한 겉모습만 보낸다.
   몸짓 한 가지 = { m: 표정, k: 세기, t: 초 } | { g: 손짓, o: 설정 } | { l: 눈길, t: 초 } */
import { CAST } from './cast.js';
import { LINES } from './lines.js';
import { rand, chance, clamp } from './util.js';

/* feeling = strong | medium | weak | bluff */
export const feelingOf = mind => (mind.bluff ? 'bluff' : mind.strength);

/* 고민하는 동안 드러나는 버릇 */
export function tellFor(id, feeling) {
  const out = [];
  switch (id) {
    case 'eunha': if (feeling === 'strong' ? chance(0.7) : chance(0.04)) return [{ m: 'smug', k: 0.8, t: 1.6 }]; break;
    case 'han': if (feeling === 'strong' ? chance(0.75) : chance(0.06)) return [{ g: 'touchFace', o: { x: -0.05, y: 0.66, hold: 0.9 } }, { m: 'thinking', k: 0.4, t: 1.2 }]; break;
    case 'jay':
      if (feeling === 'bluff' ? chance(0.8) : chance(0.08)) return [{ l: 'away', t: 2.6 }, { m: 'poker', k: 0.5, t: 2 }];
      if (feeling === 'strong') out.push({ l: 'player', t: 2.5 });
      break;
    case 'sodam': return [{ m: { strong: 'excited', medium: 'thinking', weak: 'worried', bluff: 'nervous' }[feeling], k: 0.95, t: 2.4 }];
    case 'seo': if (feeling === 'strong' ? chance(0.5) : chance(0.05)) return [{ m: 'suspicious', k: 0.4, t: 1.4 }]; break;
    default: break; // 백 사장은 말로 드러난다
  }
  if (Math.random() > CAST[id].play.face) out.push({ m: { strong: 'confident', medium: 'thinking', weak: 'worried', bluff: 'tense' }[feeling], k: 0.55, t: 1.5 });
  else out.push({ m: chance(0.6) ? 'poker' : 'thinking', k: 0.6, t: 1.5 });
  return out;
}

/* 새 카드를 받았을 때의 반응. d = 승산이 달라진 정도 */
export function cardReaction(id, d) {
  if (Math.abs(d) < 0.22) return null;
  const steps = [{ l: 'cards', t: 0.8 }];
  if (Math.random() <= CAST[id].play.face * 0.9) { steps.push({ m: 'poker', k: 0.5, t: 1.2 }); return { steps, say: null }; }
  const k = clamp(Math.abs(d) * 1.2, 0.35, 1);
  steps.push({ m: d > 0 ? (id === 'sodam' ? 'excited' : 'happy') : id === 'jay' || id === 'baek' ? 'annoyed' : 'worried', k: k * (id === 'seo' ? 0.4 : 0.8), t: 1.4 });
  return { steps, say: Math.abs(d) > 0.5 && chance(0.4) ? (d > 0 ? 'good' : 'bad') : null };
}

/* 고민하는 시간(초) */
export function thinkTime(d) {
  const big = d.plan === 'half' || d.plan === 'full' || d.toCall > d.pot * 0.3;
  return rand(0.5, 0.95) + (big ? rand(0.45, 0.95) : 0);
}

/* 돈을 걸면서 하는 말. 말하지 않으면 null */
export function actKey(id, d, mind = {}) {
  const raise = d.raised;
  let key = d.allIn ? 'allin' : d.kind, p = raise ? 0.9 : d.kind === 'call' ? 0.6 : 0.4;
  if (id === 'baek' && raise) { if (mind.bluff ? chance(0.78) : chance(0.12)) { key = 'bluff'; p = 1; } }
  else if (mind.bluff && raise && chance(0.3) && LINES[id].bluff.length) { key = 'bluff'; p = 1; }
  else if (mind.strength === 'strong' && raise && chance(0.2)) key = 'strong';
  return chance(p) ? key : null;
}

