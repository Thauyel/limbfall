// Every menu. One screen is visible at a time; arrow keys, Enter and Esc work everywhere, and so does the mouse.
import { FIGHTERS, ITEMS, ROUND } from '../sim/config.js';
import { dollSvg } from './doll.js';
import { bodyOf, pips } from '../hud.js';
import { accuracy, favourite } from './stats.js';

// Blood along the cut through the title, running down the lower half. It is a text background, so it only shows on the letters.
const RUN = [[30, 16, 34], [118, 12, 58], [262, 14, 30], [330, 11, 66], [402, 18, 40], [498, 12, 52], [640, 16, 74], [742, 12, 34], [905, 15, 62]], cutY = x => 122 - x * .0417;
const BLOOD = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1000 200" preserveAspectRatio="none"><path fill="#fff" d="M0 0H1000V200H0z"/><path fill="#b8141c" d="M0 ${cutY(0) - 9}L1000 ${cutY(1000) - 9}V${cutY(1000) + 5}${[...RUN].reverse().map(([x, w, l]) => { const y = cutY(x), r = w / 2; return `L${x + w} ${y + 5}Q${x + r + 1} ${y + 8} ${x + r} ${y + l * .5}V${y + l}a${r} ${r} 0 0 1 ${-w} 0V${y + l * .5}Q${x - r - 1} ${y + 8} ${x - w} ${y + 6}`; }).join('')}L0 ${cutY(0) + 6}z"/></svg>`;
document.documentElement.style.setProperty('--blood', `url("data:image/svg+xml,${encodeURIComponent(BLOOD)}")`);
const LOGO = `<h1 class="logo" aria-label="Limbfall"><span class="top" aria-hidden="true">LIMBFALL</span><span class="low" aria-hidden="true">LIMBFALL</span></h1>`;
const RIVALS = { blue: 'Keeps a distance. Wants guns and high ground.', green: 'Charges in with melee weapons.', pink: 'Steals drops, lays traps, finishes the wounded.' };
const btn = (act, label, cls = '') => `<button class="btn ${cls}" data-act="${act}">${label}</button>`;
const seg = (name, label, options, note = '') => `<fieldset><legend>${label}</legend><div class="seg">${options.map(([v, t]) => `<label><input type="radio" name="${name}" value="${v}"><span>${t}</span></label>`).join('')}</div>${note}</fieldset>`;
const range = (name, label) => `<label class="label" for="r-${name}">${label}</label><div class="range"><input type="range" id="r-${name}" name="${name}" min="0" max="1" step=".05"><output></output></div>`;
const GORE = [[0, 'Off'], [1, 'Less'], [2, 'Full']], row = (label, html) => `<span class="label">${label}</span>${html.replace(/<legend>.*?<\/legend>/, `<legend hidden>${label}</legend>`).replace('<fieldset>', `<fieldset aria-label="${label}">`)}`;
const body = (label, text, states, torso) => `<div class="you">${dollSvg(states, torso)}<b>${label}</b>${text}</div>`;

