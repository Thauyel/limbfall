// Solid little things that tumble, bounce and come to rest: meat, bone, casings, rubble, glass. Each kind is one instanced mesh with a fixed number of slots.
import * as THREE from 'three';
import { meatMat, boneMat, boneGeo, bloodyTip, lumpy, std, FRONT } from '../gfx.js';

const F = 20; // life, x y z, vx vy vz, axis x y z, angle, spin, size x y z, state (0 flying, 1 at rest, 2 sliding down a wall), platform, age, bounced
const shard = () => { const g = new THREE.TetrahedronGeometry(1, 0); g.scale(1, .55, .8); g.computeVertexNormals(); return g; };
/** Broken lump: a box with every corner knocked out of place. */
const lump = () => { const g = new THREE.BoxGeometry(1.5, .9, 1.1).toNonIndexed(), p = g.attributes.position; for (let i = 0; i < p.count; i++) { const x = p.getX(i), y = p.getY(i), z = p.getZ(i), h = Math.sin(x * 12.9 + y * 78.2 + z * 37.7) * 43758.5, r = .62 + .55 * (h - Math.floor(h)); p.setXYZ(i, x * r, y * r, z * r); } g.computeVertexNormals(); return g; };
const splint = () => { const g = new THREE.CylinderGeometry(.12, .5, 2, 5, 1); const p = g.attributes.position; for (let i = 0; i < p.count; i++) if (p.getY(i) > .5) p.setX(i, p.getX(i) + .35); g.computeVertexNormals(); return bloodyTip(g, -1.4, 1.2); };
const casing = () => new THREE.LatheGeometry([[0, -1], [.33, -1], [.33, -.92], [.27, -.88], [.3, -.8], [.3, .55], [.22, .7], [.22, 1], [.17, 1], [.17, .5]].map(p => new THREE.Vector2(...p)), 9);

class Kind {
  constructor(n, geo, mat, { shadow = false, bounce = .35, tint = false, life = 24 } = {}) {
    this.n = n; this.i = 0; this.d = new Float32Array(n * F); this.bounce = bounce; this.life = life; this.live = 0;
    const m = this.mesh = new THREE.InstancedMesh(geo, mat, n); m.instanceMatrix.setUsage(THREE.DynamicDrawUsage); m.instanceMatrix.array.fill(0); m.castShadow = shadow; m.receiveShadow = shadow; m.frustumCulled = false; if (tint) m.setColorAt(0, new THREE.Color(1, 1, 1));
  }
}

