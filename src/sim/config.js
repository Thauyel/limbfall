// Every number the rules use. The simulation, the rivals, the display and the tests all read this file. No three.js here.
export const DT = 1 / 60;
export const PARTS = ['head', 'torso', 'armR1', 'armR2', 'armL1', 'armL2', 'legR1', 'legR2', 'legL1', 'legL2']; // 1 = upper, 2 = lower. R and L are the fighter's own sides.
export const CHILD = { armR1: 'armR2', armL1: 'armL2', legR1: 'legR2', legL1: 'legL2' };
export const HP = { head: 110, torso: 285, arm1: 34, arm2: 34, leg1: 50, leg2: 34 };
export const hpOf = p => HP[p.replace(/[RL]/, '')];
export const WOUNDED = .6, BROKEN = .25; // fractions of full health
export const DAMAGE = {
  headCap: 45, limbToTorso: .3, bluntFloor: .2,            // a blunt hit cannot take an unbroken limb below 20%
  bleedRate: 1.5, bleedTime: 12, batBleedTime: 4,          // torso health a second per fresh stump
  drop: 8, kick: 7, headbutt: 7, thrown: 12, limbClub: 15,
  kickPush: 5.5, headbuttPush: 3, helpDelay: 8, helpRange: 4 };               // first severing: a patch kit or spare limb falls near you, once a round
export const MOVE = {
  run: 7, accelGround: 70, accelAir: 45, jump: 3.6, hopSpeed: 4.2, hopJump: 3.3, crawl: 1.8, woundedLeg: .8,
  shoved: .4, coyote: .1, buffer: .12, jumpCut: .45, wallKickX: 7.5, wallKickJump: 2.8, wallTire: .7, maxFall: 24, fall: 1.25, // falling pulls harder than rising, so a jump is quick to land
  ledge: 1.2, haul: 1.6 }; // without legs, one good arm pulls you up a ledge this high, at this speed
export const gravityAt = (arena, vy) => arena.gravity * (vy < 0 && !arena.takeoff ? MOVE.fall : 1);
export const jumpSpeed = (arena, h) => arena.takeoff ? arena.takeoff * Math.sqrt(h / MOVE.jump) : Math.sqrt(2 * -arena.gravity * h);
export const DROPS = {
  first: 1, nearFirst: 4, every: [2.5, 4.5], mix: { ranged: .45, melee: .3, utility: .25 }, max: 10, life: 15, blink: 3, warn: 1.2, reachShare: .5, top: 13.5, fallSpeed: 9 };
export const ROUND = { wins: 5, bleedFrom: 90, bleedRate: 4, countdown: 2, after: 3, deadSpeed: 3 };

/** cls, hands, dmg, rate (uses a second), ammo (shots, swings that connect, or seconds of fuel). Angles in radians, speeds in units a second.
 * swing: [raised, swept], the seconds after the press at which the wind-up and the sweep are over. */
