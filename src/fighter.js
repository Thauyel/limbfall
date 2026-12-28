// A fighter is ten loose parts in one flat list, so physics bodies can drive them directly and any joint can come apart.
// All parts, stumps, wounds, splinters and spare limbs are one skinned mesh: a fighter costs one draw, one for its shadow and one for its outline.
import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { V, lathe, softLathe, lumpy, rnd, canvasTex, shared, NOISE } from './gfx.js';

export const L = { torso: .6, arm1: .31, arm2: .30, leg1: .38, leg2: .42 };
export const PARTS = ['head', 'torso', 'armR1', 'armR2', 'armL1', 'armL2', 'legR1', 'legR2', 'legL1', 'legL2'];
export const CHILD = { armR1: 'armR2', armL1: 'armL2', legR1: 'legR2', legL1: 'legL2' };
const LIMBS = PARTS.slice(2), HOST = p => p === 'head' || p.endsWith('1') ? 'torso' : p.replace('2', '1'), kind = p => p.replace(/[RL]/, '');
// R and L are the fighter's own right and left. F and B mean nearest to and furthest from the camera, which swap when it turns.
const Z = { F: .25, B: -.25, lF: .13, lB: -.13 };
const RAD = { arm1: .092, arm2: .078, leg1: .135, leg2: .1, head: .11 };

const M = (geo, mat, x = 0, y = 0, z = 0) => { const m = new THREE.Mesh(geo, mat); m.position.set(x, y, z); return m; };
const box = (w, h, d, mat, x, y, z, r = .03) => M(new RoundedBoxGeometry(w, h, d, 2, Math.min(r, w / 2.1, h / 2.1, d / 2.1)), mat, x, y, z);
const cyl = (a, b, h, mat, x, y, z) => M(new THREE.CylinderGeometry(a, b, h, 20), mat, x, y, z);

/** What a piece is made of. These numbers end up in vertex attributes, so every material is one program. */
const stuff = (color, rough, metal, { glow = 0, suit = 0, gore = 1, grime = .5, bump = 1 } = {}) => ({ color: new THREE.Color(color), rough, metal, glow, suit, gore, grime, bump, isMaterial: true });
const FLESH = { meat: stuff(0x7d0a10, .24, 0, { gore: 0, grime: .35, bump: .5 }), fat: stuff(0xe0917c, .4, 0, { gore: .5, grime: .1, bump: .2 }), bone: stuff(0xf1e6cc, .45, 0, { gore: .35, grime: .1, bump: .2 }), blood: stuff(0x8a0006, .16, 0, { gore: 0, grime: 0, bump: 0 }) };

/** Torn end of a limb: ragged cloth, a fat ring, wet meat, a snapped bone and hanging strands. Points along +Y. */
export function stump(r, cloth) {
  const g = new THREE.Group();
  const f = M(lumpy(r * .96, .22, 2), FLESH.meat); f.scale.y = .55; g.add(f);
  const ring = M(new THREE.TorusGeometry(r * .9, r * .13, 6, 20), FLESH.fat); ring.rotation.x = Math.PI / 2; g.add(ring);
  for (let i = 0; i < 11; i++) {
    const a = i / 11 * 6.28, c = M(new THREE.ConeGeometry(r * .27, r * rnd(.5, 1.1), 5), cloth, Math.cos(a) * r * 1.02, r * .1, Math.sin(a) * r * 1.02);
    c.rotation.set(Math.sin(a) * .5, 0, -Math.cos(a) * .5); g.add(c);
  }
  const b = M(lathe([[0, 0], [r * .34, 0], [r * .3, r * 1.1], [r * .37, r * 1.55], [r * .2, r * 1.8], [r * .26, r * 1.4], [0, r * 1.25]], 9), FLESH.bone, r * .08, r * .2, 0); b.rotation.z = rnd(-.2, .2); g.add(b);
  for (let i = 0; i < 7; i++) {
    const a = rnd(6.28), n = 5; let p = V(Math.cos(a) * r * .5, r * .4, Math.sin(a) * r * .5);
    const pts = [p.clone()]; for (let k = 1; k < n; k++) pts.push(p = p.clone().add(V(Math.cos(a) * r * .28, r * (.34 - k * .1) + rnd(-.02, .02), Math.sin(a) * r * .28)));
    g.add(M(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts), 6, r * rnd(.05, .1), 5), rnd() < .6 ? FLESH.blood : FLESH.meat));
  }
  return g;
}

