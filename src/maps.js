// Five arenas. Platforms, walls and hazards come from ARENAS, so what you see is what you collide with. Everything else is set dressing.
// buildMap(stage, id) returns { root, statics, live, look, stains(), tick(t, dt, movers) }. Statics are baked and may be pre-drawn, live things move.
import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { V, std, glow, lathe, lumpy, sprite, beam, rnd, setSeed, canvasTex, makeEnv, bake, shared, NOISE, FRONT } from './gfx.js';
import { ARENAS } from './sim/arenas.js';

const D = FRONT * 2, TAU = Math.PI * 2;
const mod = (a, n) => ((a % n) + n) % n;
/** Weather and dust, moved entirely on the graphics card. One quad each, wrapped inside a box. */
const driftMat = add => new THREE.ShaderMaterial({ transparent: true, depthWrite: false, blending: add ? THREE.AdditiveBlending : THREE.NormalBlending,
  uniforms: { uTime: shared.uTime, a: { value: V(0, 0) }, b: { value: V(1, 1, 1) }, v: { value: V(0, 0) }, s: { value: new THREE.Vector4() }, c: { value: new THREE.Vector4() }, w: { value: 0 } },
  vertexShader: `attribute vec4 aR; uniform float uTime,w; uniform vec3 a,b,v; uniform vec4 s; varying vec2 q; varying float k;
    void main(){ float r=fract(aR.w*7.31); vec3 p=a+mod(aR.xyz*b+v*(.75+.5*r)*uTime,b); p.xy+=w*vec2(sin(uTime*(.6+r)+aR.w*40.),cos(uTime*(.5+r)+aR.w*60.)*.4);
      float z=mix(s.x,s.y,r*r); vec2 d=length(v.xy)>0.?normalize(v.xy):vec2(0.,1.); q=position.xy; k=.55+.45*fract(aR.w*3.7);
      p.xy+=d*position.y*z*s.z+vec2(d.y,-d.x)*position.x*z*s.w; gl_Position=projectionMatrix*viewMatrix*vec4(p,1.); }`,
  fragmentShader: 'uniform vec4 c; varying vec2 q; varying float k; void main(){float d=1.-dot(q,q); if(d<=0.)discard; gl_FragColor=vec4(c.rgb,c.a*k*smoothstep(0.,.7,d));}' });

function builder(stage, id) {
  const A = ARENAS[id], root = new THREE.Group(), statics = new THREE.Group(), live = new THREE.Group(); let into = statics;
  const look = { points: [], rims: [], grade: {}, exposure: 1, envK: .6 }, ticks = [], stains = [], drifts = [], chains = [];
  const mesh = (geo, mat, x, y, z, rz = 0) => { const m = new THREE.Mesh(geo, mat); m.position.set(x, y, z); m.rotation.z = rz; m.castShadow = m.receiveShadow = true; into.add(m); return m; };
  const k = {
    A, look, live, mesh, stage, root, drifts,
    tick: f => ticks.push(f), stain: f => stains.push(f),
    box: (w, h, d, mat, x, y, z = 0, rz = 0, r = .04) => mesh(new RoundedBoxGeometry(w, h, d, 2, Math.min(r, w / 2.1, h / 2.1, d / 2.1)), mat, x, y, z, rz),
    cyl: (r, len, mat, x, y, z, axis = 'y', r2 = r, seg = 28) => { const m = mesh(new THREE.CylinderGeometry(r2, r, len, seg), mat, x, y, z); if (axis === 'x') m.rotation.z = Math.PI / 2; if (axis === 'z') m.rotation.x = Math.PI / 2; return m; },
    /** Platform number i of the arena data: slab and a bright lip, so the edge you can stand on always reads. */
    plat(i, mat, lip, d = D, show = true) {
      const { x, top, w, h } = A.plats[i];
      if (show) k.box(w, h, d, mat, x, top - h / 2, FRONT - d / 2); if (lip) k.box(w + .05, .09, .07, lip, x, top - .045, FRONT, 0, .015);
      return A.plats[i];
    },
    line(a, b, r, mat) { const m = mesh(new THREE.CylinderGeometry(r, r, a.distanceTo(b), 8), mat, 0, 0, 0); m.position.copy(a).lerp(b, .5); m.quaternion.setFromUnitVectors(V(0, 1), b.clone().sub(a).normalize()); return m; },
    /** Slack cable through its two ends. */
    cable(a, b, sag, r, mat, n = 14) { const c = a.clone().lerp(b, .5); c.y -= sag * 2; return mesh(new THREE.TubeGeometry(new THREE.QuadraticBezierCurve3(a, c, b), n, r, 6), mat, 0, 0, 0); },
    /** Things built inside fn move together around x, y, z. Their patterns and blood stay on them. */
    group(x, y, z, fn) { const g = new THREE.Group(), hold = into; into = new THREE.Group(); fn(); const b = bake(into); into = hold; b.position.set(-x, -y, -z); g.position.set(x, y, z); g.add(b); live.add(g); return g; },
    /** Chains hang from the ceiling and stir a little; both ends stay put. All of a map's chains are drawn together. */
    chain(x, y0, y1, z, mat) { const n = Math.floor((y1 - y0) / .135), ph = rnd(6); chains.mat = mat; for (let i = 0; i < n; i++) chains.push([x, y0 + i * .135, z, i, i / (n - 1), ph]); },
    /** n copies of the same model, each with its own pose every frame: fn builds one at the origin. */
    flock(n, fn) {
      const hold = into; into = new THREE.Group(); fn(); const b = bake(into); into = hold; const o = new THREE.Object3D();
      const sets = b.children.map(m => { const i = new THREE.InstancedMesh(m.geometry, m.material, n); i.castShadow = m.castShadow; i.receiveShadow = m.receiveShadow; i.frustumCulled = false; i.instanceMatrix.setUsage(THREE.DynamicDrawUsage); live.add(i); return i; });
      return (i, x, y, z, rz = 0, s = 1, sy = s, sz = s) => { o.position.set(x, y, z); o.rotation.z = rz; o.scale.set(s, sy, sz); o.updateMatrix(); for (const m of sets) { m.setMatrixAt(i, o.matrix); m.instanceMatrix.needsUpdate = true; } };
    },
    sun(color, k1, x, y, z, size = 14) { look.sun = [color, k1, x, y, z, size]; }, rim(...a) { look.rims.push(a); }, point(...a) { look.points.push(a); return stage.lights.points[look.points.length - 1]; }, hemi(...a) { look.hemi = a; },
    env(o, kk) { look.env = makeEnv(stage.renderer, o); look.envK = kk; },
    backdrop(top, mid, bot, z = -60, y = 6, extra) {
      const m = mesh(new THREE.PlaneGeometry(150, 80), new THREE.MeshBasicMaterial({ fog: false, map: canvasTex(1024, 1024, (g, w, h) => { const q = g.createLinearGradient(0, 0, 0, h); q.addColorStop(.1, top); q.addColorStop(.52, mid); q.addColorStop(.78, bot); g.fillStyle = q; g.fillRect(0, 0, w, h); extra?.(g, w, h); }) }), 0, y, z);
      m.castShadow = m.receiveShadow = false; return m;
    },
    spr: (...a) => { const m = sprite(...a); into.add(m); return m; },
    /** Light lying on a floor: a soft pool, or the smeared mirror image of a sign on a wet roof. */
    pool(x, y, z, w, d, color, op, map = 'soft') { const m = mesh(new THREE.PlaneGeometry(w, d), new THREE.MeshBasicMaterial({ map: map === 'soft' ? sprite('soft', 0, 0, 0, 1).material.map : map, color, opacity: op, transparent: true, depthWrite: false, fog: false, blending: THREE.AdditiveBlending }), x, y + .015, z); m.rotation.x = -Math.PI / 2; m.castShadow = m.receiveShadow = false; m.userData.loose = true; return m; },
    beam: (...a) => { const m = beam(...a); into.add(m); m.userData.loose = true; return m; },
    inst(geo, mat, n, f, shadow = true) { const m = new THREE.InstancedMesh(geo, mat, n), o = new THREE.Object3D(); for (let i = 0; i < n; i++) { o.position.set(0, 0, 0); o.rotation.set(0, 0, 0); o.scale.set(1, 1, 1); f(o, i); o.updateMatrix(); m.setMatrixAt(i, o.matrix); } m.castShadow = shadow; m.receiveShadow = shadow; m.frustumCulled = false; into.add(m); return m; },
    drift({ n, box: [x0, y0, z0, x1, y1, z1], v = [0, 0, 0], size = [.02, .02], long = 1, wide = 1, color = 0xffffff, k: bright = 1, op = 1, wobble = 0, add = false }) {
      const g = new THREE.InstancedBufferGeometry(), r = new Float32Array(n * 4).map(() => rnd()), m = driftMat(add), u = m.uniforms, c = new THREE.Color(color).multiplyScalar(bright);
      g.setAttribute('position', new THREE.Float32BufferAttribute([-1, -1, 0, 1, -1, 0, 1, 1, 0, -1, 1, 0], 3)); g.setIndex([0, 1, 2, 0, 2, 3]); g.setAttribute('aR', new THREE.InstancedBufferAttribute(r, 4)); g.instanceCount = n;
      u.a.value.set(x0, y0, z0); u.b.value.set(x1 - x0, y1 - y0, z1 - z0); u.v.value.set(...v); u.s.value.set(size[0], size[1], long, wide); u.c.value.set(c.r, c.g, c.b, op); u.w.value = wobble;
      const e = new THREE.Mesh(g, m); e.frustumCulled = false; e.renderOrder = 3; live.add(e); drifts.push([e, n]); return u;
    },
    /** Slow banks of mist that wander sideways and wrap. */
    mist(n, [x0, x1], [y0, y1], [z0, z1], [s0, s1], color, op, speed) { const hold = into; into = live; for (let i = 0; i < n; i++) { const m = k.spr('smoke', rnd(x0, x1), rnd(y0, y1), rnd(z0, z1), rnd(s0, s1), color, 1, op), x = m.position.x - x0, w = x1 - x0, q = rnd(.6, 1.4), r = rnd(6); ticks.push(t => { const p = mod(x + t * speed * q, w); m.position.x = x0 + p; m.material.opacity = op * Math.min(1, p / 3, (w - p) / 3); m.material.rotation = r + t * .02 * q; }); } into = hold; },
  };
  function hangChains() {
    if (!chains.length) return; const r = .045, m = k.inst(new THREE.TorusGeometry(r, r * .32, 6, 10), chains.mat, chains.length, (o, j) => { const [x, y, z, i] = chains[j]; o.position.set(x, y, z); o.scale.set(.75, 1.35, 1); o.rotation.y = i % 2 * Math.PI / 2; });
    live.add(m); m.instanceMatrix.setUsage(THREE.DynamicDrawUsage); const a = m.instanceMatrix.array; ticks.push(t => { chains.forEach(([x, , , i, u, ph], j) => { a[j * 16 + 12] = x + Math.sin(u * Math.PI) * .05 * Math.sin(t * 1.1 + ph + i * .02); }); m.instanceMatrix.needsUpdate = true; });
  }
  k.done = () => { hangChains(); const b = bake(statics); b.traverse(o => { o.updateMatrix(); o.matrixAutoUpdate = false; }); root.add(b, live); return { id, root, statics: b, live, look, drifts, stains: () => stains.forEach(f => f()), tick: (t, dt, m) => ticks.forEach(f => f(t, dt, m)) }; };
  return k;
}
/** A light that mostly holds but stutters now and then. 0..1 */
const flicker = (t, seed) => { const w = Math.floor(t * 14), n = Math.sin(w * 12.9898 + seed * 78.2) * 43758.5; return Math.sin(t * .7 + seed * 9) > .86 && n - Math.floor(n) < .5 ? .25 : 1; };