export class Bits {
  constructor(world, blood) {
    this.w = world; this.blood = blood;
    const glass = new THREE.MeshStandardMaterial({ color: 0xcfe6f2, roughness: .08, metalness: .2, transparent: true, opacity: .6, side: THREE.DoubleSide, emissive: 0x24323a });
    this.kinds = {
      meat: new Kind(150, lumpy(1, .35, 2), meatMat, { shadow: true, bounce: .22, life: 40 }), bone: new Kind(36, boneGeo(), boneMat, { shadow: true, bounce: .4, life: 40 }), splinter: new Kind(70, splint(), boneMat, { bounce: .4 }),
      shell: new Kind(110, casing(), std(0xffffff, .28, .85, { body: true, grime: .1, bump: 0 }), { tint: true, bounce: .5, life: 12 }), rubble: new Kind(170, lump(), std(0xffffff, .8, 0, { body: true, grime: .3 }), { tint: true, shadow: true, bounce: .38, life: 9 }), glass: new Kind(70, shard(), glass, { bounce: .4, life: 6 }) };
    this.meshes = Object.values(this.kinds).map(k => k.mesh);
  }
  clear() { for (const k of Object.values(this.kinds)) { k.d.fill(0); k.mesh.instanceMatrix.array.fill(0); k.mesh.instanceMatrix.needsUpdate = true; k.live = 0; k.mesh.visible = false; } }
  add(kind, x, y, z, vx, vy, vz, sx, sy = sx, sz = sx, r = 1, g = 1, b = 1) {
    const k = this.kinds[kind], R = this.w.rnd, i = k.i; k.i = (i + 1) % k.n; const d = k.d, o = i * F, a = R() * 6.28, c = R() * 2 - 1, s = Math.sqrt(1 - c * c);
    d[o] = k.life * (.8 + R() * .4); d[o + 1] = x; d[o + 2] = y; d[o + 3] = z; d[o + 4] = vx; d[o + 5] = vy; d[o + 6] = vz; d[o + 7] = Math.cos(a) * s; d[o + 8] = Math.sin(a) * s; d[o + 9] = c; d[o + 10] = R() * 6; d[o + 11] = (R() - .5) * 34; d[o + 12] = sx; d[o + 13] = sy; d[o + 14] = sz; d[o + 15] = 0; d[o + 16] = -1; d[o + 17] = 0; d[o + 18] = 0;
    if (k.mesh.instanceColor) { const q = k.mesh.instanceColor.array; q[i * 3] = r; q[i * 3 + 1] = g; q[i * 3 + 2] = b; k.mesh.instanceColor.needsUpdate = true; }
    k.live = 1; k.mesh.visible = true;
  }
  /** Chunks of a body thrown outwards along a. */
  meat(x, y, a, speed, n, bones = 0, spread = 1) {
    if (this.blood.level < 1) return; if (this.blood.level === 1) { n = n * .4 | 0; bones = bones * .5 | 0; } const R = this.w.rnd;
    for (let i = 0; i < n; i++) { const b = a + (R() + R() - 1) * spread, v = speed * (.35 + R() * .8), s = .028 + R() * R() * .075; this.add('meat', x, y, (R() - .4) * .6, Math.cos(b) * v, Math.sin(b) * v + 1.5, (R() - .6) * 4, s * (.8 + R() * .7), s, s * (.7 + R() * .5)); }
    for (let i = 0; i < bones; i++) { const b = a + (R() - .5) * 2 * spread, v = speed * (.4 + R() * .6), s = .55 + R() * .5; this.add('bone', x, y, .1, Math.cos(b) * v, Math.sin(b) * v + 2, (R() - .4) * 2.5, s); }
  }
  splinters(x, y, a, n, speed = 5) { if (this.blood.level < 1) return; const R = this.w.rnd; for (let i = 0; i < n; i++) { const b = a + (R() - .5) * 2.4, v = speed * (.4 + R() * .8), s = .012 + R() * .014; this.add('splinter', x, y, .25, Math.cos(b) * v, Math.sin(b) * v + 2, (R() - .3) * 3, s, .03 + R() * .055, s); } }
  rubble(x, y, a, spread, speed, n, c, size = .05) { const R = this.w.rnd; for (let i = 0; i < n; i++) { const b = a + (R() - .5) * spread, v = speed * (.3 + R() * .9), s = size * (.35 + R() * R() * 1.1), t = .35 + R() * .5; this.add('rubble', x, y, (R() - .3) * 1.2, Math.cos(b) * v, Math.sin(b) * v, (R() - .4) * 3.5, s * (.8 + R()), s * .8, s, c[0] * t, c[1] * t, c[2] * t); } }

