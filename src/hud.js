// The live display. The strip sits at the bottom, because the sky is where drops arrive. The DOM is touched only when a value changes.
import { FIGHTERS, ITEMS, ROUND, PARTS } from './sim/config.js';
import { ARENAS } from './sim/arenas.js';
import { canHold } from './sim/combat.js';
import { dollSvg, partSvg, DROP, TORSO_H } from './ui/doll.js';

const TIPS = { locker: 'Keep out of the rollers.', roofs: 'Wet and slippery. The beam swings.', train: 'When the signal flashes, get off the high ground.', sawmill: 'The blade takes whatever touches it.', orbit: 'Low gravity. The torn hull pulls you in.' };
const LIMB = { head: 'head', torso: 'body', armR1: 'right arm', armR2: 'right forearm', armL1: 'left arm', armL2: 'left forearm', legR1: 'right leg', legR2: 'right shin', legL1: 'left leg', legL2: 'left shin' };
const ENDS = { rollerL: 'went into the rollers', rollerR: 'went into the rollers', blade: 'met the saw blade', signal: 'met the signal', pit: 'fell', fall: 'landed badly', bleed: 'bled out', blast: 'blew up' };
const HELP = [ // one line at a time in round one, until it is done or has been up for 9 seconds
  ['<kbd>A</kbd> <kbd>D</kbd> run, <kbd>Space</kbd> jumps', (s, me) => s.did.jump && Math.abs(me.vx) > 2],
  ['Weapons land where the beams point. <kbd>E</kbd> picks up', (s, me) => me.weapon],
  ['Aim with the mouse, hold the left button to attack', s => s.did.shot || s.did.swing],
  ['Right button throws your weapon, <kbd>F</kbd> kicks', s => s.did.throw || s.did.kick],
  ['<kbd>S</kbd> drops through thin platforms', (s, me, input) => input?.down],
  ['Crosses are utilities. <kbd>Q</kbd> uses yours', s => s.usedUtility],
];
/** Calls apply only when the value is new. */
const live = apply => { let old; return v => { if (v !== old) apply(old = v); }; };
const make = html => { const t = document.createElement('template'); t.innerHTML = html; return t.content.firstElementChild; };
const place = el => { const show = live(on => { el.hidden = !on; }), move = live(t => { el.style.transform = t; }); return (on, x = 0, y = 0) => { show(!!on); if (on) move(`translate3d(${x.toFixed(1)}px,${y.toFixed(1)}px,0)`); }; };
export const pips = n => `<span class="pips">${Array.from({ length: ROUND.wins }, (_, i) => `<i class="${i < n ? 'on' : ''}"></i>`).join('')}</span>`;
const states = f => Object.fromEntries(PARTS.map(p => [p, f.parts[p].state]));
export const bodyOf = f => dollSvg(states(f), Math.max(0, f.parts.torso.hp / f.parts.torso.max));

export function heldText(w) {
  if (!w) return ['Empty hands', 'click to kick', ''];
  const def = ITEMS[w.id], low = w.ammo <= w.max * .25 ? 'low' : '';
  if (w.ammo <= 0) return [def.name, 'empty, click to throw', 'low'];
  return [def.name, w.id === 'chainsaw' ? `fuel ${Math.ceil(w.ammo / w.max * 100)}%` : def.cls === 'melee' ? `${w.ammo} hit${w.ammo > 1 ? 's' : ''} left` : `${w.ammo} / ${w.max}`, low];
}
export function utilityText(u) {
  if (!u) return 'No utility';
  const def = ITEMS[u.id];
  return def.name + (def.fuel ? ` ${Math.ceil(u.left / def.fuel * 100)}%` : def.blocks ? ` ${Math.ceil(u.left / def.blocks * 100)}%` : def.uses > 1 ? ` ${u.left} left` : '');
}

