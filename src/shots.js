// Look-dev compositions: frozen moments staged with the real game art. ?shot=<name>
import * as THREE from 'three';
import { Stage, V, std, glow, sprite, beam, rnd, setSeed, makeEnv, outline } from './gfx.js';
import { createFighter, ROSTER } from './fighter.js';
import { makeItem, CLASS, ITEMS } from './items.js';
import { buildMap } from './maps.js';
import { ARENAS } from './sim/arenas.js';
import { hud } from './ui/still-hud.js';

const canvas = document.querySelector('canvas');
const kit = st => {
  const s = st.scene;
  return {
    f: (who, gore = .15, seed = 1) => { const f = createFighter({ ...ROSTER[who], gore, seed }); s.add(f.root); return f; },
    item: (id, x, y, r = 0, z = 0, k = 1) => { const g = makeItem(id); g.position.set(x, y, z); g.rotation.set(0, r > 100 ? Math.PI : 0, r > 100 ? r - 200 : r); g.scale.setScalar(k); s.add(g); return g; },
    drop(id, x, land, y, r = -.5) { const c = CLASS[ITEMS[id][0]]; s.add(beam(x, land, 14, 1.5, c, .2, -1), beam(x, land, 14, .3, c, .2, -.95), sprite('soft', x, y, -1, 2.4, c, .25));
      const cls = ITEMS[id][0], flat = new THREE.MeshBasicMaterial({ color: new THREE.Color(c).multiplyScalar(.95), side: THREE.DoubleSide, fog: false }), R = 1.02, w = .07; // shape says the class: circle ranged, diamond melee, cross utility
      const badge = q => { if (cls === 'ranged') return new THREE.RingGeometry((R - w) * q, R * q, 56); if (cls === 'melee') return new THREE.RingGeometry((R + .12 - w * 1.4) * q, (R + .12) * q, 4); const cross = k => [[-.36, -1], [.36, -1], [.36, -.36], [1, -.36], [1, .36], [.36, .36], [.36, 1], [-.36, 1], [-.36, .36], [-1, .36], [-1, -.36], [-.36, -.36]].map(([a, b]) => new THREE.Vector2((a - Math.sign(a) * k) * q * 1.05, (b - Math.sign(b) * k) * q * 1.05)); const sh = new THREE.Shape(cross(0)); sh.holes.push(new THREE.Path(cross(.075))); return new THREE.ShapeGeometry(sh); };
      const face = new THREE.Mesh(badge(1), flat); face.position.set(x, y, -.7); const ring = new THREE.Mesh(badge(.62), flat); ring.rotation.x = -Math.PI / 2; ring.position.set(x, land + .06, 0); s.add(face, ring);
      const g = this.item(id, x, y, r, 0, 1.4); outline(g, new THREE.Color(c).lerp(new THREE.Color(0xffffff), .6), .022); g.rotation.y = .35; const l = new THREE.PointLight(0xffffff, 9, 4); l.position.set(x - .4, y + .4, 1.8); s.add(l); return g; },
    flash(x, y, a, k = 1, c = 0xffc26a) { s.add(sprite('flash', x, y, .3, 1.5 * k, c, 1.9), sprite('soft', x, y, -.9, 3.2 * k, c, .45)); const l = new THREE.PointLight(c, 9 * k, 6); l.position.set(x + Math.cos(a) * .4, y + .1, .9); s.add(l); for (let i = 0; i < 4; i++) s.add(sprite('smoke', x + Math.cos(a) * rnd(1) + rnd(-.2, .2), y + rnd(.35), .1, rnd(.6, 1.3) * k, 0xd8d2c8, 1, .22)); },
    tracer(x, y, a, len, c = 0xffd58a, w = .02, k = 2.6) { const m = new THREE.Mesh(new THREE.CapsuleGeometry(w, len, 4, 8), glow(c, k)); if (w > .05) { m.material.transparent = true; m.material.opacity = .28; m.material.blending = THREE.AdditiveBlending; m.material.depthWrite = false; } m.position.set(x + Math.cos(a) * len / 2, y + Math.sin(a) * len / 2, .1); m.rotation.z = a - Math.PI / 2; s.add(m); },
    shells(x, y, n = 6) { for (let i = 0; i < n; i++) { const m = new THREE.Mesh(new THREE.CylinderGeometry(.022, .022, .085, 10), std(0xe0a437, .25, .95, { body: true })); m.position.set(x + rnd(-.7, .4), y + rnd(.1, .9), rnd(.1, .7)); m.rotation.set(rnd(6), rnd(6), rnd(6)); s.add(m); } },
    muzzle(f, item) { const [mx, my] = item.userData.muzzle, a = f.J.aim, d = f.dir, g = f.w(f.J.grip); return [g.x + (Math.cos(a) * mx - Math.sin(a) * my) * d, g.y + Math.sin(a) * mx + Math.cos(a) * my, d > 0 ? a : Math.PI - a]; },
    boom(x, y, k = 1) { s.add(sprite('soft', x, y, .6, 8 * k, 0xff8a2c, .7), sprite('soft', x, y, .8, 3 * k, 0xffd890, 1.1)); for (let i = 0; i < 3; i++) s.add(sprite('flash', x, y, .9 + i * .05, 4.6 * k * (1 - i * .2), 0xffa63c, 1.0)); for (let i = 0; i < 22; i++) { const a = rnd(6.28), d = rnd(.7, 2.3) * k; s.add(sprite('smoke', x + Math.cos(a) * d, y + Math.sin(a) * d * .9, rnd(-.8, .5), rnd(1.1, 2.3) * k, i % 3 ? 0x3a2c30 : 0xff8f3c, 1, i % 3 ? .85 : .6)); } for (let i = 0; i < 40; i++) { const a = rnd(6.28), d = rnd(1.2, 4) * k; this.tracer(x + Math.cos(a) * d, y + Math.sin(a) * d, a, rnd(.08, .4), 0xffb347, .013, 4); } const l = new THREE.PointLight(0xffa04a, 60 * k, 11); l.position.set(x, y, 1.6); s.add(l); },
    arc(x, y, r, a0, a1, w = .5, c = 0xcfefff, op = .55) { const n = 40, p = [], u = [], ix = []; for (let i = 0; i <= n; i++) { const t = i / n, a = a0 + (a1 - a0) * t, ww = w * Math.sin(Math.pow(t, 1.8) * Math.PI * .92 + .08); p.push(x + Math.cos(a) * r, y + Math.sin(a) * r, .35, x + Math.cos(a) * (r - ww), y + Math.sin(a) * (r - ww), .35); u.push(t, t); if (i < n) ix.push(i * 2, i * 2 + 1, i * 2 + 2, i * 2 + 1, i * 2 + 3, i * 2 + 2); } const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(p, 3)); g.setAttribute('t', new THREE.Float32BufferAttribute(u, 1)); g.setIndex(ix); s.add(new THREE.Mesh(g, new THREE.ShaderMaterial({ transparent: true, depthWrite: false, side: 2, blending: THREE.AdditiveBlending, uniforms: { c: { value: new THREE.Color(c) } }, vertexShader: 'attribute float t;varying float q;void main(){q=t;gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}', fragmentShader: `varying float q;uniform vec3 c;void main(){gl_FragColor=vec4(c,pow(q,2.6)*${op.toFixed(2)});}` }))); },
  };
};