  step(dt) {
    const w = this.w, G = w.gravity, R = w.rnd, hz = w.def.hazards;
    for (const name in this.kinds) {
      const k = this.kinds[name]; if (!k.live) continue; const d = k.d, m = k.mesh.instanceMatrix.array, meat = name === 'meat', wet = meat || name === 'bone'; let live = 0, dirty = false;
      for (let i = 0, o = 0; i < k.n; i++, o += F) {
        if (d[o] <= 0) continue; live++; d[o] -= dt; d[o + 17] += dt; const st = d[o + 15];
        if (st === 1 && d[o] > .5 && d[o + 16] !== w.moving) continue; dirty = true;
        if (st === 2) { d[o + 2] -= d[o + 5] * dt; d[o + 5] = Math.max(0, d[o + 5] - dt * .12); if ((d[o + 18] -= dt) < 0 && d[o + 5] > .02) { d[o + 18] = .07; this.blood.splat(d[o + 1], d[o + 2], d[o + 12] * 1.3, d[o + 13] * 1.7, 0, .7, -1, null, true); } }
        else if (st === 0) {
          d[o + 5] += G * dt; if (w.float) { d[o + 4] *= 1 - .25 * dt; d[o + 5] -= G * dt * .85; d[o + 5] *= 1 - .25 * dt; }
          const y0 = d[o + 2], x = d[o + 1] += d[o + 4] * dt, y = d[o + 2] += d[o + 5] * dt; let z = d[o + 3] += d[o + 6] * dt; d[o + 10] += d[o + 11] * dt; if (y < w.killY - 1) { d[o] = 0; }
          for (const h of hz) if (Math.hypot(x - h.x, y - h.y) < h.r * .8 && z < 1) { if (wet) { this.blood.spray(x, h.y + h.r * .8, .4, 1.57, 6, 10, { spread: .7, size: .05 }); d[o] = 0; } else { d[o + 5] = 5 + R() * 4; d[o + 4] = (R() - .5) * 8; } break; }
          const wz = z < -2.8 ? w.wall(x, y) : null;
          if (wz !== null && z < wz + .05) {
            if (meat && R() < .75) { d[o + 15] = 2; d[o + 3] = wz + .05; d[o + 5] = .5 + R() * .5; d[o + 14] *= .5; d[o + 7] = d[o + 8] = 0; d[o + 9] = 1; const s = d[o + 12]; this.blood.splat(x, y, s * 3.4, s * 3, R() * 6, 1, -1, null, true); for (let q = 0; q < 6; q++) { const a = R() * 6.28, r = s * (3 + R() * 3); this.blood.splat(x + Math.cos(a) * r, y + Math.sin(a) * r, s * .9, s * .5, a, 1.3, -1, null, true); } }
            else { d[o + 6] *= -.4; d[o + 3] = wz + .06; if (wet) this.blood.splat(x, y, .1, .08, R() * 6, 1.2, -1, null, true); }
          }
          const p = d[o + 5] < 0 && z < FRONT + .02 ? w.under(x, y - d[o + 13] * .6, y0 - d[o + 13] * .6) : -1;
          if (p >= 0) {
            const v = -d[o + 5]; d[o + 2] = w.T[p] + d[o + 13] * .6; z = d[o + 3] = Math.min(.9, Math.max(-.9, z));
            if (wet && v > 1.2) { const s = Math.min(.17, d[o + 12] * 2.6 + .03); this.blood.onTop(p, x, z, s * (1 + R() * .6), s, 1.1, R()); w.soak(p, x, .4); if (v > 3 && meat) this.blood.spray(x, y + .03, z, 1.57, 2.2, 5, { spread: 1, size: .03, back: 0, strands: 0 }); }
            if (v < 1.3 || d[o + 18] > 4) { d[o + 15] = 1; d[o + 16] = p; if (p === w.moving) { d[o + 1] -= w.mover[0]; d[o + 2] -= w.mover[1]; } d[o + 7] = 0; d[o + 8] = 1; d[o + 9] = 0; if (name === 'shell' || name === 'splinter' || name === 'bone') { d[o + 7] = 0; d[o + 8] = 0; d[o + 9] = 1; d[o + 10] = 1.5708; } }
            else { d[o + 5] = v * k.bounce * (.7 + R() * .5); d[o + 4] *= .62; d[o + 6] *= .5; d[o + 11] *= -.6; d[o + 18]++; }
          } else if (st === 0 && z > -FRONT && z < FRONT) { const q = w.inside(x, y); if (q >= 0 && y < w.T[q] - .12) { d[o + 4] *= -.4; d[o + 1] = x + d[o + 4] * dt * 2; } }
        }
        // Rodrigues rotation times size
        const X = d[o + 7], Y = d[o + 8], Z = d[o + 9], c = Math.cos(d[o + 10]), s = Math.sin(d[o + 10]), t = 1 - c, f = d[o] <= 0 ? 0 : Math.min(1, d[o] * 2), sx = d[o + 12] * f, sy = d[o + 13] * f, sz = d[o + 14] * f, q = i * 16, ride = d[o + 15] === 1 && d[o + 16] === w.moving && w.moving >= 0;
        m[q] = (t * X * X + c) * sx; m[q + 1] = (t * X * Y + s * Z) * sx; m[q + 2] = (t * X * Z - s * Y) * sx; m[q + 4] = (t * X * Y - s * Z) * sy; m[q + 5] = (t * Y * Y + c) * sy; m[q + 6] = (t * Y * Z + s * X) * sy;
        m[q + 8] = (t * X * Z + s * Y) * sz; m[q + 9] = (t * Y * Z - s * X) * sz; m[q + 10] = (t * Z * Z + c) * sz; m[q + 12] = d[o + 1] + (ride ? w.mover[0] : 0); m[q + 13] = d[o + 2] + (ride ? w.mover[1] : 0); m[q + 14] = d[o + 3]; m[q + 15] = 1;
      }
      k.live = live; k.mesh.visible = live > 0; if (dirty) k.mesh.instanceMatrix.needsUpdate = true;
    }
  }
}