function createCard(id) {
  const you = id === 'you', el = make(`<div class="card ${id}">${dollSvg()}<div><b>${FIGHTERS[id].name}<span class="bleed"></span><span class="out">OUT</span></b>${pips(0)}${you ? '<p class="held"><strong></strong> <span></span></p><p class="util"><kbd>Q</kbd> <span></span></p>' : ''}</div></div>`);
  const $ = s => el.querySelector(s), n = $('.doll').dataset.n, group = p => $(`[data-p=${p}]`), blinkAt = {};
  const limbs = PARTS.filter(p => p !== 'torso').map(p => [p, live(state => { group(p).innerHTML = partSvg(n, p, state); })]);
  const torso = live(k => { $('.gauge').style.transform = `translateY(${TORSO_H * (1 - k)}px)`; }), wins = live(w => { $('.pips').outerHTML = pips(w); });
  const bleeding = live(k => { $('.bleed').innerHTML = DROP.repeat(k); }), dead = live(d => el.classList.toggle('dead', d));
  const held = you && live(t => { const [name, more, low] = t.split('|'); $('.held strong').textContent = name; $('.held span').textContent = more; $('.held').className = `held ${low} ${name === 'Empty hands' ? 'none' : ''}`; });
  const util = you && live(t => { $('.util span').textContent = t; $('.util').classList.toggle('none', t === 'No utility'); });
  return { el,
    update(f, w) {
      for (const [p, set] of limbs) set(f.parts[p].state);
      torso(f.alive ? Math.max(0, Math.ceil(f.parts.torso.hp / f.parts.torso.max * 40) / 40) : 0); wins(w); bleeding(f.alive ? f.bleeding : 0); dead(!f.alive);
      if (you) { held(heldText(f.weapon).join('|')); util(utilityText(f.utility)); }
    },
    blink(p, now) { if (now - (blinkAt[p] ?? -1) < .12) return; blinkAt[p] = now; group(p).animate([{ opacity: .1 }, { opacity: 1 }], 200); } };
}

const TICK = [0, 90, 180, 270].map(r => `<g style="transform:rotate(${r}deg) translateY(calc(var(--g)*-1px))"><path class="o" d="M0-8V4"/><path d="M0-8V4"/></g>`).join('');
const CROSS = `<svg><g class="scale" style="--g:11"><g fill="none" stroke="#fff" stroke-width="2.4"><g class="ticks">${TICK}</g><circle class="o ring" r="11"/><circle class="ring" r="11" stroke-opacity=".35"/><circle class="ring arc" r="11" pathLength="1" stroke-dasharray="1 1" transform="rotate(-90)"/><circle class="dot" r="1.6" fill="#fff" stroke="none"/></g>
  <g class="mark" fill="none" stroke-linecap="round" opacity="0"><path class="o" d="M-15-15l7 7M15-15l-7 7M-15 15l7-7M15 15l-7-7"/><path class="in" d="M-15-15l7 7M15-15l-7 7M-15 15l7-7M15 15l-7-7"/></g></g></svg>`;

