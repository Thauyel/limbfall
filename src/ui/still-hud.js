// The display for the still pictures in lookdev.html. The live one is src/hud.js.
import { ROSTER } from '../fighter.js';
import { dollSvg, DROP } from './doll.js';
const hex = c => '#' + c.toString(16).padStart(6, '0'), NAMES = { w: 'wounded', b: 'broken', x: 'gone' };
const states = s => Object.fromEntries(Object.entries(s).filter(([k, v]) => NAMES[v]).flatMap(([k, v]) => k === 'head' || /\d$/.test(k) ? [[k, NAMES[v]]] : [[k + 1, NAMES[v]], [k + 2, NAMES[v]]]));

export function hud({ map, round, feed, state, held, wins }, me, cross) {
  const card = ([id, r], i) => `<div class="card ${id} ${state[id]?.dead ? 'dead' : ''}" style="--c:${hex(r.color)}">${dollSvg(states(state[id] ?? {}), state[id]?.torso)}<div><b>${r.name}${state[id]?.bleed ? `<span class="bleed">${DROP.repeat(state[id].bleed)}</span>` : ''}</b><span class="pips">${[0, 1, 2, 3, 4].map(n => `<i class="${n < wins[i] ? 'on' : ''}"></i>`).join('')}</span>${id === 'you' ? `<p><strong>${held[0]}</strong> ${held[1]}</p><p><kbd>Q</kbd> ${held[2]}</p>` : ''}</div></div>`;
  const [you, ...rivals] = Object.entries(ROSTER).map(card);
  document.querySelector('#hud').innerHTML = `<div class="strip">${you}<div class="mid"><div class="feed">${feed.map(([a, w, v]) => `<p>${a} <span>${w}</span> <em>${v}</em></p>`).join('')}</div><small>${map}, round ${round}</small></div><div class="rivals">${rivals.join('')}</div></div>
  <div class="me" style="left:${me[0]}%;top:${me[1]}%">YOU<svg viewBox="0 0 20 12"><path d="M1 1h18l-9 10z" fill="#f2a414" stroke="#0b0d12" stroke-width="1.5"/></svg></div>
  <svg class="cross" style="left:${cross[0]}%;top:${cross[1]}%" viewBox="-20 -20 40 40"><g fill="none" stroke="#0b0d12" stroke-width="5"><circle r="11"/><path d="M0-19V-7M0 7V19M-19 0H-7M7 0H19"/></g><g fill="none" stroke="#fff" stroke-width="2.4"><circle r="11"/><path d="M0-19V-7M0 7V19M-19 0H-7M7 0H19"/></g></svg>`;
}