const HEADS = {
  welder(g, m) {
    const hood = M(new THREE.SphereGeometry(.225, 28, 20), m.dark, -.07, .27, 0); hood.scale.y = 1.08; g.add(hood);
    const pts = [[0, .31], [.14, .295], [.24, .21], [.275, .05], [.265, -.12], [.21, -.27], [.13, -.32]].map(p => new THREE.Vector2(...p)), shell = M(new THREE.LatheGeometry(new THREE.SplineCurve(pts).getPoints(30), 34, -.35, Math.PI + .7), m.suit, .01, .27, 0); shell.scale.x = 1.12; g.add(shell);
    g.add(box(.12, .2, .37, m.dark, .26, .33, 0, .03), box(.06, .1, .29, m.glow, .312, .335, 0, .02));
    for (let i = 0; i < 3; i++) g.add(box(.05, .018, .17, m.dark, .255 - i * .012, .165 - i * .042, 0, .008));
    for (const z of [-.27, .27]) { const k = cyl(.06, .06, .05, m.metal, -.02, .31, z); k.rotation.x = Math.PI / 2; g.add(k); }
  },
  gas(g, m) {
    const hood = M(new THREE.SphereGeometry(.275, 28, 22), m.suit, -.02, .28, 0); hood.scale.set(1, 1.08, .95); g.add(hood);
    const face = M(new THREE.SphereGeometry(.22, 24, 18), m.dark, .085, .25, 0); face.scale.set(.95, 1.02, .9); g.add(face);
    for (const z of [-.105, .105]) {
      const r = M(new THREE.TorusGeometry(.075, .02, 10, 24), m.metal, .265, .315, z); r.rotation.y = Math.PI / 2 - z * 2.2; g.add(r);
      const e = M(new THREE.SphereGeometry(.066, 16, 12), m.glow, .245, .315, z); e.scale.x = .5; g.add(e);
    }
    const c = cyl(.085, .1, .15, m.metal, .32, .14, .02); c.rotation.z = -1.25; g.add(c);
    const c2 = cyl(.06, .06, .03, m.dark, .395, .115, .02); c2.rotation.z = -1.25; g.add(c2);
  },
  bucket(g, m) {
    g.add(M(new THREE.SphereGeometry(.2, 22, 16), m.dark, 0, .2, 0));
    const b = M(lathe([[0, .56], [.205, .56], [.215, .545], [.275, .06], [.297, .055], [.297, .02], [.26, .02], [.25, .06]], 30), m.shell); b.rotation.z = -.07; g.add(b);
    const band = M(new THREE.CylinderGeometry(.243, .252, .09, 30, 1, true), m.suit, 0, .185, 0); band.rotation.z = -.07; band.scale.setScalar(1.03); g.add(band);
    g.add(box(.07, .06, .32, m.dark, .222, .335, 0, .01));
    for (const z of [-.075, .075]) g.add(box(.05, .035, .085, m.glow, .245, .335, z, .01));
    const h = M(new THREE.TorusGeometry(.24, .011, 8, 28, Math.PI), m.metal, 0, .06, 0); h.rotation.set(0, Math.PI / 2, 2.7); g.add(h);
  },
  telly(g, m) {
    g.add(box(.44, .43, .5, m.suit, -.01, .3, 0, .06), box(.05, .36, .43, m.dark, .205, .305, 0, .03), box(.2, .3, .36, m.dark, -.22, .3, 0, .05));
    const map = faces().clone(); map.repeat.x = 1 / MOODS.length; const s = M(new THREE.PlaneGeometry(.35, .28), new THREE.MeshBasicMaterial({ map, fog: false }), .234, .305, 0); s.rotation.y = Math.PI / 2; s.userData = { loner: true, color: m.glow.color.clone().multiplyScalar(1.95) }; s.material.color.copy(s.userData.color);
    for (const z of [-.09, .09]) { const a = cyl(.007, .007, .3, m.metal, -.04, .64, z * 1.6); a.rotation.x = z * 4; g.add(a, M(new THREE.SphereGeometry(.022, 10, 8), m.metal, -.04, .78, z * 3.1)); }
    return s;
  },
};

/** Static's television. The face is a strip of little drawings, one per mood. */
const MOODS = ['idle', 'mad', 'hurt', 'happy', 'sick', 'noise'];
let _faces;
const faces = () => _faces ??= canvasTex(128 * MOODS.length, 104, g => {
  MOODS.forEach((mood, i) => {
    g.save(); g.beginPath(); g.rect(i * 128, 0, 128, 104); g.clip(); g.translate(i * 128, 0); g.fillStyle = '#0b1420'; g.fillRect(0, 0, 128, 104); g.strokeStyle = g.fillStyle = '#fff'; g.lineWidth = 11; g.lineCap = g.lineJoin = 'round';
    const line = (...p) => { g.beginPath(); for (let k = 0; k < p.length; k += 2) g[k ? 'lineTo' : 'moveTo'](p[k], p[k + 1]); g.stroke(); }, X = (x, y, r) => { line(x - r, y - r, x + r, y + r); line(x + r, y - r, x - r, y + r); }, ring = (x, y, r) => { g.beginPath(); g.arc(x, y, r, 0, 7); g.stroke(); };
    if (mood === 'idle') { X(36, 40, 12); X(92, 40, 12); line(40, 80, 88, 80); }
    if (mood === 'mad') { line(22, 26, 50, 42, 24, 54); line(106, 26, 78, 42, 104, 54); line(34, 84, 46, 74, 58, 84, 70, 74, 82, 84, 94, 74); }
    if (mood === 'hurt') { ring(36, 40, 14); ring(92, 40, 14); ring(64, 80, 9); }
    if (mood === 'happy') { line(22, 48, 36, 30, 50, 48); line(78, 48, 92, 30, 106, 48); g.beginPath(); g.arc(64, 66, 22, .1, 3.04); g.closePath(); g.fill(); }
    if (mood === 'sick') { line(22, 34, 50, 44); line(106, 34, 78, 44); g.beginPath(); g.moveTo(36, 84); g.bezierCurveTo(48, 66, 56, 96, 66, 80); g.bezierCurveTo(74, 66, 84, 94, 94, 78); g.stroke(); }
    if (mood === 'noise') for (let y = 0; y < 104; y += 4) for (let x = 0; x < 128; x += 4) { const v = rnd(120) | 0; g.fillStyle = `rgb(${v},${v},${v + 12})`; g.fillRect(x, y, 4, 4); }
    g.fillStyle = 'rgba(0,0,0,.28)'; for (let y = 0; y < 104; y += 5) g.fillRect(0, y, 128, 2); g.restore();
  });
});