export const ITEMS = {
  pistol:   { cls: 'ranged', name: 'Pistol', hands: 1, dmg: 18, rate: 4, ammo: 12, spread: .02, kick: 1.2, push: 2, range: 30 },
  smg:      { cls: 'ranged', name: 'SMG', hands: 1, dmg: 9, rate: 12, ammo: 32, auto: true, spread: .07, kick: .7, push: .9, range: 24 },
  shotgun:  { cls: 'ranged', name: 'Pump shotgun', hands: 2, dmg: 9, pellets: 8, rate: 1.1, ammo: 6, spread: .14, kick: 5, push: 1.3, range: 13 },
  rifle:    { cls: 'ranged', name: 'Assault rifle', hands: 2, dmg: 14, rate: 7, ammo: 30, auto: true, spread: .035, kick: 1.1, push: 1.4, range: 34 },
  nailgun:  { cls: 'ranged', name: 'Nail gun', hands: 1, dmg: 14, rate: 5, ammo: 24, auto: true, spread: .03, kick: .6, push: 1, projectile: 34, pin: 2 },
  railgun:  { cls: 'ranged', name: 'Railgun', hands: 2, dmg: 90, rate: .6, ammo: 3, charge: .7, spread: 0, kick: 7, push: 9, range: 60, pierce: true },
  rocket:   { cls: 'ranged', name: 'Rocket launcher', hands: 2, dmg: 100, blast: 3, rate: .7, ammo: 2, spread: .01, kick: 5, push: 16, projectile: 17 },
  katana:   { cls: 'melee', name: 'Katana', hands: 1, dmg: 34, rate: 1.8, ammo: 20, reach: 1.25, swing: [.05, .115], blade: true, push: 3 },
  axe:      { cls: 'melee', name: 'Fire axe', hands: 2, dmg: 50, rate: 1.2, ammo: 14, reach: 1.2, swing: [.115, .19], blade: true, push: 5, splitsShield: true },
  chainsaw: { cls: 'melee', name: 'Chainsaw', hands: 2, dps: 90, ammo: 5, reach: 1.15, blade: true, auto: true, push: 1 },
  sledge:   { cls: 'melee', name: 'Sledgehammer', hands: 2, dmg: 50, rate: 1, ammo: 14, reach: 1.25, swing: [.13, .21], blunt: true, push: 13 },
  bat:      { cls: 'melee', name: 'Nail bat', hands: 1, dmg: 26, rate: 1.7, ammo: 18, reach: 1.15, swing: [.055, .125], blunt: true, push: 6, bleeds: true },
  limb:     { cls: 'melee', name: 'Severed limb', hands: 1, dmg: 15, rate: 1.8, ammo: 10, reach: .9, swing: [.05, .115], blunt: true, push: 6, neverDrops: true },
  grenade:  { cls: 'utility', name: 'Frag grenade', uses: 2, dmg: 90, blast: 3.2, fuse: 1.5, push: 14 },
  shield:   { cls: 'utility', name: 'Riot shield', blocks: 180 },
  grapple:  { cls: 'utility', name: 'Grapple hook', uses: 6, range: 12, pull: 16, daze: .5 }, // daze: a caught rival arrives helpless
  jetpack:  { cls: 'utility', name: 'Jetpack', fuel: 5, lift: 34, dmg: 70, blast: 3, push: 14 },
  trap:     { cls: 'utility', name: 'Bear trap', uses: 2, dmg: 30, hold: 2 },
  patch:    { cls: 'utility', name: 'Patch kit', uses: 1, heal: 70 },
  spare:    { cls: 'utility', name: 'Spare limb', uses: 1, health: .6 },
};
/** Kick and headbutt: seconds until the blow starts to count, until it is over, and until the body has recovered. */
export const BOOT = { out: .05, stop: .105, end: .34 };
export const FIGHTERS = {
  you:   { name: 'YOU' },
  blue:  { name: 'GASPER', style: { ranged: 1.3, melee: .7, keep: 6, retreat: 1.2, fetch: 1, wounded: 1, trap: .6 } },
  green: { name: 'PAIL', style: { ranged: 1, melee: 1.4, keep: 2, retreat: .5, fetch: 1.1, wounded: 1, trap: .4 } },
  pink:  { name: 'STATIC', style: { ranged: 1, melee: .9, keep: 4.5, retreat: 1, fetch: 1.5, wounded: 1.5, trap: 1.5 } },
};
export const AI = {
  // react: seconds behind what happens. wobble: degrees off target at first and once settled. track: share of that delay they make up for on a moving target.
  // drift: degrees each shot climbs. rest: seconds between bursts. notice: chance of spotting a trap or a grenade. think: decisions a second.
  // truce: seconds at the start in which nobody goes for the player. gang: how many may go for the player at once, only one before twice the truce is over. Whoever the player hits is free of both. eager: how much they like the player as a target after that. far: how much further off than their style asks they shoot from.
  easy:   { react: .35, wobble: [16, 11], track: .35, drift: 2.4, rest: [.25, .9], notice: .4, think: 3, truce: 4, gang: 1, far: 1, eager: 1 },
  normal: { react: .25, wobble: [6.5, 3.2], track: .7, drift: 1.4, rest: [.3, .9], notice: .65, think: 5, truce: 3, gang: 2, far: 1.2, eager: 1.5 },
  hard:   { react: .17, wobble: [2.6, 1.1], track: .95, drift: .7, rest: [.05, .35], notice: .9, think: 8, truce: 1.5, gang: 3, far: 1.3, eager: 1.7 },
  commit: .6, maxRetreat: 3, crowd: .4 }; // each rival already on a target takes 40% off its score
/** Small seeded generator (mulberry32). Never use Math.random in src/sim. */
export function makeRng(seed) { let a = seed >>> 0; const r = () => { a = (a + 0x6D2B79F5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; r.range = (lo, hi) => lo + (hi - lo) * r(); r.pick = l => l[Math.floor(r() * l.length)]; return r; }