export const MAPS = {
  locker(st, k) {
    const { look, box, cyl, plat, A } = k;
    look.fog = [0x10241f, 29, 64]; look.exposure = 1.06; look.grade = { lift: 0x020c09, sat: 1.12, con: 1.14, vig: 1.1 }; look.bloom = .24; look.edge = 1.1;
    k.env({ top: 0x2c5148, bottom: 0x050908, panels: [[-6, 9, 5, 9, 1.2, 0xd6fff0, 14], [7, 9, 4, 9, 1.2, 0xd6fff0, 12], [0, 4, -12, 7, 7, 0xbfffe8, 7]] }, .55);
    const wall = std(0x84918d, .34, 0, { pattern: 'tile', size: [.62, .62], grime: .62, chan: 'g' }), floor = std(0x7f978c, .74, 0, { pattern: 'tile', size: [.5, .5], grime: .6 }), conc = std(0x4d5a55, .8, 0, { grime: .6 });
    const steel = std(0x68767a, .34, .85, { pattern: 'panel', size: [1.1, .5], grime: .55 }), dark = std(0x23292b, .5, .7, { grime: .5 }), lip = std(0xe9c13a, .5, .1, { grime: .65 }), blk = std(0x1a1a1a, .6), grate = std(0x55636a, .8, .15, { pattern: 'grate', size: [.16, .16], grime: .4 }), green = std(0x2f6e60, .62, 0, { grime: .5, chan: 'g' });
    box(46, 24, .4, wall, 0, 6, -4.4); box(46, .5, .3, green, 0, 2.2, -4.15);
    // extractor fan, the one big light in the room
    k.mesh(new THREE.TorusGeometry(2.25, .28, 16, 64), dark, 0, 6.9, -4.1); k.mesh(new THREE.CircleGeometry(2.2, 48), glow(0x9fe8cf, .85), 0, 6.9, -4.17).castShadow = false;
    const fan = k.group(0, 6.9, -3.95, () => { for (let i = 0; i < 5; i++) { const b = k.mesh(new THREE.BoxGeometry(.95, 2.1, .05), dark, 0, 0, 0), a = i / 5 * 6.283 + .35; b.position.set(Math.sin(a) * 1.1, 6.9 + Math.cos(a) * 1.1, -3.95); b.rotation.set(0, .5, -a); } cyl(.62, .24, dark, 0, 6.9, -3.86, 'z'); cyl(.3, .3, steel, 0, 6.9, -3.8, 'z'); });
    for (const a of [0, Math.PI / 2]) box(4.5, .1, .1, dark, 0, 6.9, -3.75, a + .78);
    const shafts = [[-3.4, .5, 2.4, .1], [0, 0, 3.6, .07], [3.3, -.5, 2.4, .1]].map(([x, r, w, op]) => { const b = k.beam(x, -1, 9, w * 2, 0x9fffe0, op, -2.2); b.rotation.z = -r; return b; });
    k.tick(t => { fan.rotation.z = -t * 1.5; shafts.forEach((b, i) => { b.material.opacity = [.1, .07, .1][i] * (.8 + .2 * Math.sin(t * 7.5 + i * 2.1)); }); });
    // platforms
    for (const i of [0, 1]) plat(i, floor, lip); for (const i of [2, 3, 4, 5, 6]) plat(i, grate, lip);
    for (const x of [-10.2, -6.1]) box(.14, 3, .14, dark, x, 1.5, -.9); for (const x of [9.9, 6.1]) box(.14, 2.7, .14, dark, x, 1.35, -.9);
    for (const [a, b, i] of [[-1.7, 1.9, 4], [4.6, 7.6, 5], [-5.8, -3.4, 6]]) for (const x of [a, b]) for (const z of [-.8, .85]) k.chain(x, A.plats[i].top, 13, z, dark);
    // side walls: tiled inside, striped front edge, pipes and a cold-room door
    for (const i of [7, 8]) {
      const { x, top, w, h } = A.plats[i], s = Math.sign(x), wide = 4; box(wide, h, 5.6, wall, x + s * (wide - w) / 2, top - h / 2, FRONT - 2.8);
      for (let y = 0; y < 11; y++) box(.2, .5, .06, y % 2 ? blk : lip, x - s * (w / 2 - .1), .3 + y * .52, FRONT + .01, 0, .01);
      for (const [z, r] of [[-1.7, .1], [-2.1, .07], [-2.4, .07]]) { cyl(r, 12, steel, x - s * (w / 2 + .16), 6, z); for (const y of [1.2, 4.4, 7.6]) box(.1, .12, .34, dark, x - s * (w / 2 + .1), y, z); }
      box(.12, 2.7, 1.7, steel, x - s * (w / 2 + .03), 1.35, -3.1); box(.1, .9, .12, dark, x - s * (w / 2 + .14), 1.4, -2.5);
    }
    // rail with wrapped carcasses that sway on their hooks
    box(44, .16, .3, steel, 0, 9.35, -2.5);
    const fat = std(0xd8cfb4, .55, 0, { body: true, grime: .45, gore: .16, seed: 3 }), twine = std(0xb5a27a, .8, 0, { body: true }), hook = std(0x59656a, .3, .9, { body: true }), carc = lathe([[0, 1.55], [.12, 1.5], [.2, 1.2], [.36, .85], [.46, .3], [.42, -.3], [.36, -.7], [.42, -1.0], [.3, -1.35], [0, -1.45]], 26);
    const hang = k.flock(7, () => { k.mesh(carc, fat, 0, -2.65, 0).scale.set(1.15, 1.05, .8); for (let j = 0; j < 5; j++) { const t = k.mesh(new THREE.TorusGeometry([.35, .46, .44, .37, .4][j] * 1.12, .02, 6, 24), twine, 0, -1.65 - j * .5, 0); t.rotation.x = Math.PI / 2; t.scale.y = .8; } for (let i = 0; i < 9; i++) { const c = k.mesh(new THREE.TorusGeometry(.045, .015, 6, 10), hook, 0, -.1 - i * .12, 0); c.scale.set(.75, 1.35, 1); c.rotation.y = i % 2 * Math.PI / 2; } });
    k.tick(t => [-9.6, -7.9, -6.1, 3.9, 5.6, 9.4, 11].forEach((x, i) => hang(i, x, 9.35, -2.5, Math.sin(t * .9 + i * 1.7) * .045 + Math.sin(t * .37 + i) * .02)));
    // grinder
    const drum = std(0x7c878c, .5, .8, { grime: .5, all: true });
    A.hazards.forEach((h, j) => {
      const g = k.group(h.x, h.y, 0, () => { cyl(.98, D, drum, h.x, h.y, 0, 'z'); for (let i = 0; i < 12; i++) for (const z of [-.75, 0, .75]) { const a = i / 12 * 6.283 + j * .25 + z * .4, c = k.mesh(new THREE.ConeGeometry(.2, .46, 4), drum, h.x + Math.cos(a) * 1.13, h.y + Math.sin(a) * 1.13, z); c.rotation.z = a - Math.PI / 2; } cyl(.3, D + .12, dark, h.x, h.y, 0, 'z'); for (let i = 0; i < 5; i++) { const a = i / 5 * TAU; cyl(.05, D + .1, dark, h.x + Math.cos(a) * .62, h.y + Math.sin(a) * .62, 0, 'z'); } });
      k.tick(t => { g.rotation.z = h.spin * t; st.blood.movers[j] = spun(h.x, h.y, h.r + .3, g); });
    });
    box(6.6, 5, .3, conc, 0, -3, -1.4); k.stain(() => { st.blood.put(-1.4, -1.6, .7, .5); st.blood.pool(-1.4, -1.6, .8, 4); st.blood.pool(1.4, -1.7, .8, 4); });
    k.point(0xff7a3a, 12, 0, -2.8, .8, 5);
    { const m = new THREE.MeshStandardMaterial({ roughness: .7, map: canvasTex(64, 384, (g, w, h) => { g.fillStyle = '#17181a'; g.fillRect(0, 0, w, h); g.fillStyle = '#c9a42e'; for (let y = -64; y < h + 64; y += 64) { g.beginPath(); g.moveTo(0, y + 32); g.lineTo(w, y - 16); g.lineTo(w, y + 16); g.lineTo(0, y + 64); g.fill(); } g.strokeStyle = 'rgba(20,24,22,.55)'; for (let i = 0; i < 60; i++) { const x = rnd(w), y = rnd(h); g.lineWidth = rnd(.5, 2); g.beginPath(); g.moveTo(x, y); g.lineTo(x + rnd(-7, 7), y + rnd(4, 22)); g.stroke(); } }) }); for (const x of [-3.47, 3.47]) k.mesh(new THREE.PlaneGeometry(.32, 2.6), m, x, -1.42, FRONT + .012); }
    // tubes, one of them tired
    [-8.6, 8.6].forEach((x, i) => { box(3.4, .12, .42, dark, x, 9.0, .3); const m = glow(0xe2fff4, 5), c = m.color.clone(); cyl(.055, 3.1, m, x, 8.88, .3, 'x').castShadow = false; const s = k.spr('soft', x, 8.8, .5, 6, 0xa9ffe0, .2), l = k.point(0xd2fff0, 34, x, 8.2, 1.6, 17); if (i) k.tick(t => { const f = flicker(t, 1); m.color.copy(c).multiplyScalar(f); s.material.opacity = f; l.intensity = 34 * (.55 + .45 * f); }); });
    k.hemi(0xb4d2cb, 0x10181a, .55); k.sun(0xeafff8, 2.0, 5, 15, 11); k.rim(0x9affdf, 2.6, 5, 6, -9); k.rim(0xffd9a0, 1.6, -8, 5, -8);
    k.mist(7, [-13, 13], [-.6, 1], [-3, -1.6], [4, 7], 0xa8d8c8, .15, .25); k.drift({ n: 170, box: [-13, -2, -3, 13, 11, 3], v: [.12, -.1, 0], size: [.008, .02], color: 0xd8fff2, op: .5, wobble: .5 });
    k.mesh(new THREE.PlaneGeometry(2.5, 1.25), new THREE.MeshStandardMaterial({ roughness: .5, map: canvasTex(512, 256, (g, w, h) => { g.fillStyle = '#d9d3bd'; g.fillRect(0, 0, w, h); g.fillStyle = '#17493e'; g.fillRect(14, 14, w - 28, h - 28); g.fillStyle = '#e8e2ca'; g.textAlign = 'center'; g.font = '800 88px "Barlow Condensed", Arial Narrow'; g.fillText('KEEP HANDS', w / 2, 116, w - 80); g.fillText('ATTACHED', w / 2, 200, w - 80); }) }), -6.4, 4.42, -4.16).castShadow = false;
  },

  roofs(st, k) {
    const { look, box, cyl, plat, A } = k;
    look.fog = [0x2c2d57, 30, 125]; look.exposure = 1.1; look.grade = { lift: 0x04030f, sat: 1.12, con: 1.12, vig: .95 }; look.edge = .5;
    k.env({ top: 0x20225c, bottom: 0x06060f, panels: [[9, 4, -6, 9, 5, 0x8f5bff, 9], [-9, 5, 2, 5, 6, 0x34d3ff, 7], [0, 10, 6, 9, 3, 0x7a86ff, 3]] }, .7);
    k.backdrop('#0a0b1f', '#2a2a55', '#6a5278', -80, 8); k.spr('soft', 1, 2, -62, 74, 0x7a5a96, .75, .8); k.spr('soft', -26, -2, -48, 44, 0x3f6f9a, .6, .7);
    const city = (z, n, w0, c, seed, haze, s) => { const m = std(c, .8, 0, { pattern: 'windows', size: [.5 * s, .62 * s], grime: .3, chan: 'none', seed, haze }); k.inst(new THREE.BoxGeometry(1, 1, 1), m, n, (o, i) => { const w = rnd(2.6, 6.2), h = rnd(9, 24) * w0; o.scale.set(w, h, 4); o.position.set(-46 + i * 92 / n + rnd(-1, 1), -14 + h / 2, z + rnd(-3, 3)); }, false); };
    city(-52, 26, 1.7, 0x15162e, 1, 0x6a4a72, 1.7); city(-34, 20, 1.15, 0x101124, 5, 0x40345f, 1.3); city(-20, 13, .72, 0x0a0b18, 9, 0x1a1c3c, 1.05);
    const brick = std(0x43385f, .75, 0, { pattern: 'brick', size: [.5, .2], grime: .5 }), roof = std(0x2c2f49, .55, 0, { grime: .5, wet: 1 }), metal = std(0x4a5270, .4, .75, { pattern: 'panel', size: [.9, .9], grime: .5, wet: .6 }), dark = std(0x171a2b, .5, .6, { grime: .4 }), beamM = std(0xaeb9d6, .5, .3, { pattern: 'panel', size: [.7, 2], grime: .5 }), lip = std(0xc9d2ea, .4, .2, { grime: .4 });
    for (const i of [0, 1]) { const { x, top, w } = A.plats[i]; box(w, .45, D, roof, x, top - .225, 0); plat(i, roof, lip, D, false); box(w - .3, 12, D - .2, brick, x, top - 6.45, -.1); box(w + .1, .3, .25, dark, x, top - .55, FRONT - .05); }
    const pane = std(0x10142c, .1, .2, { grime: .2 }), warm = glow(0xffb45c, 1.5);
    for (const [bx, by, n] of [[-10.6, -2.1, 5], [5.7, -1.2, 4]]) for (let i = 0; i < n; i++) { box(.95, 1.25, .1, dark, bx + i * 1.6, by, FRONT - .12); const lit = !((i * 7 + n) % 3), x = bx + i * 1.6; box(.78, 1.08, .05, lit ? warm : pane, x, by, FRONT - .07); box(1.1, .1, .2, metal, x, by - .68, FRONT - .05); if (lit) { box(.04, 1.08, .03, dark, x, by, FRONT - .035); box(.78, .04, .03, dark, x, by + .16, FRONT - .035); box(.36, .3, .02, dark, x + (i % 2 ? .2 : -.18), by - .38, FRONT - .04, 0, .1); } }
    // pipes, cables and a dish
    for (const [x, y0] of [[-11.6, -.5], [-3.55, -.5], [4.75, .4], [11.5, .4]]) { cyl(.07, 7, metal, x, y0 - 3.5, FRONT - .02); for (let i = 0; i < 4; i++) cyl(.1, .1, dark, x, y0 - .8 - i * 1.7, FRONT - .02); }
    k.cable(V(-11.5, -.9, FRONT), V(-3.6, -1.05, FRONT), .16, .02, dark); k.cable(V(4.8, .1, FRONT), V(11.4, -.05, FRONT), .14, .02, dark);
    { const d = k.mesh(new THREE.SphereGeometry(.42, 22, 10, 0, 7, 0, 1), metal, 11.2, 1.75, -.7); d.rotation.set(.5, 0, 1.1); k.line(V(11.2, .9, -.8), V(11.25, 1.5, -.8), .035, dark); }
    // crane beam: hangs from a pivot high above, the simulation swings it
    { const { x, top, w, h } = A.plats[2], y = top - h / 2, by = 6.7;
      const g = k.group(x, top, 0, () => { box(w, h, .9, beamM, x, y, FRONT - .45); box(w, .08, 1.5, beamM, x, top - .04, .35); box(w, .08, 1.5, beamM, x, top - h + .04, .35); for (const e of [-1, 1]) k.line(V(x + e * 1.85, top, .35), V(x, by - .1, .35), .025, dark); cyl(.16, .5, dark, x, by, .35); box(.5, .3, .3, std(0xd9a12c, .5, .3, { grime: .5 }), x, by + .1, .35); k.line(V(x, by + .2, .35), V(x, 16, .35), .03, dark); });
      k.tick((t, dt, m) => { const c = m?.crane; if (c) { g.position.set(c.x, c.y, 0); g.rotation.z = c.a; } st.blood.movers[0] = { rest: (px, py) => { const c = Math.cos(-g.rotation.z), s = Math.sin(-g.rotation.z), dx = px - g.position.x, dy = py - g.position.y, X = c * dx - s * dy, Y = s * dx + c * dy; return Math.abs(X) < w / 2 + .15 && Y > -h - .3 && Y < 1.6 ? [x + X, top + Y] : null; } }; }); }
    // water tower
    plat(3, metal, lip); for (const x of [-10.1, -7.1]) box(.14, 3.5, .14, dark, x, 1.75, -.7); k.line(V(-10.1, .2, -.7), V(-7.1, 3.2, -.7), .035, dark); k.line(V(-7.1, .2, -.7), V(-10.1, 3.2, -.7), .035, dark);
    const wood = std(0x4d3a52, .7, 0, { pattern: 'plank', size: [30, .3], grime: .5 }); cyl(1.35, 2.5, wood, -8.7, 5.0, -2.6); k.mesh(new THREE.ConeGeometry(1.6, .95, 28), dark, -8.7, 6.7, -2.6); for (const x of [-9.6, -7.8]) for (const z of [-3.4, -1.8]) box(.13, 9, .13, dark, x, -.6, z); for (const y of [4.2, 5, 5.8]) { const t = k.mesh(new THREE.TorusGeometry(1.37, .03, 6, 40), dark, -8.7, y, -2.6); t.rotation.x = Math.PI / 2; }
    // AC unit with a working fan
    { const { x, top, h } = plat(4, metal, lip, 1.5), y = top - h / 2; k.mesh(new THREE.TorusGeometry(.36, .04, 8, 32), dark, x, y, FRONT + .01); const f = k.group(x, y, FRONT + .01, () => { for (let i = 0; i < 3; i++) box(.11, .66, .02, dark, x, y, FRONT + .01, i * 1.047); cyl(.09, .06, metal, x, y, FRONT + .02, 'z'); }); k.tick(t => { f.rotation.z = -t * 5; }); }
    // sign on the right roof
    plat(5, metal, lip); for (const x of [5.7, 10.3]) box(.15, 4.1, .15, dark, x, 2.9, -.9); box(5.2, 2.7, .25, dark, 8, 3.35, -1.25);
    const neon = (txt, font, col, w, h, x, y, z, kx) => { kx *= .62; const m = k.mesh(new THREE.PlaneGeometry(w, h), new THREE.MeshBasicMaterial({ transparent: true, depthWrite: false, fog: false, color: new THREE.Color(kx, kx, kx), map: canvasTex(1024, Math.round(1024 * h / w), (g, W, H) => { g.textAlign = 'center'; g.textBaseline = 'middle'; g.font = font; g.lineJoin = 'round'; g.shadowColor = col; g.shadowBlur = 34; g.strokeStyle = col; g.lineWidth = 13; g.strokeText(txt, W / 2, H / 2); g.shadowBlur = 0; g.strokeStyle = '#fff'; g.lineWidth = 4; g.strokeText(txt, W / 2, H / 2); }) }), x, y, z); m.castShadow = false; m.userData.loose = true; return [m.material, kx]; };
    const [n1, k1] = neon('LIMBO', '900 290px Arial Black, Arial', '#a56bff', 4.7, 1.7, 8, 3.65, -1.1, 2.1), [n2, k2] = neon('open till you drop', 'italic 700 104px Georgia, serif', '#3fe0ff', 4.6, .62, 8, 2.45, -1.1, 1.9);
    const p1 = k.point(0x9a62ff, 60, 8, 3.6, .8, 11); k.point(0x4fd0ff, 34, -10.6, 3.2, -1.5, 9); k.point(0xffa04a, 10, -7, -2, 2.6, 6);
    k.tick(t => { const f = flicker(t, 2), h = flicker(t, 5); n1.color.setScalar(k1 * (.92 + .08 * Math.sin(t * 40)) * f); n2.color.setScalar(k2 * h); p1.intensity = 60 * (.35 + .65 * f); });
    // lights strung between the roofs, far traffic between the towers, search lights
    const bulbs = [0x7fe9ff, 0xffc27a, 0xc79bff]; { const n = 15, a = V(-3.55, 5.2, -.95), b = V(4.75, 6.6, -.95), pos = []; k.cable(a, b, .75, .018, dark, 24); k.line(V(-3.55, 0, -.95), a, .045, dark); k.line(V(4.75, .9, -.95), b, .045, dark); for (let i = 1; i < n; i++) { const u = i / n, c = a.clone().lerp(b, u); c.y -= 4 * .75 * u * (1 - u) + .1; pos.push(c); } bulbs.forEach((c, j) => { const m = glow(c, 2.2); k.inst(new THREE.SphereGeometry(.07, 10, 8), m, Math.ceil((pos.length - j) / 3), (o, i) => o.position.copy(pos[i * 3 + j]), false); }); }
    for (const [y, z, v, c] of [[-1.2, -27, 5, 0xffe2b0], [1.4, -44, -7, 0xcfe4ff], [6.5, -43, 4, 0xffe2b0]]) k.drift({ n: 16, box: [-34, y, z, 34, y + .5, z + 1], v: [v, 0, 0], size: [.07, .12], long: 1.6, color: c, k: 2.2, op: .9 });
    [[-14, .3, 0], [13, -.25, 2]].forEach(([x, r, p]) => { const b = k.beam(x, -14, 34, 7, 0x8f9dff, .09, -58); b.geometry.translate(0, 24, 0); b.position.y = -14; k.live.add(b); k.tick(t => { b.rotation.z = r + Math.sin(t * .13 + p) * .3; }); });
    k.hemi(0x8f9cf0, 0x1c1638, .7); k.sun(0xdfe4ff, 2.6, -7, 15, 11); k.rim(0x62d8ff, 4, -7, 5, -9); k.rim(0xb27bff, 4, 8, 5, -9);
    // wet roofs mirror whatever shines above them
    { const mir = canvasTex(256, 128, (g, w, h) => { g.filter = 'blur(5px)'; g.translate(0, h); g.scale(1, -1); g.textAlign = 'center'; g.lineJoin = 'round'; g.strokeStyle = '#a56bff'; g.lineWidth = 7; g.font = '900 74px Arial Black, Arial'; g.strokeText('LIMBO', w / 2, 66, w - 30); g.strokeStyle = '#3fe0ff'; g.lineWidth = 5; g.font = 'italic 700 26px Georgia, serif'; g.strokeText('open till you drop', w / 2, 104, w - 30); });
      k.pool(8, .9, .1, 5.2, 2, 0xffffff, .55, mir); k.pool(8, .9, .3, 8, 2.6, 0x7a4fe0, .35); k.pool(-10.6, 0, -.2, 5, 2.4, 0x2f9ad0, .4); k.pool(-5.4, 0, .2, 4.4, 2, 0x5a6ad8, .22); k.pool(-8.6, 3.5, .2, 4, 2, 0x3fb4e0, .25); k.pool(8, 5, .2, 5, 2, 0x8f66ff, .28); }
    k.spr('soft', 8, 3.4, -1.9, 9, 0x7a48ff, .5, .55);
    k.drift({ n: 900, box: [-16, -6, -8, 16, 13, 5], v: [-2.6, -17, 0], size: [.25, .55], wide: .018, color: 0x9fb4ff, op: .38 });
    splashes(k, 110, [[0, 0], [1, 0], [3, 0], [4, .1], [5, 0]], 0xaebcff);
    k.mist(6, [-12, 12], [-5, -2.5], [-5.4, -4.6], [6, 10], 0x6f63c8, .17, .35); k.mist(3, [-6.4, -3.6], [1.2, 2], [-.9, -.6], [.7, 1.2], 0x9aa6e8, .1, .22);
  },

  train(st, k) {
    const { look, box, cyl, plat, A } = k, SPEED = 26;
    look.fog = [0xe2a47c, 34, 150]; look.exposure = .95; look.grade = { lift: 0x120818, sat: 1.12, con: 1.1, vig: .9 };
    k.env({ top: 0x6b6fa0, bottom: 0x3a2320, panels: [[-10, 3, -9, 9, 6, 0xffb066, 10], [6, 9, 6, 8, 3, 0xaab6ff, 3]] }, .7);
    k.backdrop('#4d5a94', '#e79a78', '#ffd79a', -110, 8); k.spr('soft', -13, 3.2, -90, 62, 0xffb35c, 1.1, .8); k.mesh(new THREE.CircleGeometry(4.4, 48), new THREE.MeshBasicMaterial({ color: new THREE.Color(0xffe2ad).multiplyScalar(2.2), fog: false }), -13, 3.4, -88).castShadow = false;
    // the world outside rushes by: every layer is built once, shown twice and wrapped. Nearer is faster.
    const land = new THREE.Group(); k.live.add(land);
    const pass = (width, speed, fn) => { const a = k.group(0, 0, 0, fn), b = a.clone(), m = new THREE.Group(); a.position.x = -width / 2; b.position.x = width / 2; m.add(a, b); land.add(m); k.tick(t => { m.position.x = width / 2 - mod(t * speed, width); }); return m; };
    const mesa = (z, n, h0, c, W, v) => pass(W, v, () => { const m = std(c, 1, 0, { pattern: 'strata', grime: .5, chan: 'none' }); for (let i = 0; i < n; i++) { const w = rnd(5, 12), h = rnd(3, 8) * h0, g = lathe([[w * .72, 0], [w * .56, h * .45], [w * .48, h * .5], [w * .45, h * .96], [w * .4, h], [0, h]], 40), e = k.mesh(g, m, -W / 2 + (i + .5) * W / n + rnd(-3, 3), -6, z + rnd(-4, 4)); { const p = g.attributes.position, q = rnd(9); for (let j = 0; j < p.count; j++) { const x = p.getX(j), z = p.getZ(j), a = Math.atan2(z, x), f = 1 + .13 * Math.sin(a * 7 + q) + .07 * Math.sin(a * 17 + q * 3) + .05 * Math.sin(a * 31 + q); p.setX(j, x * f); p.setZ(j, z * f); } g.computeVertexNormals(); } e.scale.z = .5; e.rotation.y = rnd(3); e.castShadow = false; } });
    mesa(-72, 9, 1.9, 0xa56a68, 110, 1.3); mesa(-48, 9, 1.25, 0x7d4a4c, 100, 3); mesa(-30, 7, .72, 0x55323a, 90, 7);
    const strip = (z0, z1, y, v, c) => { const m = std(c, 1, 0, { grime: .5, chan: 'none' }), e = k.group(0, 0, 0, () => { k.mesh(new THREE.PlaneGeometry(260, z1 - z0), m, 0, y, (z0 + z1) / 2).rotation.x = -Math.PI / 2; }); e.traverse(o => { o.castShadow = false; }); land.add(e); k.tick(t => { m.userData.u.uScroll.value = mod(t * v, 6400); }); };
    strip(-180, -40, -5.8, 3, 0xa56b4c); strip(-40, -13, -5.75, 9, 0x99633f); strip(-13, 7, -5.68, SPEED, 0x8c5a40);
    const bush = std(0x7a5238, 1, 0, { body: true, grime: .5 }), sage = std(0x8a7a4a, 1, 0, { body: true, grime: .6 });
    const clump = mergeGeometries([[0, .5, 0, .62], [.6, .3, .1, .44], [-.62, .34, -.1, .48], [.18, .36, .5, .42], [-.2, .72, .1, .4]].map(([x, y, z, r]) => lumpy(r, .4, 1).translate(x, y, z)));
    pass(70, SPEED, () => { for (const [m, n] of [[bush, 60], [sage, 46]]) k.inst(clump, m, n, o => { const s = rnd(.18, .5) * (m === bush ? .6 : 1); o.position.set(rnd(-35, 35), -5.7, rnd(-13, -4)); o.scale.set(s * 1.5, s, s); o.rotation.y = rnd(6); }, false); });
    pass(80, 9, () => { for (const [m, n] of [[bush, 26], [sage, 60]]) k.inst(clump, m, n, o => { const s = rnd(.4, .95); o.position.set(rnd(-40, 40), -5.76, rnd(-34, -14)); o.scale.set(s * 1.7, s * .9, s); o.rotation.y = rnd(6); }, false); });
    const pole = std(0x3f2a2c, .9, 0, { body: true }), wire = std(0x2c2024, .8, 0, { body: true });
    pass(72, SPEED, () => { for (let i = 0; i < 4; i++) { const x = -36 + i * 18; box(.22, 15, .22, pole, x, 0, -9); for (const y of [6.3, 5.6]) box(2.2, .14, .14, pole, x, y, -9).rotation.y = .9; for (const [dz, y] of [[-.7, 6.42], [.7, 6.42], [0, 5.72]]) k.cable(V(x + dz * .6, y, -9 - dz), V(x + 18 + dz * .6, y, -9 - dz), .5, .018, wire); } });
    // track
    const rail = std(0x9a94a0, .22, .9, { grime: .5 }), ballast = std(0x6b4a3c, 1, 0, { grime: .75, chan: 'none' });
    { const g = k.group(0, 0, 0, () => { box(90, .16, .1, rail, 0, -4.8, .95); box(90, .16, .1, rail, 0, -4.8, -.95); box(90, .6, 5, ballast, 0, -5.38, 0); }); land.add(g); k.tick(t => { rail.userData.u.uScroll.value = ballast.userData.u.uScroll.value = mod(t * SPEED, 6400); }); }
    pass(41, SPEED, () => k.inst(new RoundedBoxGeometry(.32, .16, 3, 1, .03), std(0x4b3328, .9, 0, { body: true }), 50, (o, i) => o.position.set(-20.5 + i * .82, -4.98, 0)));
    // cars
    const teal = std(0x2a8a8c, .5, .35, { pattern: 'corrugated', size: [.42, 1], grime: .62 }), slate = std(0x566083, .5, .35, { pattern: 'corrugated', size: [.42, 1], grime: .6 }), dark = std(0x3a3440, .6, .3, { grime: .6 }), under = std(0x4d4450, .62, .35, { pattern: 'panel', size: [1.2, .62], grime: .7 }), lip = std(0xffe0a6, .5, .1, { grime: .5 }), tank = std(0xcfc7bd, .28, .7, { pattern: 'panel', size: [1.6, .8], grime: .5 }), wood = std(0x7d5234, .8, 0, { pattern: 'plank', size: [3, .3], grime: .5 });
    const cont = (i, m) => { const { x, top, w, h } = plat(i, m, lip); for (const e of [-1, 1]) box(.16, h, .12, dark, x + e * (w / 2 - .06), top - h / 2, FRONT); box(w, .16, .12, dark, x, top - h + .05, FRONT); for (const e of [-.18, .18]) { box(.05, h - .3, .05, dark, x + w / 2 + .02, top - h / 2, e); } };
    const wheels = [], bogie = x => { box(2.7, .34, 1.9, dark, x, -3.75, 0); for (const e of [-.85, .85]) wheels.push(x + e); for (const e of [-.85, 0, .85]) box(.34, .5, .2, dark, x + e, -3.95, 1.12); };
    cont(0, teal); box(9, .5, 2, under, -7.8, -3.1, 0); bogie(-10.6); bogie(-5.1); cont(1, slate);
    plat(2, wood, lip); box(7.2, .5, 2, under, 1, -2.2, 0); box(7, .7, 1.6, under, 1, -2.9, 0); for (let i = 0; i < 7; i++) box(.12, 1.3, .1, dark, -2.2 + i * 1.07, -2.5, 1.02); bogie(-1.3); bogie(3.4);
    { const { x, top, w, h } = A.plats[3], m = std(0x9a6a3c, .8, 0, { pattern: 'plank', size: [2, .24], grime: .5 }); box(w, h, 1.7, m, x, top - h / 2, .2); for (const e of [-1, 1]) box(.1, h + .02, 1.74, dark, x + e * (w / 2 - .12), top - h / 2, .2); }
    // tanker: the round body stands in for its box collider, whose top is the walkway
    { const { x, w } = A.plats[5]; cyl(1.35, 6.0, tank, x, -1.55, 0, 'x'); for (const e of [-1, 1]) k.mesh(new THREE.SphereGeometry(1.35, 32, 20), tank, x + e * 3.0, -1.55, 0).scale.x = (w / 2 - 3) / 1.35; for (const y of [6.4, 8.7, 11]) k.mesh(new THREE.TorusGeometry(1.37, .05, 8, 48), dark, y, -1.55, 0).rotation.y = Math.PI / 2; box(7.4, .4, 1.9, under, x, -3.1, 0); bogie(6.6); bogie(10.9); }
    plat(4, dark, lip, 1.5); cyl(.42, .3, dark, 8.7, -.05, -.3);
    for (const [i, b] of [[6, -1.5], [7, -.2]]) { const { x: a, top: y, w } = plat(i, wood, lip); for (const e of [-1, 1]) box(.16, y - b, .16, dark, a + e * (w / 2 - .25), (y + b) / 2, -.85); k.line(V(a - w / 2 + .25, b + .3, -.85), V(a + w / 2 - .25, y - .3, -.85), .035, dark); k.line(V(a + w / 2 - .25, b + .3, -.85), V(a - w / 2 + .25, y - .3, -.85), .035, dark); }
    for (const [x, y] of [[-3.3, -2.95], [4.95, -2.95]]) { box(.9, .16, .24, dark, x, y, .1); k.chain(x - .3, y - .5, y - .1, .3, dark); }
    // wheels with spokes, so you can see them turn
    { const iron = std(0x2e2a33, .5, .7, { body: true, grime: .5 }), shine = std(0x9b97a0, .22, .9, { body: true, grime: .3 }), spin = k.flock(wheels.length, () => { k.mesh(new THREE.TorusGeometry(.44, .07, 8, 30), shine, 0, 0, .06); cyl(.4, .1, iron, 0, 0, -.06, 'z'); for (let i = 0; i < 4; i++) box(.08, .82, .08, shine, 0, 0, .02, i * Math.PI / 4); cyl(.13, .26, iron, 0, 0, .06, 'z'); box(.16, .2, .1, iron, .2, .2, .06, .78); }); k.tick(t => wheels.forEach((x, i) => spin(i, x, -4.25 + .012 * Math.sin(t * 31 + i), 1, -t * 19 + i))); }
    // signal bar: stands beside the track, sweeps past at head height
    { const yel = std(0xf2c230, .5, .1, { grime: .3 }), blk = std(0x17171b, .6), lampM = glow(0xffd27a, 3), s = A.movers[0]; let halo;
      const g = k.group(0, 0, 0, () => { box(.24, 12, .24, pole, 0, -.6, -2.4); box(.2, .2, 3.2, pole, 0, 5.35, -.9); k.line(V(0, 5.3, .15), V(0, 4.85, .15), .035, dark); for (let i = 0; i < 5; i++) box(s.w, s.h / 5 + .01, .8, i % 2 ? blk : yel, 0, s.y + s.h / 2 - (i + .5) * s.h / 5, .15, 0, .02); k.mesh(new THREE.SphereGeometry(.12, 16, 12), lampM, 0, 5.2, .75).castShadow = false; halo = k.spr('soft', 0, 5.2, .8, 1.8, 0xffc45c, 1.2);
        k.inst(new THREE.BoxGeometry(1, .012, .012), new THREE.MeshBasicMaterial({ color: 0xffe9c0, transparent: true, opacity: .5 }), 26, o => { const L = rnd(.8, 3.4); o.scale.x = L; o.position.set(.2 + L / 2, rnd(s.y - s.h / 2, s.y + s.h / 2), rnd(-.2, .5)); }, false); });
      // warning lamps on the train itself, lit before the bar arrives
      const amber = glow(0xffa21c, 1), base = amber.color.clone(), sprs = [], ls = []; for (const [x, y, z] of [[9.35, 3.6, -.7], [-11.4, 2.7, -.7]]) { box(.1, 1.7, .1, dark, x, y + .85, z); cyl(.16, .1, dark, x, y + 1.72, z); k.mesh(new THREE.SphereGeometry(.17, 18, 12), amber, x, y + 1.88, z).castShadow = false; cyl(.1, .06, dark, x, y + 2.06, z); sprs.push(k.spr('soft', x, y + 1.88, z + .3, 5.5, 0xffa21c, 1.4, 0)); ls.push(k.point(0xffa63a, 0, x, y + 1.7, .8, 9)); }
      k.tick((t, dt, m) => { const q = m?.signal; g.visible = !!q?.active; if (q) g.position.x = q.x; const on = q && (q.warn || q.active) ? .5 + .5 * Math.sign(Math.sin(t * 18)) : 0; amber.color.copy(base).multiplyScalar(.25 + on * 5); sprs.forEach(s => { s.material.opacity = on * .9; }); ls.forEach(l => { l.intensity = on * 30; }); if (halo) halo.material.opacity = .6 + .4 * Math.sin(t * 40);
        // the lamps can be out of the picture, so the whole train and every fighter flash amber from the side it comes from
        const back = k.stage.lights.rims[1], edge = shared.uRimC.value[1]; back.color.set(on ? 0xffa21c : 0x9aa0ff); back.intensity = on ? 9 : 1.5; edge.copy(back.color).multiplyScalar(on ? 5 : 1.2); }); }
    k.hemi(0xb9b4ff, 0x7a4630, 1.0); k.sun(0xffcb92, 3.4, -13, 9, 9, 17); k.rim(0xffa052, 5.2, -9, 4, -9); k.rim(0x9aa0ff, 1.5, 9, 7, -6);
    // the ride: the land bobs and leans a touch against the train
    k.tick(t => { land.position.y = Math.sin(t * 5.1) * .02 + Math.sin(t * 1.7) * .035; land.rotation.z = Math.sin(t * 1.3) * .0016; });
    k.drift({ n: 260, box: [-20, -5.6, -14, 20, -4.3, 4], v: [-30, 0, 0], size: [.5, 1.7], wide: .012, color: 0xffd6a8, op: .3 }); k.drift({ n: 90, box: [-18, -4, -7, 18, 9, 5], v: [-24, .4, 0], size: [.012, .03], long: 16, wide: .35, color: 0xffd9a8, op: .32 });
    k.mist(16, [-17, 17], [-6, -4.4], [-6, 2.4], [2.5, 6], 0xf2bd94, .2, -15);
  },

  sawmill(st, k) {
    const { look, box, cyl, plat, A } = k;
    look.fog = [0xb4c4da, 30, 88]; look.exposure = .86; look.grade = { lift: 0x040b1c, sat: 1.2, con: 1.14, vig: .85 }; look.bloom = .22; look.edge = .9;
    k.env({ top: 0xdde9f5, bottom: 0x8fa2b8, panels: [[0, 12, 2, 12, 5, 0xffffff, 3]] }, .32);
    k.backdrop('#6f8fbd', '#c9d3e2', '#ffe2bd', -70, 8); k.spr('soft', -17, 5, -62, 58, 0xffc27a, 1, .85);
    const pine = (z, n, s0, c) => { const m = std(c, .95, 0, { snow: .75, grime: .3, chan: 'none', sway: .012 }), geo = lathe([[0, 1], [.045, .92], [.13, .82], [.07, .82], [.18, .68], [.1, .68], [.235, .52], [.13, .52], [.29, .35], [.17, .35], [.34, .18], [.21, .18], [.4, 0], [0, 0]], 34); { const p = geo.attributes.position; for (let j = 0; j < p.count; j++) { const x = p.getX(j), z = p.getZ(j), a = Math.atan2(z, x), f = 1 + .16 * Math.sin(a * 9 + p.getY(j) * 9) + .09 * Math.sin(a * 21); p.setX(j, x * f); p.setZ(j, z * f); p.setY(j, p.getY(j) - .05 * Math.hypot(x, z) * (1 + Math.sin(a * 9 + p.getY(j) * 9))); } geo.computeVertexNormals(); } k.inst(geo, m, n, (o, i) => { const h = rnd(7, 12) * s0; o.scale.set(h * .62, h, h * .62); o.position.set(-34 + i * 68 / n + rnd(-1.2, 1.2), -2.6, z + rnd(-3, 3)); o.rotation.y = rnd(6); }, false); };
    pine(-40, 34, 1.6, 0x4d6670); pine(-24, 24, 1.3, 0x35505a); pine(-13, 15, 1.0, 0x26414a);
    const snow = std(0xdfe9f3, .95, 0, { snow: 1, grime: .1 }), dirt = std(0x54433b, .95, 0, { snow: 1, grime: .5 }), wood = std(0x8a5a35, .8, 0, { pattern: 'plank', size: [2.6, .28], grime: .5, snow: .85 }), beamW = std(0x5d3d27, .85, 0, { pattern: 'plank', size: [6, .5], grime: .5, snow: .5 }), bark = std(0x5a4030, .9, 0, { pattern: 'bark', grime: .5, snow: .9 }), steel = std(0xaab4bd, .3, .9, { grime: .35, all: true }), dark = std(0x2b3036, .5, .6, { grime: .4, snow: .5 }), orange = std(0xf07a1c, .5, .2, { grime: .5, snow: .4 }), plank = std(0x6b4a33, .85, 0, { pattern: 'plank', size: [30, .34], grime: .55, snow: .4 });
    box(90, 10, 30, dirt, 0, -7.8, -17).castShadow = false;
    for (const i of [0, 1]) { const { x, w, h } = A.plats[i]; box(w, h, D, dirt, x, -h / 2 - .12, 0); box(w + .12, .34, D + .14, snow, x, -.13, 0, 0, .16); k.inst(lumpy(1, .12, 2), snow, Math.round(w * 1.6), (o, i) => { o.position.set(x - w / 2 + .2 + i / 1.6, -.14, FRONT - .02); o.scale.set(rnd(.35, .6), rnd(.13, .3), .12); }); }
    // timber holds the banks, icicles hang under every edge
    for (const i of [0, 1]) { const { x, w } = A.plats[i]; for (let y = 0; y < 4; y++) box(w - .1, .62, .16, plank, x, -.95 - y * .68, FRONT + .01, rnd(-.004, .004)); for (let j = 0; j <= 5; j++) box(.26, 3.6, .3, beamW, x - w / 2 + .3 + j * (w - .6) / 5, -2.4, FRONT + .06); }
    { const ice = new THREE.MeshStandardMaterial({ color: 0xcfe6f5, roughness: .12, transparent: true, opacity: .8 }), spots = []; for (const [i, y] of [[0, -.3], [1, -.3], [5, -.28], [6, -.28], [7, -.22], [4, -.86]]) { const p = A.plats[i]; for (let j = 0; j < p.w * 2.6; j++) spots.push([p.x + rnd(-.49, .49) * p.w, p.top + y, FRONT + (i < 2 ? .1 : -.08), rnd(.1, .42)]); } k.inst(new THREE.ConeGeometry(.035, 1, 7).rotateX(Math.PI).translate(0, -.5, 0), ice, spots.length, (o, i) => { const [x, y, z, h] = spots[i]; o.position.set(x, y, z); o.scale.set(.6 + h * 1.6, h, .6 + h * 1.6); }, false); }
    // a cabin between the pines, somebody is home
    { const x = 4.4, z = -15.5; box(4.4, 2.6, 3, plank, x, -1.4, z); for (const s of [-1, 1]) box(3.1, .2, 3.6, snow, x + s * 1.2, .6, z, -s * .62, .08); box(.5, 1.4, .5, dark, x + 1.2, 1.4, z); const w = glow(0xffb45c, 1.3); for (const e of [-1.1, .5]) { box(.7, .7, .06, w, x + e, -1.2, z + 1.53).castShadow = false; box(.76, .06, .1, dark, x + e, -1.2, z + 1.55); box(.06, .76, .1, dark, x + e, -1.2, z + 1.55); } k.spr('soft', x - .3, -1.2, z + 1.9, 5, 0xffb45c, .35); const hold = 8; for (let i = 0; i < hold; i++) { const s = k.spr('smoke', x + 1.2, 2, z, 1, 0xf4f8fc, 1, .5); k.live.add(s); s.userData.loose = true; k.tick(t => { const a = mod(t * .09 + i / hold, 1); s.position.set(x + 1.2 + a * a * 3.4 + Math.sin(a * 9 + i) * .12, 2.1 + a * 5, z); s.scale.setScalar(.7 + a * 3); s.material.opacity = .5 * Math.sin(a * Math.PI) ** .7; }); } }
    // saw pit
    box(4.6, 4, .4, beamW, .3, -2.3, -1.2);
    const clean = std(0xaab4bd, .3, .9, { grime: .35, chan: 'none' }), blade = (x, y, r, z, rot, mat = steel) => { const sh = new THREE.Shape(), n = 30; for (let i = 0; i < n; i++) { const a = i / n * 6.283 + rot, b = a + .16, c = a + .2; sh[i ? 'lineTo' : 'moveTo'](Math.cos(a) * r * .9, Math.sin(a) * r * .9); sh.lineTo(Math.cos(b) * r, Math.sin(b) * r); sh.lineTo(Math.cos(c) * r * .9, Math.sin(c) * r * .9); } for (let i = 0; i < 5; i++) { const a = i / 5 * 6.283 + rot, h = new THREE.Path(); h.absarc(Math.cos(a) * r * .55, Math.sin(a) * r * .55, r * .075, 0, 7); sh.holes.push(h); } k.mesh(new THREE.ExtrudeGeometry(sh, { depth: .05, bevelEnabled: true, bevelSize: .01, bevelThickness: .01 }), mat, x, y, z); cyl(r * .2, .22, orange, x, y, z, 'z'); cyl(r * .07, .3, dark, x, y, z, 'z'); for (let i = 0; i < 4; i++) { const a = i / 4 * TAU; cyl(r * .025, .26, dark, x + Math.cos(a) * r * .14, y + Math.sin(a) * r * .14, z, 'z'); } };
    const saw = A.hazards[0], big = k.group(saw.x, saw.y, 0, () => { blade(saw.x, saw.y, saw.r, .15, 0); blade(saw.x, saw.y, saw.r, -.6, .1); }), small = k.group(6.9, 1.6, 0, () => blade(6.9, 1.6, .85, -1.32, .2, clean));
    k.tick(t => { big.rotation.z = t * saw.spin; small.rotation.z = -t * 1.1; st.blood.movers[0] = spun(saw.x, saw.y, saw.r + .15, big); }); box(4.6, .5, .5, orange, .3, -1.9, .75);
    k.stain(() => { for (let i = 0; i < 46; i++) { const a = rnd(.1, 2.3), d = 1.75 * Math.sqrt(rnd(.12, 1)); st.blood.put(.35 + Math.cos(a) * d, -.35 + Math.sin(a) * d, rnd(.08, .34), rnd(.05, .13), a + 1.2 + rnd(.4), false, 1.2); } st.blood.put(.4, -1.2, .8, .35); st.blood.pool(.4, -1.75, 1.2, 6); });
    // log pile
    const rings = new THREE.MeshStandardMaterial({ roughness: .8, map: canvasTex(256, 256, g => { g.fillStyle = '#d7a871'; g.fillRect(0, 0, 256, 256); g.strokeStyle = 'rgba(120,70,30,.55)'; for (let i = 6; i < 125; i += rnd(7, 13)) { g.lineWidth = rnd(1, 3.5); g.beginPath(); g.ellipse(128 + rnd(4), 128, i, i * rnd(.94, 1), 0, 0, 7); g.stroke(); } }) });
    const log = (x, y, r) => { cyl(r, D + .3, bark, x, y, 0, 'z'); k.mesh(new THREE.CircleGeometry(r * .93, 28), rings, x, y, FRONT + .16, rnd(6)).castShadow = false; };
    for (let i = 0; i < 4; i++) log(-10.72 + i * 1.08, .47, .54); for (let i = 0; i < 3; i++) log(-10.18 + i * 1.08, 1.41, .54);
    // hanging log bundle
    { const { x, top, w } = A.plats[4]; for (const [y, z] of [[top - .6, .33], [top - .6, -.36], [top - .3, 0]]) cyl(.3, w, bark, x, y, z, 'x'); for (const e of [-1.4, 1.4]) { k.chain(x + e, top, 14, .1, dark); k.mesh(new THREE.TorusGeometry(.62, .035, 8, 32), dark, x + e, top - .48, 0).rotation.y = Math.PI / 2; } }
    // shed
    plat(5, wood, beamW); for (const x of [4.9, 7.7, 10.5]) box(.3, 3, .3, beamW, x, 1.4, -.8); k.line(V(4.9, 1.7, -.8), V(6.2, 2.8, -.8), .09, beamW); k.line(V(10.5, 1.7, -.8), V(9.2, 2.8, -.8), .09, beamW); box(5.6, 2.8, .2, plank, 7.7, 1.3, -1.5);
    plat(6, wood, beamW); for (const x of [7.6, 10.8]) box(.24, 2.7, .24, beamW, x, 4.4, -.8);
    { const { x, top } = plat(7, wood, beamW); for (const e of [-.9, .9]) k.chain(x + e, top, 14, 0, dark); }
    const lampM = glow(0xffc983, 2.4), lamp = k.group(5.4, 2.95, .2, () => { k.line(V(5.4, 2.95, .2), V(5.4, 2.7, .2), .015, dark); k.mesh(new THREE.SphereGeometry(.14, 16, 12), lampM, 5.4, 2.52, .2).castShadow = false; k.mesh(new THREE.ConeGeometry(.24, .14, 18, 1, true), dark, 5.4, 2.7, .2); }), pl = k.point(0xffb566, 16, 5.4, 2.4, .6, 6);
    k.tick(t => { lamp.rotation.z = Math.sin(t * 1.4) * .16 + Math.sin(t * 2.3) * .05; pl.position.x = 5.4 + lamp.rotation.z * .5; pl.intensity = 16 * (.92 + .08 * Math.sin(t * 23) * Math.sin(t * 7)); });
    k.hemi(0xa9c6ff, 0x5f7ba6, .72); k.sun(0xffd6a0, 3.7, -13, 10.5, 8.5, 16); k.rim(0xffc98a, 3.4, -9, 4, -8); k.rim(0x9cc4ff, 1.8, 8, 6, -7);
    [[-9, .62, 3.4, .13], [-3.5, .6, 2.2, .1], [3.4, .58, 3.2, .09]].forEach(([x, r, w, op], i) => { const b = k.beam(x, -6, 18, w, 0xffd29a, op, -9 + i); b.rotation.z = r; k.live.add(b); k.tick(t => { b.material.opacity = op * (.75 + .25 * Math.sin(t * .4 + i * 2)); }); });
    k.drift({ n: 520, box: [-15, -3.5, -12, 15, 13, 5], v: [-.9, -1.3, 0], size: [.016, .05], op: .85, wobble: .35 }); k.drift({ n: 260, box: [-24, -4, -30, 24, 20, -12], v: [-1.2, -1.5, 0], size: [.03, .07], op: .7, wobble: .5 }); k.drift({ n: 26, box: [-13, -3, 5, 13, 12, 9], v: [-1.8, -2.2, 0], size: [.035, .07], op: .5, wobble: .4 });
    k.mist(9, [-15, 15], [-2.2, 1], [-9, -4], [6, 11], 0xeef4fa, .16, -.5);
  },

  orbit(st, k) {
    const { look, box, cyl, plat, A } = k;
    look.fog = [0x020308, 900, 1000]; look.exposure = 1; look.grade = { lift: 0x02060e, sat: 1.12, con: 1.12, vig: 1 };
    k.env({ top: 0x1a2636, bottom: 0x05070c, panels: [[-8, 7, 5, 8, 2, 0xeaf4ff, 12], [9, 0, -8, 9, 9, 0x4aa8ff, 5], [6, 8, 5, 5, 1.2, 0xffd9a0, 8]] }, .8);
    k.backdrop('#020308', '#03060e', '#050a16', -140, 8, (g, w, h) => { for (let i = 0; i < 900; i++) { g.fillStyle = `rgba(${200 + rnd(55)},${215 + rnd(40)},255,${rnd(.2, 1)})`; const r = rnd() < .04 ? 1.7 : rnd(.35, .95); g.beginPath(); g.arc(rnd(w), rnd(h), r, 0, 7); g.fill(); } }).scale.set(1.5, 1.5, 1);
    // planet: turns under its clouds
    const pl = new THREE.Mesh(new THREE.SphereGeometry(30, 96, 64), new THREE.ShaderMaterial({ fog: false, uniforms: { uTime: shared.uTime, uNoise: shared.uNoise }, vertexShader: 'varying vec3 n,p,v;void main(){n=normalize(normalMatrix*normal);p=position/30.;vec4 m=modelViewMatrix*vec4(position,1.);v=normalize(-m.xyz);gl_Position=projectionMatrix*m;}',
      fragmentShader: `varying vec3 n,p,v; uniform float uTime; ${NOISE} float fb(vec3 q){float a=0.,s=.5;for(int i=0;i<6;i++){a+=vn(q)*s;q=q*2.05+1.7;s*=.5;}return a;} vec3 turn(vec3 q,float a){float c=cos(a),s=sin(a);return vec3(c*q.x-s*q.z,q.y,s*q.x+c*q.z);}
        void main(){float l=max(dot(n,normalize(vec3(-.65,.62,.42))),0.);vec3 P=turn(p,uTime*.004),Q=turn(p,uTime*.0065);float land=smoothstep(.5,.56,fb(P*3.2+9.));vec3 c=mix(vec3(.015,.09,.22),mix(vec3(.05,.13,.06),vec3(.3,.23,.13),fb(P*7.)),land);float cl=smoothstep(.48,.72,fb(Q*vec3(4.,8.,4.)+fb(Q*5.)*1.4));c=mix(c,vec3(.9),cl*.85);c*=l*.62+.002;float f=pow(1.-max(dot(n,v),0.),3.);c+=vec3(.2,.55,1.)*f*(l*1.7+.03);gl_FragColor=vec4(c,1.);}` }));
    pl.position.set(17, -15, -88); pl.renderOrder = 30; k.live.add(pl); pl.userData.slow = true; k.spr('soft', 6, 1, -118, 90, 0x2f7dff, .5, .5);
    const hull = std(0x7f8b98, .42, .35, { pattern: 'panel', size: [1.5, .95], grime: .4 }), back = std(0x4b5764, .5, .5, { pattern: 'panel', size: [1.9, 1.3], grime: .45, chan: 'g' }), dark = std(0x1c2229, .45, .7, { grime: .4 }), lip = std(0xf5b52c, .45, .1, { grime: .45 }), white = std(0x97a3b0, .4, .2, { pattern: 'panel', size: [.8, .6], grime: .35 });
    // back wall in segments, windows between them
    for (const [x, w] of [[-12.4, 4.4], [-3.6, 1.0], [4.4, .9]]) { box(w, 15, .5, back, x, 4.5, -3.2); box(.18, 15, .24, dark, x - w / 2, 4.5, -2.9); box(.18, 15, .24, dark, x + w / 2, 4.5, -2.9); }
    box(18, 1.8, .6, back, -3.6, -.6, -3.2); box(18, 2.2, .6, back, -3.6, 9.8, -3.2); box(17.5, .16, .3, dark, -3.6, .4, -2.95); box(17.5, .16, .3, dark, -3.6, 8.6, -2.95);
    for (const x of [-9.2, -6.7, -1.3, 1.6]) box(.1, 8.4, .14, dark, x, 4.5, -3.05); for (const y of [3.1, 5.9]) box(13, .1, .14, dark, -3.4, y, -3.05);
    // breach: torn plates on the right
    const torn = std(0x8894a0, .4, .5, { grime: .5 }); torn.side = THREE.DoubleSide;
    for (let i = 0; i < 15; i++) { const a = i / 15 * 6.283, h = rnd(1.1, 2.3), sh = new THREE.Shape([[-.55, 0], [.55, 0], [rnd(-.2, .4), h]].map(p => new THREE.Vector2(...p))); const m = k.mesh(new THREE.ShapeGeometry(sh), torn, 8.9 + Math.cos(a) * 4.3, 4.4 + Math.sin(a) * 4.6, -2.9, a + Math.PI / 2 + rnd(-.3, .3)); m.rotation.x = rnd(-.5, .5); }
    k.mesh(new THREE.TorusGeometry(4.75, .5, 6, 15), back, 8.9, 4.4, -3.2).scale.y = 1.06; box(4, 3, .5, back, 13.4, 10, -3.2); box(4, 3, .5, back, 13.4, -1.2, -3.2);
    // live cables spit sparks
    for (let i = 0; i < 7; i++) { const a = rnd(6.28), p = V(8.9 + Math.cos(a) * 4.4, 4.4 + Math.sin(a) * 4.6, -2.7), q = p.clone().add(V(-Math.cos(a) * rnd(.6, 1.4), -Math.sin(a) * rnd(.6, 1.4), rnd(.1, .5))), g = k.group(p.x, p.y, p.z, () => k.cable(p, q, .15, .03, dark, 8)), s = k.spr('flash', q.x, q.y, q.z, .5, 0x9fdcff, 1.4), h = k.spr('soft', q.x, q.y, q.z, 1.5, 0x6fc4ff, .8); k.live.add(s, h); const ph = rnd(20);
      k.tick(t => { g.rotation.z = Math.sin(t * 1.3 + ph) * .12; const c = Math.cos(g.rotation.z), d = Math.sin(g.rotation.z), X = q.x - p.x, Y = q.y - p.y; s.position.set(p.x + c * X - d * Y, p.y + d * X + c * Y, q.z); h.position.copy(s.position); const b = Math.sin(t * 2.1 + ph) * Math.sin(t * .77 + ph * 2) > .35 && Math.sin(t * 61 + ph) > -.2 ? 1 : 0; s.material.opacity = b; h.material.opacity = b * .8; s.material.rotation = Math.floor(t * 20) * 2.4; s.scale.setScalar(.35 + .3 * Math.abs(Math.sin(t * 37 + ph))); }); }
    for (const i of [0, 1]) plat(i, hull, lip); const jets = [];
    for (const i of [2, 3, 4, 5, 6]) { const { x, top: y } = plat(i, white, lip); for (const e of [-1, 1]) { const b = k.beam(x + e, y - 1.35, y - .5, .42, 0x58c6ff, .9, .2); b.rotation.z = Math.PI; k.live.add(b); jets.push([b, k.spr('soft', x + e, y - .6, .25, .7, 0x58c6ff, .8), y - .5]); k.live.add(jets.at(-1)[1]); cyl(.17, .16, dark, x + e, y - .46, .2); } }
    k.tick(t => jets.forEach(([b, s, y], i) => { const f = .82 + .18 * Math.sin(t * 27 + i * 2.3) * Math.sin(t * 11 + i); b.scale.y = f; b.position.y = y - .425 * f; b.material.opacity = .9 * f; s.material.opacity = f; }));
    for (const x of [-10.6, -6.2, -2.2]) box(1.6, .1, .06, glow(0xd9efff, 1.7), x, -.62, FRONT + .01).castShadow = false;
    box(9, .12, .3, glow(0xeaf6ff, 2.4), -6.5, 8.2, -1.2).castShadow = false; k.point(0xe4f1ff, 26, -6.5, 7.6, 1.2, 14);
    // alarm lamp sweeps round
    { const m = glow(0xffb04a, 5), c = m.color.clone(), l = k.point(0xffb04a, 16, 3.9, 8.6, 2.2, 9), s = k.spr('soft', 4.4, 8.1, -2.6, 2.4, 0xffb04a, 1.6), w = k.spr('soft', 4.4, 8.1, -2.5, 1, 0xffb04a, .7); k.live.add(s, w); box(.4, .24, .24, m, 4.4, 8.1, -2.7); k.tick(t => { const a = t * 3.2, f = .35 + .65 * Math.max(0, Math.cos(a)); m.color.copy(c).multiplyScalar(f); l.intensity = 20 * f; s.material.opacity = f; const q = Math.sin(a); w.scale.set(1 + 9 * Math.abs(q), 1.3, 1); w.position.x = 4.4 + q * 3; w.material.rotation = 0; w.material.opacity = .55 * Math.abs(q); }); }
    // screens on the wall and debris on its way out
    { const scr = canvasTex(256, 128, (g, w, h) => { g.fillStyle = '#04141c'; g.fillRect(0, 0, w, h); g.strokeStyle = '#59d8ff'; g.lineWidth = 3; g.beginPath(); for (let x = 0; x < w; x += 4) g.lineTo(x, 64 + Math.sin(x * .09) * 20 * Math.exp(-((x - 128) ** 2) / 5000) + rnd(-3, 3)); g.stroke(); g.fillStyle = '#59d8ff'; for (let i = 0; i < 9; i++) g.fillRect(10, 8 + i * 5, rnd(20, 90), 2); g.font = '800 24px Arial'; g.fillStyle = '#ffc04a'; g.fillText('HULL OPEN', 104, 30); }); scr.wrapS = THREE.RepeatWrapping; const m = new THREE.MeshBasicMaterial({ map: scr, color: new THREE.Color(1.3, 1.3, 1.3) }); box(1.7, 1, .12, dark, -11.9, 1.6, -2.9); k.mesh(new THREE.PlaneGeometry(1.5, .8), m, -11.9, 1.6, -2.82).castShadow = false; k.tick(t => { m.color.setScalar(1.3 * flicker(t, 3)); }); }
    const junk = k.flock(60, () => k.mesh(lumpy(1, .5, 1), std(0x2a323b, .5, .6, { body: true, grime: .4 }), 0, 0, 0)), bits = Array.from({ length: 60 }, () => ({ y: rnd(-3.6, 3.6), z: rnd(-4, 1), p: rnd(), v: rnd(.02, .05), r: rnd(6), w: rnd(-1.5, 1.5), s: [rnd(.03, .16), rnd(.03, .1), rnd(.02, .08)] }));
    k.tick(t => bits.forEach((b, i) => { const a = mod(b.p + t * b.v, 1), e = a * a; junk(i, 0 + e * 15, 4.4 + b.y * (1.15 - e * .75), b.z - e * 9, b.r + t * b.w, b.s[0] * Math.min(1, a * 6), b.s[1] * Math.min(1, a * 6), b.s[2]); }));
    k.drift({ n: 150, box: [-13, -3, -3, 15, 11, 3], v: [1.5, .06, 0], size: [.008, .02], long: 3, color: 0xcfe8ff, op: .5, wobble: .3 }); k.drift({ n: 50, box: [2, 1, -5, 16, 8, -1], v: [5, 0, -1], size: [.015, .03], long: 18, wide: .35, color: 0xbfe2ff, op: .35 });
    k.hemi(0x8fb2d8, 0x141a24, .7); k.sun(0xf2f7ff, 2.3, -8, 14, 12); k.rim(0x4aa6ff, 4, 9, 1, -8); k.rim(0xbfe0ff, 2.2, -5, 7, -8);
  },
};