const RIGHT = 0, LEFT = Math.PI;
const SHOTS = {
  // Player's shotgun takes Gasper's arm off across the grinder.
  locker(st, k, G, B) {
    const you = k.f('you', .3, 2), sg = makeItem('shotgun'); you.pose({ x: -5.1, y: 0, dir: 1, lean: -.06, legF: [.55, -.35], legB: [-.5, -.28], hold: sg, aim: .06, at: [.33, -.12] });
    const [mx, my, a] = k.muzzle(you, sg); k.flash(mx + .3, my, a, 1.2); for (let i = 0; i < 7; i++) k.tracer(mx + 1 + rnd(.6), my + (i - 3) * .07, a + (i - 3) * .035, rnd(1.2, 2.6)); k.shells(-5.3, 1.3);
    const b = k.f('blue', .55, 5).sever('armL1').hurt('torso', .75); const w = makeItem('smg'); b.pose({ x: 5.2, y: .38, dir: -1, lean: -.42, head: -.6, armB: [1.9, .3], legF: [.95, -.4], legB: [.1, -.9] });
    b.loose('armL1', 6.75, 2.75, 1.9, { bend: .55, tilt: .3 }); w.position.set(7.55, 2.75, .35); w.rotation.z = 2.3; st.add(w);
    const s = b.w(b.J.sh); G.spurt(s.x, s.y, .3, .55, 6.5, { n: 260, spread: .5, t: .62, size: .085 }); G.spurt(s.x, s.y, .3, 1.5, 4, { n: 90, spread: .8, t: .5 }); G.spurt(6.9, 2.7, .3, 2.6, 3, { n: 70, spread: .5, t: .5 }); G.chunks(6.2, 2.2, 1.1, 16, 3);
    B.wall(6.2, 3.1, .5, 3.6, 150, .5); B.wall(-1.6, 2.4, 2.4, 2, 50); B.pool(5.6, 0, 1.1, 6); B.pool(-7.6, 0, .7, 3); B.pool(.6, 3.7, .7, 5);
    const g = k.f('green', .4, 8).sever('legL2'); const ax = makeItem('axe'); g.pose({ x: .1, y: 3.7, dir: -1, lean: .3, legB: [.25, -.45], legF: [.7, 0], hold: ax, aim: 1.9, at: [.12, .28] }); const kn = g.w(g.J.legL2); G.spurt(kn.x, kn.y, .15, -1.9, 2.5, { n: 90, spread: .5, t: .5 }); g.loose('legL2', 1.55, 3.86, 1.45);
    const p = k.f('pink', .2, 11), pi = makeItem('pistol'); p.pose({ x: -8.2, y: 3.1, dir: 1, lean: .12, legF: [.5, -.6], legB: [-.35, -.6], hold: pi, aim: -.1, at: [.6, .02], oneHand: true, armF: [-.4, .9] }); const q = k.muzzle(p, pi); k.flash(q[0] + .1, q[1], q[2], .55); k.tracer(q[0] + .8, q[1] - .1, q[2], 2.2);
    k.drop('chainsaw', 4.15, 0, 6.9, .35); k.item('spare', 8.9, .4, 1.4, .3); k.item('trap', -9.9, .14, 0, .3);
    st.frame(0, 3.55, 11.3); return { map: 'Cold Storage', round: 4, feed: [['YOU', 'pump shotgun', "GASPER's left arm"], ['YOU', 'nail gun', "PAIL's left shin"]], state: { blue: { armL: 'x', torso: .5, head: 'w', bleed: 1 }, green: { legL2: 'x', armR: 'w', torso: .75, bleed: 1 }, you: { legL: 'w', torso: .9 }, pink: {} }, me: you, cross: [4.6, 1.5], held: ['Pump shotgun', '4 / 6', 'Bear trap'], wins: [2, 1, 0, 0] };
  },
  // Katana leap between buildings.
  roofs(st, k, G, B) {
    const you = k.f('you', .35, 3), ka = makeItem('katana'); you.pose({ hips: true, x: 1.2, y: 4.75, dir: 1, lean: .42, legF: [1.25, -1.5], legB: [-.55, -.75], hold: ka, aim: -.62, at: [.42, -.02] }); k.arc(1.5, 5.1, 2.0, 2.35, -.62, .8);
    const p = k.f('pink', .55, 6).sever('head'); p.pose({ x: 4.95, y: .9, dir: -1, lean: -.28, armF: [1.7, .5], armB: [1.1, .9], legF: [.6, -.7], legB: [-.25, -.35] }); p.loose('head', 5.85, 4.25, -.9, { z: .5 });
    const n = p.w(p.J.neck); G.spurt(n.x, n.y, 0, 1.62, 6.6, { n: 240, spread: .3, t: .68, size: .075 }); G.spurt(n.x, n.y, 0, .8, 4.4, { n: 90, spread: .6, t: .5 }); G.spurt(5.8, 4.1, .4, -1.9, 2, { n: 60, spread: .6, t: .5 }); G.chunks(5.5, 3.1, .8, 9, 2); B.pool(5.2, .9, 1, 6);
    const b = k.f('blue', .2, 9), r = makeItem('railgun'); b.pose({ x: 8.9, y: 5.0, dir: -1, lean: .16, legF: [1.35, -1.6], legB: [-.1, -1.45], hold: r, aim: -.32, at: [.3, -.14] }); const [x, y, a] = k.muzzle(b, r); k.tracer(x, y, a, 17.4, 0xa9f1ff, .022, 2.6); k.tracer(x, y, a, 17.4, 0x3aa0ff, .1, 1); k.flash(x, y, a, .6, 0x7fe0ff);
    const g = k.f('green', .5, 12).sever('armL2').hurt('legR1', .7); const gr = makeItem('pistol'); g.pose({ x: -6.9, y: 0, dir: 1, lean: -.2, legF: [.8, -.5], legB: [-.4, -.7], hold: gr, aim: .32, at: [.6, .06], oneHand: true, armB: [-.6, 0] }); const e = g.w(g.J.armL2); G.spurt(e.x, e.y, -.25, 3.6, 3.4, { n: 110, spread: .5, t: .5 }); g.loose('armL2', -9.0, .32, 1.35); B.pool(-7.8, 0, .9, 6);
    k.drop('grenade', -8.8, 3.5, 5.9, .4); k.drop('patch', -.6, 2.7, 7.4, .3); k.item('bat', -4.8, 1.12, .05, .3);
    st.frame(.3, 3.6, 11.4); return { map: 'Neon Rooftops', round: 2, feed: [['YOU', 'katana', "STATIC's head"], ['GASPER', 'railgun', "PAIL's left forearm"]], state: { pink: { head: 'x', torso: .6, dead: true }, green: { armL2: 'x', legR1: 'w', torso: .7, bleed: 1 }, you: {}, blue: { torso: .85 } }, me: you, cross: [4.3, 2.6], held: ['Katana', 'blade 78%', 'Grapple hook'], wins: [1, 0, 0, 0] };
  },
  // Rocket on a moving train.
  train(st, k, G, B) {
    const you = k.f('you', .3, 4), r = makeItem('rocket'); you.pose({ x: -6.3, y: 0, dir: 1, lean: -.08, legF: [.5, -.3], legB: [-.5, -.3], hold: r, aim: .02, at: [.2, .06] }); const m = k.muzzle(you, r); for (let i = 0; i < 16; i++) st.add(sprite('smoke', m[0] + i * .34, m[1] + Math.sin(i) * .06, .1, .45 + i * .045, 0xffe9d2, 1, .5)); k.flash(-7.3, m[1], Math.PI, .8);
    k.boom(2.1, .1, .72);
    const g = k.f('green', .7, 7).sever('legL1').sever('armR2'); g.pose({ hips: true, x: 4.6, y: 2.6, dir: -1, lean: -1.25, head: -1.7, armF: [2.6, .5], armB: [2.0, 0], legB: [1.35, -.9], yaw: .4 }); g.loose('legL1', 3.1, 3.9, 2.2, { bend: -.9 }); g.loose('armR2', 5.6, 4.4, 2.6);
    const hp = g.w(g.J.hip); G.spurt(hp.x, hp.y, .1, 2.6, 5.5, { n: 200, spread: .7, t: .55, size: .08 }); G.spurt(4.9, 2.4, 0, .5, 5, { n: 120, spread: 1, t: .5 }); G.spurt(3.2, 3.8, .3, -.8, 2.4, { n: 60, spread: .6, t: .5 }); G.chunks(3.6, 2.6, 2, 34, 9); B.pool(.6, -1.5, 1.5, 7); B.pool(1.4, 2.5, 1, 6);
    const b = k.f('blue', .25, 10), s = makeItem('shield'); b.pose({ x: 8.2, y: .15, dir: -1, lean: .3, legF: [.75, -.8], legB: [-.5, -.5], hold: s, aim: .04, at: [.5, -.12], hz: .1 }); k.tracer(6.4, 1.25, 2.8, .5); k.tracer(6.7, 1.0, 3.6, .4);
    const p = k.f('pink', .3, 13), sm = makeItem('smg'); p.pose({ x: -9.6, y: 2.7, dir: 1, lean: .16, legF: [.55, -.8], legB: [-.4, -.7], hold: sm, aim: -.42, at: [.34, -.08] }); const q = k.muzzle(p, sm); k.flash(q[0], q[1], q[2], .7); for (let i = 0; i < 4; i++) k.tracer(q[0] + .9 + i * 1.15, q[1] - .42 - i * .5, q[2] + rnd(-.03, .03), .6); k.shells(-9.5, 3.7);
    k.drop('sledge', 6.9, 3.6, 4.85, .5); k.drop('jetpack', -4.3, 0, 4.6, .15);
    st.frame(-.2, 1.7, 12.6); return { map: 'Dusk Freight', round: 7, feed: [['YOU', 'rocket launcher', "PAIL's left leg"], ['YOU', 'rocket launcher', "PAIL's right forearm"]], state: { green: { legL: 'x', armR2: 'x', torso: .3, bleed: 2 }, you: { armL1: 'w', torso: .8 }, blue: { legR2: 'w' }, pink: {} }, me: you, cross: [2.1, 1.2], held: ['Rocket launcher', '1 / 2', 'Jetpack'], wins: [3, 2, 0, 1] };
  },
  // Chainsaw in the snow.
  sawmill(st, k, G, B) {
    const you = k.f('you', .75, 5), c = makeItem('chainsaw'); you.pose({ x: -6.7, y: 0, dir: 1, lean: .26, legF: [.75, -.6], legB: [-.6, -.3], hold: c, aim: -.02, at: [.42, -.14] });
    const b = k.f('blue', .75, 8).sever('armL2').hurt('torso', .85); b.pose({ x: -5.0, y: 0, dir: -1, lean: -.32, head: -.55, armF: [1.5, 0], armB: [2.2, .4], legF: [.85, -.35], legB: [-.1, -.75] });
    const e = b.w(b.J.armL2); G.spurt(-5.35, 1.45, .4, 1.15, 6.6, { n: 260, spread: .55, t: .66, size: .08 }); G.spurt(-5.3, 1.4, .4, 2.3, 5.2, { n: 180, spread: .5, t: .55, size: .07 }); G.spurt(e.x, e.y, .3, 2.9, 3, { n: 70, spread: .5, t: .45 }); G.chunks(-5.3, 2.1, 1.1, 24, 3); b.loose('armL2', -4.4, 3.1, 2.5);
    B.pool(-5.7, 0, 1.7, 9); B.smear(-3.6, -4.6, 0);
    const g = k.f('green', .6, 11).sever('legL1').sever('legR2'); const cp = makeItem('pistol'); g.pose({ x: 6.2, y: 0, hips: true, dir: -1, lean: 1.3, head: .3, hold: cp, aim: 1.02, at: [.34, .34], armF: [1.75, -.1], armB: [1.35, .35], legB: [-1.5, 0], yaw: .7 }); g.root.position.y = .24; { const q = k.muzzle(g, cp); k.flash(q[0], q[1] + .24, q[2], .45); k.tracer(q[0] - .25, q[1] + .75, q[2], .5); } const h = g.w(g.J.hip); G.spurt(h.x + .1, h.y + .3, .1, .3, 2, { n: 60, spread: .6, t: .35 }); B.smear(7.3, 11.6, 0); B.pool(7.6, 0, .6, 4); g.loose('legR2', 10.3, .02, 1.5); g.loose('legL1', 11.2, .05, 1.65, { bend: -.3, z: -.2 });
    const p = k.f('pink', .2, 14), n = makeItem('nailgun'); p.pose({ x: 6.6, y: 3.0, dir: -1, lean: .1, legF: [.45, -.4], legB: [-.4, -.4], hold: n, aim: -.12, at: [.4, -.05] }); const q = k.muzzle(p, n); k.flash(q[0], q[1], q[2], .45); for (let i = 0; i < 4; i++) k.tracer(q[0] - 1 - i * 1.5, q[1] - .15 - i * .18, q[2], .28, 0xdfe9f5, .018, 1.2);
    k.drop('railgun', -3.1, 4.95, 6.9, .3); k.drop('trap', 1.9, 3.4, 6.9, .3); k.item('spare', 9.4, 3.35, 1.4, .3);
    st.frame(-.1, 3.4, 11.4); return { map: 'Whiteout Sawmill', round: 5, feed: [['YOU', 'chainsaw', "GASPER's left forearm"], ['STATIC', 'nail gun', "PAIL's right shin"]], state: { blue: { armL2: 'x', torso: .25, bleed: 1 }, green: { legL: 'x', legR2: 'x', torso: .55, bleed: 1 }, you: { head: 'w', torso: .7 }, pink: {} }, me: you, cross: [-3.9, 1.3], held: ['Chainsaw', 'fuel 61%', 'Patch kit'], wins: [2, 2, 0, 0] };
  },
  // Low gravity: blood hangs in beads.
  orbit(st, k, G, B) {
    const you = k.f('you', .3, 6), r = makeItem('rifle'); you.pose({ hips: true, x: -5.6, y: 2.0, dir: 1, lean: .1, legF: [.95, -1.0], legB: [.05, -.9], hold: r, aim: .2, at: [.33, -.1] }); const m = k.muzzle(you, r); k.flash(m[0], m[1], m[2], .85, 0xa5e4ff); for (let i = 0; i < 4; i++) k.tracer(m[0] + .8 + i * 1.05, m[1] + .16 + i * .21, m[2], .55, 0xa5e4ff); k.shells(-5.6, 3.0, 9);
    const p = k.f('pink', .7, 9).sever('legL2').sever('armR1'); p.pose({ hips: true, x: 1.6, y: 4.75, dir: -1, lean: -.62, head: -.9, armF: [2.3, .4], legF: [1.15, 0], legB: [.35, -1.1] }); p.loose('legL2', .55, 6.3, 2.5); p.loose('armR1', 3.4, 6.95, 2.2, { bend: .7 });
    for (const [x, y, a, n] of [[1.0, 4.6, 2.5, 90], [2.1, 5.4, .7, 90]]) for (let i = 0; i < n; i++) { const t = Math.pow(rnd(), .7), q = a + rnd(-.5, .5), d = t * 3.2; G.drops.push([x + Math.cos(q) * d, y + Math.sin(q) * d, rnd(-.6, .8), .01, .01, rnd(.025, .17) * (1.1 - t * .6)]); }
    G.spurt(1.05, 4.6, .15, 2.7, 3, { n: 70, spread: .4, t: .4, g: -1 }); G.spurt(2.1, 5.4, -.2, .7, 3, { n: 70, spread: .4, t: .4, g: -1 }); G.chunks(1.8, 5.6, 1.7, 15, 4); B.wall(-2.9, 5.2, 2.6, 2.4, 60); B.pool(-.6, 3.0, .8, 5);
    const g = k.f('green', .25, 12), s = makeItem('sledge'); g.pose({ hips: true, x: 5.4, y: 5.9, dir: -1, lean: .2, legF: [.9, -1.3], legB: [-.3, -.9], hold: s, aim: 2.1, at: [.05, .34] }); const j = makeItem('jetpack'); j.position.set(5.75, 6.25, 0); j.rotation.y = Math.PI / 2; j.rotation.z = -.2; j.scale.setScalar(1.15); st.add(j, sprite('soft', 5.85, 5.4, 0, 1.6, 0xffb347, 1.4));
    const b = k.f('blue', .4, 15).sever('armR1'); const pi = makeItem('pistol'); b.pose({ x: -8.7, y: 3.3, dir: 1, lean: .18, legF: [.7, -1.1], legB: [-.2, -1.2], hold: pi, aim: .02, at: [.6, .0], oneHand: true }); B.pool(-9.0, 3.3, .6, 4);
    k.drop('rocket', -1.9, 0, 7.4, .4); k.drop('shield', 7.6, -.7, 1.7, .25); k.item('axe', -9.6, .06, .02, .3);
    st.frame(-.3, 3.9, 11.4); return { map: 'Orbital Breach', round: 8, feed: [['YOU', 'assault rifle', "STATIC's left shin"], ['PAIL', 'sledgehammer', "STATIC's right arm"]], state: { pink: { legL2: 'x', armR: 'x', torso: .4, bleed: 2 }, blue: { armR: 'x', torso: .6 }, you: { legR1: 'w', torso: .85 }, green: { torso: .9 } }, me: you, cross: [.7, 4.5], held: ['Assault rifle', '17 / 30', 'Frag grenade'], wins: [3, 3, 1, 0] };
  },
};