/** One program for every fighter: colours and surfaces per vertex, damage per part. uPart: x blood, y broken, z hit flash, w outline. */
function skin(u) {
  const m = new THREE.MeshStandardMaterial({ side: THREE.DoubleSide }); m.customProgramCacheKey = () => 'fighter';
  m.onBeforeCompile = s => {
    Object.assign(s.uniforms, u);
    s.vertexShader = s.vertexShader.replace('#include <common>', `#include <common>
      attribute vec3 aCol; attribute vec4 aMat; attribute vec4 aSurf; uniform vec4 uPart[10]; uniform float uTorn[10]; uniform vec2 uEye; varying vec3 vOP,vCol,vWP; varying vec4 vMat,vSurf,vPart; varying float vTorn;`)
      .replace('#include <begin_vertex>', `#include <begin_vertex>
        vOP=position; vCol=aCol*aCol; vMat=aMat; vSurf=aSurf; int id=int(aSurf.w*255.+.5); vPart=uPart[id]; vTorn=uTorn[id];
        if(id==0&&aMat.z>0.) transformed.y=uEye.x+(transformed.y-uEye.x)*uEye.y;`)
      .replace('#include <skinning_vertex>', '#include <skinning_vertex>\nvWP=transformed;');
    s.fragmentShader = s.fragmentShader.replace('#include <common>', `#include <common>
      varying vec3 vOP,vCol,vWP; varying vec4 vMat,vSurf,vPart; varying float vTorn; uniform float uSeed,uLife,uClean; uniform vec3 uRimC[2],uRimD[2]; float bM=0.,hgt=0.;
      ${NOISE}`)
      .replace('#include <color_fragment>', `
        { vec3 P=vOP; vec3 stuffing=vec3(.035,.032,.038); vec3 vCol=mix(vCol,stuffing,uClean*step(vMat.w,.01)*step(vMat.z,0.)*step(vCol.g*2.2,vCol.r)); float n=fbm(P*9.+uSeed); hgt=fbm(P*vec3(16.,7.,16.)+uSeed)*.018*vSurf.z;
        float cloth=step(.3,vMat.w), rag=fbm(P*vec3(7.5,5.,7.5)+uSeed*2.3), dead=vPart.y*cloth, hurt=vTorn*cloth*(1.-.8*vPart.y)*(.55+.45*vMat.w);
        vec3 ash=mix(vec3(.5,.5,.52),vec3(.1,.075,.12),smoothstep(.5,.66,rag))*(.5+.5*vMat.w); // a dead limb: ashen, with black bruises
        diffuseColor.rgb=mix(mix(vCol,mix(vCol*.5,mix(vec3(.085,.006,.008),stuffing,uClean),smoothstep(.42,.55,rag)),hurt*.85),ash,dead*.94)*mix(1.-vSurf.y,1.12,n);
        float open=smoothstep(.56,.575,rag)*hurt; hgt-=open*.02;
        float t=mix(.95,.31,vPart.x*vSurf.x*(1.-.45*dead)); bM=smoothstep(t,t+.035,fbm(P*6.+uSeed*3.7))*step(.01,vSurf.x)*step(vMat.z,0.); hgt+=bM*.006;
        bM=max(bM,open); diffuseColor.rgb=mix(diffuseColor.rgb,mix(mix(vec3(.27,.0,.003),vec3(.1,0.,.002),smoothstep(.3,.7,vn(P*5.))),stuffing,uClean),bM*.97); }`)
      .replace('#include <roughnessmap_fragment>', 'float roughnessFactor=mix(vMat.x,.3,bM);')
      .replace('#include <metalnessmap_fragment>', 'float metalnessFactor=vMat.y*(1.-bM);')
      .replace('#include <normal_fragment_maps>', '#include <normal_fragment_maps>\nnormal=bumpN(normal,-vViewPosition,hgt);')
      .replace('#include <lights_physical_fragment>', `#include <lights_physical_fragment>
        material.specularColorBlended*=mix(1.,.45,bM); material.specularF90*=mix(1.,.12,bM);`)
      .replace('#include <lights_fragment_end>', '#include <lights_fragment_end>\nreflectedLight.indirectDiffuse*=mix(.42,1.,smoothstep(-.85,.6,normal.y)); reflectedLight.directSpecular=min(reflectedLight.directSpecular,vec3(1.6));') // light from the sky does not reach the undersides
      .replace('#include <emissivemap_fragment>', `float edge=pow(1.-clamp(dot(nonPerturbedNormal,normalize(vViewPosition)),0.,1.),2.4);
        totalEmissiveRadiance+=vCol*vMat.z*4.*uLife+vec3(.022,0.,0.)*bM*(1.-uClean);
        if(vMat.z<=0.) totalEmissiveRadiance+=(uRimC[0]*clamp(dot(nonPerturbedNormal,uRimD[0])+.3,0.,1.)+uRimC[1]*clamp(dot(nonPerturbedNormal,uRimD[1])+.3,0.,1.))*edge*(.35+.65*diffuseColor.rgb)*mix(.15,1.,step(.3,vMat.w))+vec3(1.,.95,.85)*vPart.z*(.16+1.5*edge);`);
  };
  return m;
}
const line = u => new THREE.ShaderMaterial({ side: THREE.BackSide, uniforms: u, vertexShader: `
  #include <common>
  #include <skinning_pars_vertex>
  attribute vec4 aSurf; uniform vec4 uPart[10]; uniform float uWidth;
  void main(){
    #include <beginnormal_vertex>
    #include <skinbase_vertex>
    #include <skinnormal_vertex>
    #include <begin_vertex>
    #include <skinning_vertex>
    int id=int(aSurf.w*255.+.5); float w=dot(objectNormal,objectNormal)>1e-4?uPart[id].w*uWidth:0.; // folded away parts have no normal
    vec4 m=modelViewMatrix*vec4(transformed,1.); m.xyz+=normalize(normalMatrix*objectNormal)*w; gl_Position=projectionMatrix*m; m.z-=.72; vec4 b=projectionMatrix*m; gl_Position.z=b.z/b.w*gl_Position.w;
    if(w<=0.) gl_Position=vec4(2.,2.,2.,1.);
  }`, fragmentShader: 'uniform vec3 uLine;void main(){gl_FragColor=vec4(uLine,1.);}' });