const PAGES = {
  title: `${LOGO}<p class="lead">You against three AI fighters. Weapons fall from the sky. What gets shot off stays off.</p><nav class="menu">${btn('setup', 'Play', 'main')}${btn('howto', 'How to play')}${btn('settings', 'Settings')}</nav><p class="note keys-note"><kbd>F11</kbd> full screen <kbd>M</kbd> sound on or off</p>`,
  setup: `<h2>New match</h2><fieldset><legend>Rivals</legend><div class="pick">${Object.entries(RIVALS).map(([id, t]) => `<label class="${id}"><input type="checkbox" name="rivals" value="${id}"><span>${dollSvg()}<b>${FIGHTERS[id].name}</b><em>${t}</em></span></label>`).join('')}</div></fieldset>
    ${seg('difficulty', 'Difficulty', [['easy', 'Easy'], ['normal', 'Normal'], ['hard', 'Hard']], '<p class="note" data-note></p>')}${seg('gore', 'Gore', GORE)}<div class="row" style="margin-top:.6rem">${btn('start', 'Start match', 'main')}${btn('back', 'Back')}</div>`,
  settings: `<h2>Settings</h2><div class="grid">${range('master', 'Master volume')}${range('music', 'Music')}${range('effects', 'Effects')}${row('Gore', seg('gore', '', GORE))}${range('shake', 'Screen shake')}${range('flashes', 'Flashes')}${row('Graphics', seg('quality', '', [['auto', 'Auto'], ['low', 'Low'], ['medium', 'Medium'], ['high', 'High']]))}</div><div class="row">${btn('back', 'Done', 'main')}${btn('full', 'Full screen')}${btn('reset', 'Reset all')}</div>`,
  howto: `<h2>How to play</h2><div class="howto"><div><h3>Controls</h3><dl class="keys">${[['A</kbd> <kbd>D', 'Run'], ['Space', 'Jump, or kick off a wall'], ['S', 'Drop through thin platforms'], ['Mouse', 'Aim'], ['Left button', 'Attack'], ['Right button', 'Throw what you hold'], ['E', 'Pick up or swap'], ['Q', 'Use your utility'], ['F', 'Kick, or headbutt without legs'], ['Esc', 'Pause'], ['M', 'Sound on or off']].map(([k, t]) => `<dt><kbd>${k}</kbd></dt><dd>${t}</dd>`).join('')}</dl></div>
    <div><h3>Lose a part and you lose what it did</h3><div class="states">${body('Wounded', 'weaker', { armR1: 'wounded', armR2: 'wounded' })}${body('Broken', 'useless', { armR1: 'broken', armR2: 'broken' })}${body('Gone', 'for good', { armR1: 'gone', armR2: 'gone' })}${body('Body', 'empty is dead', {}, .35)}</div>
    <div class="shapes"><svg viewBox="0 0 24 24" stroke="#fff"><circle cx="12" cy="12" r="10"/></svg>Ranged weapon<svg viewBox="0 0 24 24" stroke="#8fe3f5"><path d="M12 1.5L22.5 12 12 22.5 1.5 12z"/></svg>Melee weapon<svg viewBox="0 0 24 24" stroke="#8fe8ad"><path d="M8.5 2h7v6.5H22v7h-6.5V22h-7v-6.5H2v-7h6.5z"/></svg>Utility, used with Q</div></div></div>
    <p class="note" style="margin-top:1.6rem">The last one alive wins the round. ${ROUND.wins} rounds win the match. Nothing reloads. After ${ROUND.bleedFrom} seconds everyone bleeds.</p><div class="row">${btn('back', 'Got it', 'main')}</div>`,
  pause: `<h2>Paused</h2><nav class="menu">${btn('resume', 'Resume', 'main')}${btn('settings', 'Settings')}${btn('howto', 'How to play')}${btn('restart', 'Restart match')}${btn('quit', 'Leave match')}</nav>`,
  result: `<div data-body></div><div class="row">${btn('again', 'Play again', 'main')}${btn('setup', 'Change match')}${btn('quit', 'Main menu')}</div>`,
};
const WIDE = ['howto', 'result'];