export function createHud(root) {
  root.innerHTML = `<div class="woozy" hidden></div><div class="faint"></div>
    <div class="strip"><div class="mine"></div><div class="mid"><div class="help pill" hidden></div><div class="feed"></div><div class="where pill"></div></div><div class="rivals"></div></div>
    <div class="at hurt" hidden>${'<svg viewBox="-50 -50 100 100"><path d="M39-16A42 42 0 0 1 39 16L46 21A50 50 0 0 0 46-21Z" fill="#e01818" stroke="#0b0d12" stroke-opacity=".5"/></svg>'.repeat(4)}</div>
    <div class="at me you" hidden><div>YOU<span class="bleed"></span><svg viewBox="0 0 20 12"><path d="M1 1h18l-9 10z" fill="#f2a414" stroke="#0b0d12" stroke-width="1.5"/></svg></div></div>
    <div class="at prompt" hidden><div class="pill"></div></div><div class="arrows"></div>
    <div class="at signal" hidden><div>Signal coming, get down</div></div>
    <div class="tops"><div class="skip pill" hidden><b>You are out</b>Hold <kbd>Space</kbd> to skip<i></i></div><div class="notice pill" hidden></div></div>
    <div class="at cross" hidden>${CROSS}</div><div class="banner" hidden></div><div class="wipe"></div>`;
  const $ = s => root.querySelector(s), html = el => live(t => { el.innerHTML = t; }), show = el => live(on => { el.hidden = !on; });
  const at = { me: place($('.me')), cross: place($('.cross')), prompt: place($('.prompt')), hurt: place($('.hurt')), woozy: place($('.woozy')), signal: place($('.signal')) };
  const text = { prompt: html($('.prompt>div')), help: html($('.help')), where: html($('.where')), notice: html($('.notice')) }, on = { help: show($('.help')), notice: show($('.notice')), skip: show($('.skip')), banner: show($('.banner')) };
  const cross = { rings: root.querySelectorAll('.ring'), arc: $('.arc'), ticks: $('.ticks'), dot: $('.dot'), scale: $('.scale'), mark: $('.mark') };
  const spread = live(r => { cross.rings.forEach(c => c.setAttribute('r', r)); cross.scale.style.setProperty('--g', r); }), arc = live(k => cross.arc.setAttribute('stroke-dashoffset', 1 - k)), gun = live(g => { cross.ticks.style.display = g ? '' : 'none'; cross.dot.style.display = g ? 'none' : ''; });
  const faint = live(k => { $('.faint').className = `faint ${k}`; }), drops = live(n => { $('.me .bleed').innerHTML = DROP.repeat(n); }), covers = [], isLow = live(l => root.classList.toggle('low', l));
  const skipBar = live(k => { $('.skip i').style.transform = `scaleX(${k})`; }), signalSide = live(left => $('.signal').classList.toggle('left', left));
  const hurts = [...root.querySelectorAll('.hurt svg')];
  let cast, cards = [], arrows = [], lines = [], sim, me = 0, prev = [], cur = [], W = innerWidth, H = innerHeight, rem = 16, spots = [], cx = W / 2, cy = H / 2, hurtNo = 0, noticeLeft = 0, help = null, lastItem = [], helpDone = false, shutNow = false;

  const name = i => `<b class="${sim.fighters[i].id}">${sim.fighters[i].name ?? FIGHTERS[sim.fighters[i].id].name}</b>`;
  const whose = i => i === me ? '<b class="you">YOUR</b>' : `${name(i)}’s`;
  const tool = id => { const n = ITEMS[id]?.name ?? { kick: 'kick', headbutt: 'headbutt' }[id] ?? ''; return /^[A-Z]{2}/.test(n) ? n : n.toLowerCase(); };
  function say(t, kill) { const el = make(`<p class="pill ${kill ? 'kill' : ''}">${t}</p>`); $('.feed').append(el); lines.push({ el, left: 3 }); if (lines.length > 4) lines.shift().el.remove(); el.animate([{ transform: 'translateY(.6rem)', opacity: 0 }, {}], 120); }
  function notice(t, s = 3.5) { text.notice(t); noticeLeft = s; }
  /** A slanted black sheet covers the change of arena. */
  const wipe = shut => { if (shut === shutNow) return; shutNow = shut; $('.wipe').animate(shut ? [{ transform: 'translateX(-115%)' }, { transform: 'none' }] : [{ transform: 'none' }, { transform: 'translateX(115%)' }], { duration: shut ? 260 : 380, easing: shut ? 'ease-in' : 'ease-out', fill: 'forwards' }); };
  const heads = s => s.fighters.map(f => ({ x: f.parts.head.x, y: f.parts.head.y, tx: f.x, ty: f.y }));

  function newRound(match) {
    sim = match.sim; me = match.human; prev = cur = heads(sim); lastItem = []; noticeLeft = 0; wipe(false); lines.forEach(l => l.el.remove()); lines = [];
    const now = match.fighters.join() + me;
    if (cast !== now) {
      cast = now;
      cards = match.fighters.map(id => ({ id, ...createCard(id) })); $('.mine').replaceChildren(...cards.filter((_, i) => i === me).map(c => c.el)); $('.rivals').replaceChildren(...cards.filter((_, i) => i !== me).map(c => c.el));
      arrows = match.fighters.map(id => { const el = make(`<div class="at off ${id}" hidden><div>${dollSvg()}<i></i></div></div>`); return { move: place(el), turn: live(a => { el.querySelector('i').style.transform = `rotate(${a}deg)`; }), el }; }); $('.arrows').replaceChildren(...arrows.map(a => a.el));
    }
    covers.length = 0; help = me >= 0 && match.round === 1 && !helpDone ? { n: 0, t: 0, did: {} } : null;
  }

  function events(settled) {
    const dead = new Map(sim.events.filter(e => e.t === 'death').map(e => [e.fighter, e])), beheaded = new Set();
    for (const e of sim.events) {
      if (e.item && e.by >= 0) lastItem[e.by] = e.item;
      if (help && e.by === me) help.did[e.t] = true;
      if (help && e.t === 'jump' && (e.fighter ?? e.by) === me) help.did.jump = true;
      if (e.t === 'hit') {
        cards[e.fighter].blink(e.part, sim.time);
        if (e.fighter === me && e.kind !== 'fall') { const s = hurts[hurtNo++ % 4], r = `rotate(${(-(e.a + Math.PI) * 180 / Math.PI).toFixed(0)}deg)`; s.animate([{ opacity: Math.min(1, .45 + e.dmg / 40), transform: r + ' scale(1.15)' }, { opacity: 0, transform: r }], { duration: 550, easing: 'ease-out' }); }
        if (e.by === me && e.fighter !== me) mark(false);
      } else if (e.t === 'sever' && !settled) {
        if (e.part === 'head' && dead.has(e.fighter)) { beheaded.add(e.fighter); continue; }
        if (!alive(e.fighter) && !dead.has(e.fighter)) continue; // corpses are not news
        say(e.by >= 0 && e.by !== e.fighter ? `${name(e.by)} took ${whose(e.fighter)} ${LIMB[e.part]}${tool(e.item ?? lastItem[e.by]) && `, ${tool(e.item ?? lastItem[e.by])}`}` : `${name(e.fighter)} lost the ${LIMB[e.part]}`);
      }
    }
    if (!settled) for (const e of dead.values()) {
      const by = e.by >= 0 && e.by !== e.fighter, how = tool(e.item ?? (e.cause === 'bleed' ? null : lastItem[e.by]));
      say(by ? `${name(e.by)} ${beheaded.has(e.fighter) || sim.events.some(s => s.t === 'sever' && s.part === 'head' && s.fighter === e.fighter) ? 'beheaded' : 'killed'} ${name(e.fighter)}${how ? `, ${how}` : e.cause === 'bleed' ? ', bled out' : ''}` : `${name(e.fighter)} ${ENDS[e.item] ?? ENDS[e.cause] ?? 'died'}`, true);
      if (e.by === me && e.fighter !== me) mark(true, sim.fighters[e.fighter].id);
    }
    if (sim.time >= ROUND.bleedFrom - 10 && sim.time - 1 / 60 < ROUND.bleedFrom - 10) notice('Everyone bleeds in 10 seconds');
    if (sim.time >= ROUND.bleedFrom && sim.time - 1 / 60 < ROUND.bleedFrom) { notice(`<span class="bleed">${DROP}</span>Everyone is bleeding. End it`); }
  }
  const alive = i => sim.fighters[i].alive;
  let killMark = 0;
  function mark(kill, id) {
    const now = performance.now(); if (!kill && now < killMark) return; if (kill) killMark = now + 400;
    cross.mark.setAttribute('class', `mark ${id ?? ''}`); cross.mark.querySelector('.in').style.stroke = kill ? 'color-mix(in srgb,var(--c) 70%,#fff)' : '#fff';
    cross.mark.getAnimations().forEach(a => a.cancel());
    cross.mark.animate(kill ? [{ opacity: 1, transform: 'scale(2.3)' }, { opacity: 1, transform: 'scale(1.5)', offset: .3 }, { opacity: 0, transform: 'scale(1.5)' }] : [{ opacity: 1, transform: 'scale(1.35)' }, { opacity: 1, transform: 'scale(1)', offset: .5 }, { opacity: 0 }], kill ? 600 : 170);
  }

  let draft; const paint = live(() => { $('.banner').innerHTML = draft(); }); // the key says when to draw it again
  function banner(match) {
    const t = match.phaseTime, w = match.winner, out = match.phase === 'fight' && t < .5;
    if (match.phase === 'countdown' || out) {
      const count = out ? 'Go' : Math.max(1, Math.ceil(ROUND.countdown - t));
      draft = () => `<div><small>Round ${match.round}${match.round === 1 ? `, first to win ${ROUND.wins}` : ''}</small><strong>${ARENAS[match.arena].name}</strong><p>${TIPS[match.arena] ?? ''}</p></div><div class="count">${count}</div>`; paint(`${match.arena} ${match.round} ${count}`);
      return true;
    }
    if (match.phase !== 'over' || t < .7) return false;
    const f = sim.fighters[w];
    draft = () => `${f ? `<div class="${f.id}">${bodyOf(f)}</div>` : ''}<div class="${f?.id ?? ''}"><small>Round ${match.round}, ${ARENAS[match.arena].name}</small><strong class="${f ? 'colour' : ''}">${w < 0 ? 'Nobody left' : w === me ? 'You take the round' : `${FIGHTERS[f.id].name} takes the round`}</strong><p>${w < 0 ? 'The round is played again.' : `${ROUND.wins - match.wins[w] ? `${ROUND.wins - match.wins[w]} more to win the match` : 'That is the match'}`}</p></div>
      <div class="scores">${match.fighters.map((id, i) => `<div class="${id}">${FIGHTERS[id].name}${pips(match.wins[i])}</div>`).join('')}</div>`; paint(`over ${match.round} ${w}`);
    return true;
  }
  /** The result sits at the bottom and takes the place of the strip, so the last kill stays in view. */
  const ending = live(o => root.classList.toggle('ending', o));
  const bannerOn = live(open => { on.banner(open); if (open) $('.banner').animate([{ transform: 'translateX(-3rem)', opacity: 0 }, {}], { duration: 220, easing: 'cubic-bezier(.2,.8,.2,1)' }); });

  function resize() { W = innerWidth; H = innerHeight; rem = parseFloat(getComputedStyle(document.documentElement).fontSize); covers.length = 0; cross.scale.style.transform = `scale(${rem / 21.6})`; }
  resize(); addEventListener('resize', resize);

  return {
    aim(x, y) { cx = x; cy = y; },
    /** After every simulation step. */
    step(s, match, input) {
      if (s !== sim) newRound(match);
      prev = cur; cur = heads(s); events(match.phase !== 'fight' && match.phaseTime > 0); // the round is decided, so nothing after it is news
      if (match.phase === 'over' && match.phaseTime > ROUND.after - .3 && !match.wins.some(w => w >= ROUND.wins)) wipe(true);
      if (help && match.phase === 'fight') {
        const h = HELP[help.n], f = sim.fighters[me]; help.t += 1 / 60;
        if (f.utility) help.hadUtility = f.utility; help.usedUtility = help.hadUtility && f.utility !== help.hadUtility;
        if (!h || !f.alive) { helpDone = !h; help = null; } else if ((help.t > 1.6 && h[1](help, f, input)) || help.t > 9) { help.n++; help.t = 0; }
      }
    },
    /** Once a drawn frame. dt is 0 while paused. skip is how long Space has been held, 0 to 1. */
    update(match, view, dt, alpha = 1, skip = 0) {
      if (!match.sim || match.sim !== sim) return;
      const mine = sim.fighters[me], mix = (i, k) => prev[i][k] + (cur[i][k] - prev[i][k]) * alpha, fight = match.phase === 'fight', playing = mine?.alive && match.phase !== 'matchover';
      const signal = playing && fight && sim.movers?.signal?.warn && ARENAS[match.arena].movers.find(m => m.id === 'signal');
      // All reading before all writing, or every question about a position would make the browser lay out the page again.
      if (!covers.length) covers.push(...[...root.querySelectorAll('.strip .card')].map(el => ({ r: el.getBoundingClientRect(), fade: live(f => el.classList.toggle('faded', f)) })));
      spots = sim.fighters.map((f, i) => f.alive && view.worldToScreen(mix(i, 'tx'), mix(i, 'ty') + .3));
      const head = playing && view.worldToScreen(mix(me, 'x'), mix(me, 'y') + .85), signalY = signal && view.worldToScreen(0, signal.y).y;
      cards.forEach((c, i) => c.update(sim.fighters[i], match.wins[i]));
      for (const { r, fade } of covers) fade(spots.some(p => p && p.x > r.left - rem && p.x < r.right + rem && p.y > r.top - 2 * rem)); // someone is fighting behind this card
      const life = playing ? mine.parts.torso.hp / mine.parts.torso.max : 1; faint(life < .18 ? 'worse' : life < .36 ? 'bad' : ''); drops(playing ? mine.bleeding : 0);
      for (const l of lines) { l.left -= dt; if (l.left < .4) l.el.style.opacity = Math.max(0, l.left / .4); if (l.left <= 0) l.el.remove(); } lines = lines.filter(l => l.left > 0);
      text.where(`${sim.time >= ROUND.bleedFrom ? `<span class="bleed">${DROP}</span>` : ''}${ARENAS[match.arena].name}, round ${match.round}`);
      noticeLeft -= dt; on.notice(noticeLeft > 0 && fight && mine?.alive); const open = banner(match); ending(open && match.phase === 'over'); bannerOn(open);
      const top = 3 * rem, body = spots[me] || { x: 0, y: 0 };
      at.me(playing, head.x, Math.max(head.y, top)); at.hurt(playing, body.x, body.y); at.woozy(playing && mine.parts.head.state === 'wounded', body.x, body.y); at.cross(playing, cx, cy); if (playing) aimMark(mine, body);
      on.skip(mine && !mine.alive && fight); skipBar(+skip.toFixed(2));
      const near = playing && fight && grab(mine); if (near) text.prompt(near); at.prompt(near, head.x, Math.max(head.y, top) - 2.7 * rem);
      spots.forEach((p, i) => {
        if (!p || match.phase === 'over' || p.x > 0 && p.x < W && p.y > 0 && p.y < H) return arrows[i].move(false);
        const m = 2.2 * rem, x = Math.min(W - m, Math.max(m, p.x)), y = Math.min(H - m - 9 * rem, Math.max(m, p.y));
        arrows[i].move(true, x, y); arrows[i].turn(Math.round(Math.atan2(p.y - y, p.x - x) * 180 / Math.PI));
      });
      if (signal) signalSide(signal.fromX < 0); at.signal(signal, signal?.fromX < 0 ? 0 : W, signalY);
      const line = help && fight && HELP[help.n]; on.help(line); if (line) text.help(line[0]);
    },
    paused(p) { root.classList.toggle('paused', p); },
    quiet(q) { root.classList.toggle('quiet', q); if (q) bannerOn(false); },
    low: isLow,
    /** Paints every part of the display once, behind the loading screen. The browser prepares a blur or a slanted edge the first time it sees one, which froze the first fight for 0.1 s at a time. */
    async warm(match) {
      const two = () => new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r))), veiled = [...root.querySelectorAll('[hidden]')];
      newRound({ ...match, human: 0 }); help = null; say(name(1), true); mark(true, 'blue'); veiled.forEach(e => { e.hidden = false; }); root.classList.add('warm'); root.classList.remove('quiet');
      cards.forEach((c, i) => ['ok', 'wounded', 'broken', 'gone'].forEach((state, k) => { c.el.querySelectorAll('[data-p]')[k + 1].innerHTML = partSvg(c.el.querySelector('.doll').dataset.n, PARTS[k + 2], state); })); drops(2);
      for (const phase of [{ phase: 'countdown', phaseTime: 0 }, { phase: 'over', phaseTime: 1, winner: 0 }]) { banner({ ...match, ...phase }); await two(); }
      veiled.forEach(e => { e.hidden = true; }); root.classList.remove('warm'); root.classList.add('quiet'); lines.forEach(l => l.el.remove()); lines = []; cast = sim = null; drops(0);
    },
  };

  /** What E would do, or why it would do nothing. */
  function grab(f) {
    const it = sim.items.find(i => i.uid === f.canGrab); if (it) { const def = ITEMS[it.id]; return `<kbd>E</kbd> ${f[def.cls === 'utility' ? 'utility' : 'weapon'] ? 'swap for ' : ''}${def.name}`; }
    const no = sim.items.find(i => i.state === 'resting' && i.id !== 'limb' && Math.hypot(i.x - f.x, i.y - f.y) < 1.2 && !canHold(f, i.id));
    return no ? `${ITEMS[no.id].name} needs ${ITEMS[no.id].hands > 1 ? 'two arms' : 'an arm'}` : '';
  }
  function aimMark(f, { x, y }) {
    const w = f.weapon, def = w && ITEMS[w.id], ranged = def?.cls === 'ranged'; gun(ranged);
    const hurtArm = ranged && [1, 2].some(n => f.parts[f.weaponArm + n].state !== 'ok'), dist = Math.hypot(cx - x, cy - y) / (rem / 21.6);
    spread(ranged ? Math.round(Math.min(60, Math.max(11, dist * Math.tan(def.spread + (hurtArm ? .052 : 0))))) : 9); // .052 is the 3 degree tremble of a hurt arm
    arc(!w ? 1 : w.charge > 0 ? +w.charge.toFixed(2) : def.rate < 3 ? +(1 - Math.min(1, w.cooldown * def.rate)).toFixed(2) : 1);
  }
}