/** Bakes a bone's meshes into the shared geometry. */
function weave(list) {
  const out = [], n = new THREE.Vector3();
  for (const { root, bone, part } of list) {
    root.updateMatrixWorld(true); const inv = root.matrixWorld.clone().invert();
    root.traverse(o => {
      if (!o.isMesh || o.userData.loner) return;
      const src = o.geometry, c = src.attributes.position.count, g = new THREE.BufferGeometry(), m = o.material;
      for (const k of ['position', 'normal']) g.setAttribute(k, new THREE.BufferAttribute(new Float32Array(src.attributes[k].array), 3));
      g.setIndex(src.index ? [...src.index.array] : [...Array(c).keys()]); g.applyMatrix4(inv.clone().multiply(o.matrixWorld));
      const fill = (name, v, norm = true) => { const a = new Uint8Array(c * v.length), q = v.map(x => norm ? Math.round(Math.min(1, x) * 255) : x); for (let i = 0; i < a.length; i++) a[i] = q[i % q.length]; g.setAttribute(name, new THREE.BufferAttribute(a, v.length, norm)); };
      fill('aCol', [m.color.r, m.color.g, m.color.b].map(Math.sqrt)); fill('aMat', [m.rough, m.metal, m.glow / 4, m.suit]); fill('aSurf', [m.gore, m.grime, m.bump, PARTS.indexOf(part) / 255]);
      fill('skinIndex', [bone, 0, 0, 0], false); fill('skinWeight', [1, 0, 0, 0]); out.push(g);
    });
  }
  return mergeGeometries(out);
}