export function createScreens(root, settings, { act, change, sound }) {
  const boot = root.querySelector('[data-screen=boot]');
  boot.innerHTML = `${LOGO}<div class="you" data-boot></div><p role="status">Loading</p>`;
  const els = { boot };
  for (const [name, html] of Object.entries(PAGES)) { const el = document.createElement('section'); el.className = `screen ${WIDE.includes(name) ? 'wide' : ''}`; el.dataset.screen = name; el.hidden = true; el.innerHTML = html; root.append(el); els[name] = el; }
  const gpu = document.createElement('aside'); gpu.className = 'gpu'; gpu.hidden = true; els.title.append(gpu);
  const toast = document.createElement('p'); toast.className = 'toast pill'; toast.setAttribute('role', 'status'); toast.hidden = true; root.append(toast); let toastOff = 0;
  document.addEventListener('fullscreenchange', () => { els.settings.querySelector('[data-act=full]').textContent = document.fullscreenElement ? 'Leave full screen' : 'Full screen'; });
  let now = 'boot', stack = [];

  const fill = el => el.querySelectorAll('input').forEach(i => {
    const v = settings[i.name];
    if (i.type === 'range') { i.value = v; i.style.setProperty('--v', v * 100 + '%'); i.nextElementSibling.textContent = i.name === 'master' && settings.muted ? 'Muted' : `${Math.round(v * 100)}%`; }
    else i.checked = Array.isArray(v) ? v.includes(i.value) : String(v) === i.value;
    const note = i.name === 'difficulty' && el.querySelector('[data-note]'), text = { easy: 'Slow to react and poor shots.', normal: 'Quick enough, with decent aim.', hard: 'Fast, and most of their shots land.' }[settings.difficulty];
    if (note) note.textContent = `${text} Rivals never get extra health or damage.`;
  });
  const focusables = () => [...els[now].querySelectorAll('button,input')].filter(e => e.offsetParent && (e.type !== 'radio' || e.checked));
  function show(name, { back = false } = {}) {
    if (els[now]) els[now].hidden = true;
    if (!back && ['settings', 'howto', 'setup'].includes(name)) stack.push(now); else if (!back) stack = [];
    now = name; const el = els[name]; if (!el) return;
    fill(el); el.hidden = false; (el.querySelector('.main') ?? el.querySelector('button'))?.focus({ preventScroll: true }); el.scrollTop = 0;
    el.animate([{ opacity: 0 }, {}], 140);
  }
  const goBack = () => show(stack.pop() ?? 'title', { back: true });

  root.addEventListener('click', e => {
    const a = e.target.closest('[data-act]')?.dataset.act; if (!a) return;
    sound('click');
    if (a === 'back') goBack(); else if (PAGES[a]) show(a); else act(a);
  });
  root.addEventListener('input', e => {
    const i = e.target, v = i.type === 'checkbox' ? [...els[now].querySelectorAll(`[name=${i.name}]:checked`)].map(c => c.value) : i.type === 'range' || i.name === 'gore' ? +i.value : i.value;
    if (i.name === 'rivals' && !v.length) { i.checked = true; return; } // someone has to fight you
    settings[i.name] = v; fill(els[now]); change(i.name); if (i.type !== 'range') sound('click');
  });
  root.addEventListener('mouseover', e => { const t = e.target.closest('button,label'); if (t && !t.contains(e.relatedTarget)) sound('hover'); });
  addEventListener('keydown', e => {
    if (!els[now] || now === 'boot') return;
    if (e.code === 'Escape') { e.stopImmediatePropagation(); if (stack.length) { sound('click'); goBack(); } else if (now === 'pause') act('resume'); return; }
    const i = document.activeElement, dir = { ArrowUp: -1, ArrowLeft: -1, ArrowDown: 1, ArrowRight: 1 }[e.code], sideways = /Left|Right/.test(e.code);
    if (e.code === 'Enter' && i.type === 'checkbox') return i.click();
    if (!dir || sideways && ['radio', 'range'].includes(i.type)) return; // these use left and right themselves
    e.preventDefault();
    // Sideways stays in the row. Up and down take the nearest row, and in it the closest thing.
    const at = o => o.getBoundingClientRect(), from = at(i), far = o => sideways ? (at(o).left - from.left) * dir : (at(o).top - from.top) * dir, off = o => Math.abs(sideways ? at(o).top - from.top : at(o).left - from.left);
    const list = focusables(), next = i === document.body ? list[0] : list.filter(o => far(o) > 8 && (!sideways || off(o) < 8)).sort((a, b) => far(a) - far(b) || off(a) - off(b))[0];
    if (next) { next.focus(); sound('hover'); }
  });

  return { show, refresh() { if (els[now]) fill(els[now]); },
    toast(html) { toast.innerHTML = html; toast.hidden = false; clearTimeout(toastOff); toastOff = setTimeout(() => { toast.hidden = true; }, 1800); },
    get now() { return now; }, hide() { if (els[now]) els[now].hidden = true; now = null; stack = []; document.activeElement?.blur(); },
    /** k 0 to 1: the figure grows a limb for every tenth. */
    progress(k, label) {
      const order = ['legL2', 'legR2', 'legL1', 'legR1', 'torso', 'armL1', 'armR1', 'armL2', 'armR2', 'head'], n = Math.floor(k * 10 + .001);
      if (boot.dataset.n !== String(n)) { boot.dataset.n = n; boot.querySelector('[data-boot]').innerHTML = dollSvg(Object.fromEntries(order.slice(n).map(p => [p, 'gone'])), n > 4 ? 1 : 0); }
      boot.querySelector('p').textContent = `${label} ${Math.round(k * 100)}%`;
    },
    fail(title, text) { show('boot'); els.boot.hidden = false; boot.innerHTML = `<h2>${title}</h2><p></p><div class="row"><button class="btn main" onclick="location.reload()">Load again</button></div>`; boot.querySelector('p').textContent = text; boot.querySelector('button').focus(); },
    gpuNotice(name, dismiss) {
      gpu.innerHTML = `<h3>Running on the slow graphics chip</h3>It uses <span></span>. If this PC has a second, faster graphics card:<ol><li>Open Windows Settings, System, Display, Graphics.</li><li>Choose your browser, set it to High performance, then restart the browser.</li></ol><button class="btn">Don’t show again</button>`;
      gpu.querySelector('span').textContent = name; gpu.hidden = false; gpu.querySelector('button').onclick = () => { gpu.hidden = true; dismiss(); els.title.querySelector('.main').focus(); };
    },
    result(match, rows) {
      const w = match.wins.indexOf(Math.max(...match.wins)), id = match.fighters[w], order = match.fighters.map((_, i) => i).sort((a, b) => match.wins[b] - match.wins[a] || rows[b].kills - rows[a].kills);
      els.result.querySelector('[data-body]').innerHTML = `<h2 class="${id}"><span style="color:color-mix(in srgb,var(--c) 85%,#fff)">${w === match.human ? 'You win the match' : `${FIGHTERS[id].name} wins the match`}</span></h2><table><thead><tr><th>Fighter</th><th>Rounds</th><th>Kills</th><th>Limbs taken</th><th>Limbs lost</th><th>Accuracy</th><th>Favourite weapon</th></tr></thead><tbody>${order.map(i => { const r = rows[i], f = match.fighters[i]; return `<tr class="${f}"><td><b>${match.sim ? bodyOf(match.sim.fighters[i]) : dollSvg()}${FIGHTERS[f].name}</b></td><td>${pips(match.wins[i])}</td><td>${r.kills}</td><td>${r.taken}</td><td>${r.lost}</td><td>${accuracy(r)}</td><td>${ITEMS[favourite(r)]?.name ?? { kick: 'Kicks', headbutt: 'Headbutts' }[favourite(r)] ?? 'None'}</td></tr>`; }).join('')}</tbody></table>`;
      show('result');
    } };
}