/** Blood that lands on something spinning is carried back to where it was before it turned. */
function spun(cx, cy, r, g) { return { rest(x, y) { const dx = x - cx, dy = y - cy; if (dx * dx + dy * dy > r * r) return null; const c = Math.cos(-g.rotation.z), s = Math.sin(-g.rotation.z); return [cx + c * dx - s * dy, cy + s * dx + c * dy]; } }; }

/** Raindrops bursting on roofs: a flat ring that opens and two beads that hop. list = [platform, how far its front edge sits back]. */
function splashes(k, n, list, color) {
  const g = new THREE.InstancedBufferGeometry(), a = [], tot = list.reduce((s, [i]) => s + k.A.plats[i].w, 0);
  for (const [i, back] of list) { const p = k.A.plats[i]; for (let j = 0; j < n * p.w / tot; j++) a.push(p.x, p.w * .97, p.top + .012, rnd()); }
  g.setAttribute('position', new THREE.Float32BufferAttribute([-1, -1, 0, 1, -1, 0, 1, 1, 0, -1, 1, 0], 3)); g.setIndex([0, 1, 2, 0, 2, 3]); g.setAttribute('aS', new THREE.InstancedBufferAttribute(new Float32Array(a), 4)); g.instanceCount = a.length / 4;
  const m = new THREE.Mesh(g, new THREE.ShaderMaterial({ transparent: true, depthWrite: false, uniforms: { uTime: shared.uTime, c: { value: new THREE.Color(color) } },
    vertexShader: 'attribute vec4 aS;uniform float uTime;varying vec2 q;varying float t;float h(float x){return fract(sin(x)*43758.5);}void main(){float l=uTime*(2.2+aS.w)+aS.w*50.,i=floor(l);t=fract(l);q=position.xy;float z=mix(-1.,1.05,h(i*1.7+aS.w*91.));vec3 p=vec3(aS.x+(h(i+aS.w*37.)-.5)*aS.y,aS.z,z);p.x+=position.x*.2;p.y+=(position.y+1.)*.13;gl_Position=projectionMatrix*viewMatrix*vec4(p,1.);}',
    fragmentShader: 'uniform vec3 c;varying vec2 q;varying float t;void main(){vec2 r=vec2(q.x,(q.y+.8)*2.6);float ring=smoothstep(.3,0.,abs(length(r)-t*.9))*(1.-t)*(1.-t);float bead=smoothstep(.16,.02,length(vec2(q.x*1.6,q.y+.8-2.6*t*(1.-t))))*step(t,.8);float a=max(ring*.6,bead*.7);if(a<.02)discard;gl_FragColor=vec4(c,a);}' }));
  m.frustumCulled = false; m.renderOrder = 3; k.live.add(m); k.drifts.push([m, g.instanceCount]);
}

/** Builds a map without showing it. Add .root to the scene and call stage.look(map.look). */
export function buildMap(stage, id) { setSeed(11 + Object.keys(MAPS).indexOf(id) * 97); const k = builder(stage, id); MAPS[id](stage, k); return k.done(); }