export function createFighter({ color, head, glowColor = 0xfff2c8, gore = .15, name = '', seed = 1 }) {
  const root = new THREE.Group(), parts = {}, gone = new Set(), base = new THREE.Color(color);
  const mat = { suit: stuff(color, .82, 0, { suit: 1 }), dark: stuff(0x24262c, .62, 0, { suit: .4, gore: .8, grime: .4, bump: .3 }), metal: stuff(0x9aa1a8, .32, .9, { gore: .6, bump: .15 }), shell: stuff(0xb9c0c4, .38, .85, { gore: .6, grime: .55, bump: .2 }),
    glow: stuff(glowColor, 1, 0, { glow: 2.6, gore: 0, grime: 0 }), sole: stuff(0x4c4740, .9, 0), wood: stuff(0xb98147, .55, 0, { gore: .5, grime: .55, bump: .8 }), strap: stuff(0x5b3a20, .7, 0, { gore: .5 }) };
  const grp = p => { const g = new THREE.Group(), i = new THREE.Group(); g.rotation.order = 'ZYX'; g.add(i); g.inner = i; parts[p] = g; root.add(g); return i; };

  const h = grp('head'), screen = HEADS[head](h, mat); h.add(cyl(.085, .1, .16, mat.dark, 0, 0, 0));
  { // Torso hangs from the hips upward: origin at the pelvis.
    const g = grp('torso'), m = mat;
    const body = M(softLathe([[0, -.13], [.13, -.12], [.172, -.03], [.165, .08], [.178, .26], [.2, .42], [.175, .53], [.1, .6], [0, .615]], 28), m.suit); body.scale.z = 1.34; g.add(body);
    const belt = M(new THREE.CylinderGeometry(.18, .182, .075, 28), m.dark, 0, .045, 0); belt.scale.z = 1.32; g.add(belt, box(.04, .075, .1, m.metal, .172, .045, 0, .012));
    const vest = M(softLathe([[.17, .17], [.196, .19], [.212, .36], [.206, .47], [.17, .5]], 28), m.dark); vest.scale.z = 1.33; g.add(vest);
    for (const z of [-.14, 0, .14]) g.add(box(.07, .115, .105, m.dark, .205, .25, z, .02));
    g.add(box(.16, .3, .3, m.dark, -.2, .33, 0, .05), box(.05, .05, .08, m.glow, .207, .42, .15, .012));
    for (const z of [-.17, .17]) { const s = box(.27, .035, .075, m.suit, 0, .525, z, .015); g.add(s); }
  }
  for (const s of ['R', 'L']) {
    const m = mat; let g = grp(`arm${s}1`);
    g.add(M(softLathe([[0, .1], [.07, .085], [.105, .02], [.1, -.08], [.082, -.24], [.076, -.31], [0, -.35]], 20), m.suit), M(new THREE.SphereGeometry(.115, 18, 12, 0, 6.3, 0, 1.5), m.dark, 0, .012, 0));
    g = grp(`arm${s}2`);
    g.add(M(softLathe([[0, .08], [.074, .04], [.086, -.05], [.076, -.18], [.094, -.2], [.094, -.245], [.06, -.25]], 20), m.suit), box(.11, .13, .13, m.dark, -.045, 0, 0, .045));
    const hand = box(.13, .15, .115, m.dark, .005, -.31, 0, .05), th = box(.05, .1, .05, m.dark, .075, -.285, .02, .022); th.rotation.z = .5; g.add(hand, th);
    g = grp(`leg${s}1`);
    g.add(M(softLathe([[0, .13], [.1, .1], [.147, .01], [.142, -.12], [.11, -.32], [.1, -.4], [0, -.45]], 22), m.suit), box(.12, .15, .05, m.dark, .03, -.14, s === 'R' ? .135 : -.135, .025));
    const strap = M(new THREE.CylinderGeometry(.151, .148, .035, 22), m.dark, 0, -.15, 0); g.add(strap);
    g = grp(`leg${s}2`);
    g.add(M(softLathe([[0, .09], [.09, .06], [.108, -.02], [.112, -.12], [.094, -.27], [.09, -.33]], 22), m.suit), box(.09, .16, .17, m.dark, .078, 0, 0, .05));
    g.add(M(softLathe([[.1, -.2], [.122, -.21], [.12, -.36], [.11, -.42]], 20), m.dark), box(.33, .13, .2, m.dark, .065, -.42, 0, .055), box(.36, .045, .215, m.sole, .068, -.478, 0, .02));
  }

  // Everything that only shows after damage, on its own bone so it can be folded away.
  const list = PARTS.map((p, i) => ({ root: parts[p].inner, bone: i, part: p })), flesh = Object.fromEntries(PARTS.map(p => [p, new THREE.Group()])), bones = PARTS.map(p => flesh[p]), spares = [], extra = { host: {}, own: {}, shard: {}, spare: {} };
  const hide = (set, p, part, group) => { extra[set][p] = group; (set === 'spare' ? spares : list).push({ root: group, bone: bones.push(group) - 1, part }); };
  for (const p of PARTS) if (p !== 'torso') {
    const r = RAD[kind(p)], up = p === 'head', leg = p.startsWith('leg'), side = p[3] === 'R' ? 1 : -1;
    const a = stump(r, mat.suit), A = new THREE.Group(); if (up) a.rotation.z = Math.PI; a.position.y = up ? -.02 : .02; A.add(a); hide('own', p, p, A); // wound on the piece that came off
    const b = stump(r * 1.05, mat.suit), B = new THREE.Group(); B.add(b); // wound it leaves behind, on the host
    if (up) B.position.y = L.torso; else if (!p.endsWith('1')) { B.position.y = -L[kind(HOST(p))]; B.rotation.z = Math.PI; } else if (leg) { B.position.z = .13 * side; B.rotation.z = Math.PI; } else { B.position.set(0, .5, .2 * side); B.rotation.x = 1.25 * side; }
    hide('host', p, HOST(p), B);
    if (up) continue;
    const S = new THREE.Group(), s = M(lathe([[0, -.02], [r * .4, 0], [r * .34, r * 1.5], [r * .42, r * 1.9], [r * .16, r * 2.7], [r * .1, r * 2.1], [0, r * 1.8]], 7), FLESH.bone, r * .4, -.17, r * .7); s.rotation.set(.75, 0, -.85);
    const t = M(lumpy(r * .85, .35, 2), FLESH.meat, r * .42, -.17, r * .55); t.scale.set(1, 1.35, .7); S.add(s, t); hide('shard', p, p, side > 0 ? S : mirrored(S));
    hide('spare', p, p, spare(p, mat));
  }
  // Whole fighters skip the wound triangles, outlines never draw them.
  const whole = weave(list.slice(0, PARTS.length)).index.count; list.splice(PARTS.length, 0, ...spares); const geo = weave(list), lined = weave(list.slice(0, PARTS.length + spares.length)).index.count, bare = new THREE.BufferGeometry(); for (const k in geo.attributes) bare.setAttribute(k, geo.attributes[k]); bare.setIndex(geo.index); bare.setDrawRange(0, whole);
  const eyeY = { welder: .335, gas: .315, bucket: .335, telly: .3 }[head];
  for (const p of PARTS) parts[p].inner.clear().add(flesh[p]); for (const s of Object.values(extra)) for (const [p, g] of Object.entries(s)) { g.clear(); (s === extra.host ? parts[HOST(p)] : parts[p].inner).add(g); }
  if (screen) parts.head.inner.add(screen);
  const torn = PARTS.map(() => 0), tornAt = Object.fromEntries(PARTS.map((p, i) => [p, i])), state = PARTS.map(() => new THREE.Vector4(gore, 0, 0, 1)), at = Object.fromEntries(PARTS.map((p, i) => [p, state[i]]));
  const u = { ...shared, uPart: { value: state }, uTorn: { value: torn }, uEye: { value: new THREE.Vector2(eyeY, 1) }, uSeed: { value: seed * 1.37 }, uLife: { value: 1 }, uLine: { value: base.clone().lerp(new THREE.Color(0xffffff), .5) }, uWidth: { value: .026 } };
  const skel = new THREE.Skeleton(bones, bones.map(() => new THREE.Matrix4())), mesh = new THREE.SkinnedMesh(geo, skin(u)), rim = new THREE.SkinnedMesh(bare, line(u));
  for (const m of [mesh, rim]) { m.bind(skel, new THREE.Matrix4()); m.frustumCulled = false; root.add(m); } mesh.castShadow = mesh.receiveShadow = true; mesh.renderOrder = rim.renderOrder = 0;

  const shown = new Set(), on = (set, p, v) => { const g = extra[set][p]; if (!g) return; g.scale.setScalar(v ? 1 : 0); shown[v ? 'add' : 'delete'](g); geo.setDrawRange(0, shown.size ? Infinity : whole); bare.setDrawRange(0, spares.some(o => shown.has(o.root)) ? lined : whole); }, showPart = (p, v) => { parts[p].inner.scale.setScalar(v ? 1 : 0); };
  for (const set in extra) for (const p in extra[set]) on(set, p, false);

  const F = {
    root, parts, gone, name, color, at, uniforms: u, J: {}, dir: 1, stumps: [], broken: new Set(), taken: {}, mesh, rim, screen,
    /** Any joint can go; everything past it goes too. */
    sever(p) {
      if (p === 'torso' || gone.has(p)) return F;
      const taken = [p, CHILD[p]].filter(q => q && !gone.has(q)); F.taken[p] = taken; on('own', p, true); on('host', p, true);
      for (const q of taken) { gone.add(q); showPart(q, false); } // hidden until loose() places it
      return F;
    },
    /** Broken: still attached, hangs limp and grey with bone showing. */
    snap(p) { if (gone.has(p) || F.broken.has(p)) return F; F.broken.add(p); for (const q of [p, CHILD[p]]) if (q) { at[q].y = 1; at[q].x = .42; torn[tornAt[q]] = 1; } on('shard', p, true); return F; },
    hurt(p, k = .7) { at[p].x = k; torn[tornAt[p]] = 1; return F; },
    /** Place a severed piece (and what hangs off it) anywhere. angle 0 = hanging straight down. */
    loose(p, x, y, angle, { bend = .3, z = .3, tilt = 0 } = {}) {
      for (const q of F.taken[p]) { showPart(q, true); at[q].w = 0; } // loose parts lose their outline
      put(p, x, y, z, angle, F.dir, tilt);
      const c = F.taken[p][1]; if (c) { const l = L[kind(p)]; put(c, x + Math.sin(angle) * l, y - Math.cos(angle) * l, z, angle + bend, F.dir, tilt); }
      return F;
    },
    /** Posed stills: works out the joints from target angles, then places every part. */
    pose(o) {
      const d = F.dir = o.dir ?? 1, lean = o.lean ?? 0;
      const j = F.J, S = (x, y) => V(x, y);
      j.hip = S(0, 0); j.neck = S(Math.sin(lean) * L.torso, Math.cos(lean) * L.torso);
      const up = S(Math.sin(lean), Math.cos(lean)); j.sh = up.clone().multiplyScalar(.5);
      const ang = {};
      ang.torso = -lean; ang.head = -(o.head ?? lean * .3);
      const chain = (a, b, from, a1, a2, l1, l2) => { ang[a] = a1; ang[b] = a1 + a2; j[b] = from.clone().add(S(Math.sin(a1) * l1, -Math.cos(a1) * l1)); j[b + 'e'] = j[b].clone().add(S(Math.sin(a1 + a2) * l2, -Math.cos(a1 + a2) * l2)); };
      const arms = { F: o.armF ?? [.2, .5], B: o.armB ?? [-.2, .5] }, legs = { F: o.legF ?? [.25, -.25], B: o.legB ?? [-.25, -.2] };
      const side = { F: d > 0 ? 'R' : 'L', B: d > 0 ? 'L' : 'R' }, ok = s => !['1', '2'].some(n => gone.has(`arm${side[s]}${n}`) || F.broken.has(`arm${side[s]}${n}`));
      const right = d > 0 ? 'F' : 'B', left = d > 0 ? 'B' : 'F', main = ok(right) ? right : ok(left) ? left : null, off = main === right ? left : right;
      if (o.hold && !main) o.hold = null; // nothing left to hold it with
      if (o.hold) { // two-bone IK puts the hands on the weapon
        const w = o.hold, a = o.aim ?? 0, c = j.sh.clone().add(S(...(o.at ?? [.42, -.12]))), rot = (x, y) => S(c.x + Math.cos(a) * x - Math.sin(a) * y, c.y + Math.sin(a) * x + Math.cos(a) * y);
        j.grip = c; j.aim = a;
        const reach = (t, bend) => { const v = t.clone().sub(j.sh), D = Math.min(v.length(), L.arm1 + .4 - .001), l1 = L.arm1, l2 = .4 - .06, q = Math.acos(THREE.MathUtils.clamp((l1 * l1 + D * D - l2 * l2) / (2 * l1 * D), -1, 1)), e = Math.acos(THREE.MathUtils.clamp((l1 * l1 + l2 * l2 - D * D) / (2 * l1 * l2), -1, 1)); return [Math.atan2(v.x, -v.y) - q * bend, (Math.PI - e) * bend]; };
        arms[main] = reach(c, 1); if (w.userData.fore && !o.oneHand && ok(off)) arms[off] = reach(rot(...w.userData.fore), 1);
      }
      for (const s of ['F', 'B']) {
        const n = side[s], limp = p => F.broken.has(p);
        if (limp(`arm${n}1`)) arms[s] = [-.12, -.55]; else if (limp(`arm${n}2`)) arms[s] = [arms[s][0], -arms[s][0] - .4];
        if (limp(`leg${n}1`) || limp(`leg${n}2`)) legs[s] = [-.42, .5]; // drags behind, knee bent the wrong way
        chain(`arm${n}1`, `arm${n}2`, j.sh, ...arms[s], L.arm1, L.arm2 + .08); chain(`leg${n}1`, `leg${n}2`, j.hip, ...legs[s], L.leg1, L.leg2 + .08);
      }
      // Stand on y unless told where the hips are.
      let low = -.13; for (const s of ['R', 'L']) if (F.broken.has(`leg${s}1`) || F.broken.has(`leg${s}2`)) continue; else if (!gone.has(`leg${s}2`)) low = Math.min(low, j[`leg${s}2e`].y); else if (!gone.has(`leg${s}1`)) low = Math.min(low, j[`leg${s}2`].y);
      const X = o.x ?? 0, Y = (o.y ?? 0) + (o.hips ? 0 : -low), W = v => V(X + v.x * d, Y + v.y);
      F.w = W; const rz = o.z ?? 0;
      const set = (p, v, z) => { if (!gone.has(p)) { const w = W(v); put(p, w.x, w.y, rz + z, ang[p] * d, d, 0); } };
      set('torso', j.hip, 0); set('head', j.neck, 0);
      for (const s of ['F', 'B']) { const n = side[s]; set(`arm${n}1`, j.sh, Z[s]); set(`arm${n}2`, j[`arm${n}2`], Z[s] + (o.hold ? (s === 'F' ? -.06 : .1) : 0)); set(`leg${n}1`, j.hip, Z['l' + s]); set(`leg${n}2`, j[`leg${n}2`], Z['l' + s]); }
      const yaw = o.yaw ?? .5; parts.torso.inner.rotation.y = -yaw * d * .7; parts.head.inner.rotation.y = -yaw * d;
      if (o.hold) { const w = W(j.grip), g = o.hold; g.rotation.order = 'ZYX'; g.position.set(w.x, w.y, rz + (o.hz ?? .06)); g.rotation.set(0, d < 0 ? Math.PI : 0, j.aim * d); root.add(g); }
      return F;
    },

    /** The game: every part straight from the simulation. a, b = previous and current fighter state, k = how far between them. */
    sync(a, b, k, dt, time, width = .026) {
      const turned = a.dir !== b.dir, t = F.t, wrap = v => v - Math.PI * 2 * Math.round(v / (Math.PI * 2));
      t.turn += THREE.MathUtils.clamp(b.dir - t.turn, -dt * 15, dt * 15); F.dir = b.dir; const phi = (t.turn - 1) * Math.PI / 2, c = Math.cos(phi), s = Math.sin(phi);
      const mix = (p, q, u) => p + (q - p) * u; F.x = mix(a.x, b.x, k); F.y = mix(a.y, b.y, k);
      for (const p of PARTS) {
        const A = a.parts[p], B = b.parts[p], G = parts[p], loose = B.state === 'gone', arm = p.startsWith('arm'), leg = p.startsWith('leg'), sgn = p[3] === 'R' ? 1 : -1, u = turned && !loose ? 1 : k, x = mix(A.x, B.x, u), y = mix(A.y, B.y, u), r = A.a + wrap(B.a - A.a) * u, m = t.part[p]; // a turn mirrors the body in one step, so there is nothing in between
        if (B.state !== m.state || B.root !== m.root) change(p, m, B, b);
        if (loose) { m.z += (m.zTo - m.z) * Math.min(1, dt * 3); G.position.set(x, y, m.z); G.rotation.set(m.tilt * Math.min(1, m.age * 3), m.phi, r); m.age += dt; }
        else {
          const side = (arm ? .25 : leg ? .13 : 0) * sgn, near = arm && p.endsWith('2') && b.weapon && b.alive ? -Math.sign(side * c) * (side * c > 0 ? .06 : .1) : 0; // the hands come together on the weapon
          m.z = side * c + near; m.phi = phi; G.position.set(x + side * s, y, m.z); G.rotation.set(0, phi, r);
        }
        const v = at[p]; v.x += (m.gore - v.x) * Math.min(1, dt * 6); v.y += (m.grey - v.y) * Math.min(1, dt * 5); { const i = tornAt[p]; torn[i] += ((m.spare || B.state === 'ok' ? 0 : 1) - torn[i]) * Math.min(1, dt * 8); } v.z = Math.max(0, v.z - dt * 9); v.w = loose || !b.alive ? 0 : 1 - .5 * v.y;
      }
      parts.torso.inner.rotation.y = -.35 * c; parts.head.inner.rotation.y = -.5 * c;
      face(b, dt, time, width); return F;
    },
    /** Something hit this part. */
    struck(p, dmg = 10) { const m = F.t.part[p]; at[p].z = Math.min(1, .35 + dmg / 30); m.gore = Math.min(.9, m.gore + .03 + dmg * .004); F.t.pain = .35; for (const q of [HOST(p), CHILD[p]]) if (q && q !== p && F.t.part[q].state !== 'gone') F.t.part[q].gore = Math.min(.8, F.t.part[q].gore + dmg * .002); },
    /** Someone else's blood lands on this fighter. */
    splash(k = .04) { for (const p of ['torso', 'head', 'armR2', 'armL2', 'armR1', 'armL1']) { const m = F.t.part[p]; m.gore = Math.min(.75, m.gore + k * (p.endsWith('2') ? 1.6 : 1)); } },
    cheer(s = 1.4) { F.t.joy = s; },
    /** Whole and clean again for the next round. */
    reset(dir = 1) {
      gone.clear(); F.broken.clear(); F.t = { turn: dir, pain: 0, joy: 0, blink: 1 + rnd(3), life: 1, part: {} }; root.visible = true; u.uWidth.value = .026; u.uLife.value = 1;
      for (const p of PARTS) { at[p].set(.05, 0, 0, 1); torn[tornAt[p]] = 0; showPart(p, true); flesh[p].scale.setScalar(1); F.t.part[p] = { state: 'ok', root: undefined, gore: .05, grey: 0, z: 0, zTo: 0, phi: 0, tilt: 0, age: 0 }; for (const set in extra) on(set, p, false); }
      return F;
    },
  };
  /** A part broke, came off or was replaced. */
  function change(p, m, B, b) {
    const was = m.state; m.state = B.state; m.root = B.root;
    if (B.state === 'gone') {
      on('own', p, B.root === p); on('host', p, B.root === p); on('shard', p, false); m.gore = Math.max(m.gore, .5); m.grey = 0; m.age = 0; m.tilt = rnd(-.35, .35); m.zTo = (p === 'head' ? rnd(-.2, .5) : rnd(-.3, .75)) - root.position.z;
      if (B.root !== p) { const h = F.t.part[B.root]; m.zTo = h.zTo; m.tilt = h.tilt; } else if (F.t.part[HOST(p)].state !== 'gone') F.t.part[HOST(p)].gore = Math.max(F.t.part[HOST(p)].gore, .5);
      return;
    }
    if (was === 'gone') { on('own', p, false); on('host', p, false); on('spare', p, true); flesh[p].scale.setScalar(0); at[p].x = m.gore = 0; m.spare = true; } // it came back, so it is a wooden one
    const broken = B.state === 'broken', up = p.endsWith('2') && b.parts[p.replace('2', '1')].state === 'broken'; m.grey = broken || up ? 1 : 0; on('shard', p, broken && !m.spare); if (B.state !== 'ok') m.gore = Math.max(m.gore, broken ? .45 : .3);
    if (CHILD[p] && F.t.part[CHILD[p]].state !== 'gone') F.t.part[CHILD[p]].grey = broken || b.parts[CHILD[p]].state === 'broken' ? 1 : 0;
  }
  function face(b, dt, time, width) {
    const t = F.t, dead = !b.alive; t.pain -= dt; t.joy -= dt; t.blink -= dt; if (t.blink < -.12) t.blink = 1.5 + rnd(4);
    t.life += ((dead ? .04 : 1) - t.life) * Math.min(1, dt * (dead ? 2.2 : 8)); const flick = t.pain > .2 ? .45 + .55 * Math.abs(Math.sin(time * 60)) : dead && t.life > .15 ? .5 + .5 * Math.sign(Math.sin(time * 47)) : 1;
    u.uLife.value = t.life * flick; u.uWidth.value = Math.max(0, u.uWidth.value + ((dead ? 0 : width) - u.uWidth.value) * Math.min(1, dt * 6)); rim.visible = u.uWidth.value > .002;
    const shut = t.blink < 0 && !dead ? .12 : t.pain > 0 ? 1.3 : t.joy > 0 ? .55 : b.weapon && b.mad ? .62 : 1; u.uEye.value.y += (shut - u.uEye.value.y) * Math.min(1, dt * 28);
    if (screen) { const low = b.parts.torso.hp < b.parts.torso.max * .4, mood = dead ? 'noise' : t.pain > 0 ? 'hurt' : t.joy > 0 ? 'happy' : b.mad ? 'mad' : low ? 'sick' : 'idle'; screen.material.map.offset.x = MOODS.indexOf(mood) / MOODS.length + (dead ? Math.floor(rnd(8)) * 4 / 128 / MOODS.length * -.5 : 0); screen.material.color.copy(screen.userData.color).multiplyScalar(dead ? t.life * 1.2 : flick * (t.blink < 0 ? .5 : 1)); }
  }
  function put(p, x, y, z, a, d, tilt) { const g = parts[p]; g.position.set(x, y, z); g.rotation.set(tilt, d < 0 ? Math.PI : 0, a); }
  const g0 = gore; F.reset(); for (const p of PARTS) at[p].x = g0;
  return F;
}
const mirrored = g => { const o = new THREE.Group(); for (const m of [...g.children]) { m.position.z *= -1; m.rotation.x *= -1; o.add(m); } return o; };