function studio(st, bg = 0x2a2f36, floor = true) {
  st.scene.background = new THREE.Color(bg).multiplyScalar(2.2); st.scene.environment = makeEnv(st.renderer, { top: 0x7d8894, bottom: 0x15171b, panels: [[-5, 5, 6, 5, 4, 0xffffff, 7], [7, 3, -4, 3, 7, 0xbfe0ff, 9], [0, 9, 0, 9, 2, 0xffffff, 6]] }); st.scene.environmentIntensity = .8;
  const l = new THREE.DirectionalLight(0xfff4e4, 2.8); l.position.set(-4, 7, 8); l.castShadow = true; l.shadow.mapSize.set(2048, 2048); l.shadow.radius = 5; l.shadow.normalBias = .02; Object.assign(l.shadow.camera, { left: -3, right: 3, top: 3, bottom: -3 }); st.add(l);
  const r = new THREE.DirectionalLight(0xbfe2ff, 4); r.position.set(4, 4, -6); st.add(r, new THREE.HemisphereLight(0xffffff, 0x333844, .8));
  if (floor) { const f = new THREE.Mesh(new THREE.BoxGeometry(12, .3, 2.2), std(0x767e88, .5, 0, { pattern: 'tile', size: [.5, .5], grime: .45 })); f.geometry.translate(0, -.15, 0); f.receiveShadow = true; st.add(f); }
  st.bloom.strength = .3; st.grade.uniforms.vig.value = .5;
}
// Every state of one body, for the damage chart.
const BODY = {
  whole(k) { const r = makeItem('rifle'); k.f('you', .05, 2).pose({ x: -.1, lean: .02, legF: [.35, -.2], legB: [-.35, -.12], hold: r, aim: -.05, at: [.33, -.12] }); },
  wounded(k, G, B) { const r = makeItem('rifle'); k.f('you', .12, 2).hurt('legR1', .62).hurt('legR2', .4).pose({ x: -.1, lean: .2, legF: [.35, -.5], legB: [-.3, -.35], hold: r, aim: -.2, at: [.33, -.14] }); B.pool(.2, 0, .22, 1); },
  broken(k, G, B) { const f = k.f('you', .2, 3).snap('armR1'), p = makeItem('pistol'); f.pose({ x: -.15, lean: .06, legF: [.4, -.3], legB: [-.35, -.25], hold: p, aim: .05, at: [.6, 0], oneHand: true }); },
  arm(k, G, B) { const f = k.f('you', .5, 3).sever('armR1'), p = makeItem('pistol'); f.pose({ x: -.15, lean: -.05, legF: [.4, -.3], legB: [-.35, -.25], hold: p, aim: .05, at: [.6, 0], oneHand: true }); f.loose('armR1', .75, .13, 1.42, { bend: .22, z: .65 }); const s = f.w(f.J.sh); G.spurt(s.x, s.y, .4, .4, 2.6, { n: 80, spread: .8, t: .5, size: .045 }); B.pool(.3, 0, .7, 4); },
  hop(k, G, B) { const f = k.f('you', .5, 4).sever('legR2'), a = makeItem('axe'); f.pose({ x: -.1, y: .16, lean: .2, legF: [.8, 0], legB: [.12, -.5], hold: a, aim: 1.2, at: [.3, -.02] }); f.loose('legR2', -.95, .16, 1.5, { z: .5 }); const s = f.w(f.J.legR2); G.spurt(s.x, s.y, .15, -.9, 2.2, { n: 90, spread: .6, t: .4, size: .045 }); B.pool(.35, 0, .7, 4); },
  crawl(k, G, B) { const f = k.f('you', .55, 5).sever('legR1').sever('legL1'), p = makeItem('pistol'); f.pose({ hips: true, x: -.45, y: .24, lean: 1.3, head: .35, hold: p, aim: .12, at: [.6, .16], oneHand: true, armB: [1.2, .5], yaw: .7 }); const q = k.muzzle(f, p); k.flash(q[0] + .08, q[1], q[2], .4); B.smear(-.5, -2.6, 0); B.pool(-.7, 0, .4, 3); const h = f.w(f.J.hip); G.spurt(h.x - .1, h.y, 0, 2.8, 1.9, { n: 60, spread: .7, t: .35, size: .045 }); f.loose('legR1', -1.3, .2, -1.45, { bend: .3, z: .4 }); },
  noarms(k, G, B) { const f = k.f('you', .7, 6).sever('armR1').sever('armL2'); f.pose({ x: -.25, lean: -.32, head: -.15, legF: [1.5, .05], legB: [-.08, -.12], armB: [-.7, 0] }); const s = f.w(f.J.sh); G.spurt(s.x, s.y, .4, 2.4, 2.4, { n: 80, spread: .8, t: .5, size: .045 }); B.pool(-.4, 0, .7, 4); },
  dead(k, G, B) { const f = k.f('you', .65, 7).sever('head'); f.pose({ x: -.1, lean: -.2, armF: [.5, .5], armB: [-.35, .8], legF: [.45, -.75], legB: [-.3, -.55] }); f.loose('head', .85, .02, -.5, { z: .55 }); const n = f.w(f.J.neck); G.spurt(n.x, n.y, 0, 1.6, 4.2, { n: 200, spread: .32, t: .62, size: .06 }); B.pool(.1, 0, .9, 6); G.chunks(.1, 1.8, .5, 7, 1); },
};