/** The wooden spare: a peg and a cuff, worn over nothing. Same length as the limb it replaces. */
function spare(p, m) {
  const g = new THREE.Group(), leg = p.startsWith('leg'), low = p.endsWith('2'), len = L[kind(p)] + (low ? .06 : 0), r = leg ? .075 : .055;
  g.add(M(softLathe([[0, .07], [r * 1.35, .05], [r * 1.5, -.03], [r * .95, -.1], [r * .85, -len * .55], [r * 1.05, -len + .03], [0, -len - .01]], 14), m.wood), cyl(r * 1.62, r * 1.55, .05, m.metal, 0, -.02, 0));
  if (!low) g.add(cyl(r * 1.75, r * 1.7, .045, m.strap, 0, .045, 0), box(.03, .06, .05, m.metal, r * 1.7, .045, 0, .01));
  else if (leg) g.add(cyl(r * .95, r * 1.25, .1, m.dark, 0, -len + .0, 0));
  else for (const z of [-.035, .035]) { const c = M(new THREE.TorusGeometry(.06, .013, 6, 12, 4), m.metal, 0, -len - .02, z); c.rotation.set(0, Math.PI / 2 * .3, -2.2); g.add(c); }
  return g;
}

export const ROSTER = {
  you: { name: 'YOU', color: 0xf2a414, head: 'welder', glowColor: 0xfff0b8 },
  blue: { name: 'GASPER', color: 0x2c6fe8, head: 'gas', glowColor: 0x9fe4ff },
  green: { name: 'PAIL', color: 0x3fa33a, head: 'bucket', glowColor: 0xd8ff9a },
  pink: { name: 'STATIC', color: 0xe052ae, head: 'telly', glowColor: 0xffe3f6 },
};