window.renderShot = async (name, w = 1920, h = 1080, dpr = 2, withHud = true) => {
  await document.fonts.ready; setSeed(7); document.querySelector('#hud').innerHTML = '';
  const st = new Stage(canvas, w, h, dpr); const [full, crop] = name.split('@'), [kind, id] = full.split(':'); let info;
  if (kind === 'item') { studio(st, 0x30363e, false); const g = makeItem(id); const b = new THREE.Box3().setFromObject(g), c = b.getCenter(V(0, 0)), z = b.getSize(V(0, 0)); const p = new THREE.Group(); g.position.sub(c); p.add(g); const long = z.x > z.y * 1.6; p.rotation.set(.14, long ? -.42 : -.5, long ? .2 : .08); st.add(p); st.camera.fov = 18; st.camera.updateProjectionMatrix(); st.frame(0, 0, Math.max(z.y * 1.65, z.x / (w / h) * 1.42, .3), .05); }
  else if (kind === 'body') { studio(st); setSeed(21); BODY[id](kit(st), st.gore, st.blood); st.frame(id === 'crawl' ? -.2 : .05, 1.12, 3.05, .1); st.gore.build(); }
  else { const m = buildMap(st, kind); st.add(m.root); st.look(m.look); st.blood.plats = ARENAS[kind].plats.map(p => [p.x, p.top, p.w, p.h]); m.stains(); m.tick(0, 0, {}); setSeed(33); info = SHOTS[kind](st, kit(st), st.gore, st.blood); if (crop) st.frame(...crop.split(',').map(Number)); st.gore.build(); if (withHud) { st.camera.updateMatrixWorld(); const at = (x, y) => { const v = V(x, y).project(st.camera); return [(v.x + 1) * 50, (1 - v.y) * 50]; }, n = info.me.w(info.me.J.neck); hud(info, at(n.x, n.y + .95), at(...info.cross)); } }
  window.stage = st; st.render(); await new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r)));
  const i = st.renderer.info.render; return { calls: i.calls, tris: i.triangles, gl: st.renderer.getContext().getParameter(st.renderer.getContext().getExtension('WEBGL_debug_renderer_info')?.UNMASKED_RENDERER_WEBGL ?? 7937) };
};
const q = new URLSearchParams(location.search).get('shot');
if (q) window.renderShot(q, innerWidth, innerHeight, devicePixelRatio).then(console.log);
