// Every drop. Models point along +X with the main grip at the origin; fore = where the second hand goes, muzzle = where shots leave, edge = the part of a blade that cuts.
// Each model is baked once into a single mesh (colour, roughness, metal and glow live in the vertices), so an item costs one draw plus its outline.
import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import { mergeGeometries, mergeVertices } from 'three/addons/utils/BufferGeometryUtils.js';
import { std, outline, canvasTex } from './gfx.js';

// colour, roughness, metalness, glow
const PAINT = {
  steel: [0x9aa3ab, .3, .95], gun: [0x34383f, .4, .8], black: [0x17181c, .58, .1], rubber: [0x101114, .85, 0], wood: [0x8a4b22, .5, 0], dark: [0x5a2e16, .55, 0], pale: [0xc89a5e, .55, 0],
  yellow: [0xf2b21a, .42, .1], orange: [0xf26d16, .4, .1], olive: [0x5d6d3a, .6, .1], sand: [0xb9a67a, .7, 0], white: [0xe9ecec, .4, 0], blade: [0xdfe8ef, .2, .6], edge: [0xffffff, .14, .35, .12], teal: [0x1fa39a, .42, .2], brass: [0xe0a437, .28, .9],
  cyan: [0x55e0ff, 1, 0, 3], lime: [0x8dff70, 1, 0, 2.4], amber: [0xffb347, 1, 0, 2.6] };
const LIMIT = Math.PI / 2;

function kit() {
  const subs = { body: { list: [], at: [0, 0, 0] } }; let cur = subs.body.list, flow = 0;
  const m = new THREE.Matrix4(), e = new THREE.Euler(), q = new THREE.Quaternion(), one = new THREE.Vector3(1, 1, 1);
  const add = (geo, paint, x = 0, y = 0, z = 0, rx = 0, ry = 0, rz = 0) => {
    const g = geo.index ? geo.toNonIndexed() : geo; g.deleteAttribute('uv'); g.clearGroups();
    g.applyMatrix4(m.compose(new THREE.Vector3(x, y, z), q.setFromEuler(e.set(rx, ry, rz)), one));
    const n = g.attributes.position.count, [hex, rough, metal, glow = 0] = PAINT[paint], c = new THREE.Color(hex), col = new Float32Array(n * 3), mat = new Float32Array(n * 4);
    for (let i = 0; i < n; i++) { col.set([c.r, c.g, c.b], i * 3); mat.set([rough, metal, glow, flow], i * 4); }
    g.setAttribute('color', new THREE.BufferAttribute(col, 3)); g.setAttribute('aM', new THREE.BufferAttribute(mat, 4)); cur.push(g);
  };
  const box = (w, h, d, paint, x, y, z = 0, rz = 0, r = .012, rx = 0, ry = 0) => { const s = Math.min(w, h, d); add(s < .022 ? new THREE.BoxGeometry(w, h, d) : new RoundedBoxGeometry(w, h, d, s < .06 ? 1 : 2, Math.min(r, s / 2.2)), paint, x, y, z, rx, ry, rz); };
  return {
    add, box,
    /** cylinder along X, or along another axis */
    X: (r1, r2, len, paint, x, y, z = 0, rz = 0, s = 20) => add(new THREE.CylinderGeometry(r2, r1, len, s), paint, x, y, z, 0, 0, rz - LIMIT),
    Y: (r1, r2, len, paint, x, y, z = 0, rz = 0, s = 20) => add(new THREE.CylinderGeometry(r2, r1, len, s), paint, x, y, z, 0, 0, rz),
    Z: (r, len, paint, x, y, z = 0, s = 22) => add(new THREE.CylinderGeometry(r, r, len, s), paint, x, y, z, LIMIT),
    ring: (r, t, paint, x, y, z = 0, rx = 0, ry = 0, rz = 0, arc = 6.2832, seg = 24) => add(new THREE.TorusGeometry(r, t, 8, seg, arc), paint, x, y, z, rx, ry, rz),
    lathe: (pts, paint, x = 0, y = 0, z = 0, rz = 0, s = 24, rx = 0) => add(new THREE.LatheGeometry(pts.map(p => new THREE.Vector2(...p)), s), paint, x, y, z, rx, 0, rz),
    /** Cut-out shape, d thick. thin(x, y) narrows it, for edges that come to a point. smooth runs the outline through a spline. */
    cut(pts, d, paint, x = 0, y = 0, { bev = .008, thin, smooth = 0, z = 0 } = {}) {
      let v = pts.map(p => new THREE.Vector2(...p)); if (smooth) v = new THREE.SplineCurve([...v, v[0]]).getPoints(v.length * smooth).slice(0, -1);
      const g = new THREE.ExtrudeGeometry(new THREE.Shape(v), { depth: d, bevelEnabled: bev > 0, bevelSize: bev, bevelThickness: bev, bevelSegments: bev > .007 ? 2 : 1 }); g.translate(0, 0, -d / 2);
      if (thin) { const p = g.attributes.position; for (let i = 0; i < p.count; i++) p.setZ(i, p.getZ(i) * thin(p.getX(i), p.getY(i))); g.computeVertexNormals(); }
      add(g, paint, x, y, z);
    },
    wire(pts, r, paint, seg = 20) { add(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts.map(p => new THREE.Vector3(...p))), seg, r, 7), paint); },
    /** Everything added inside f moves with the chain. */
    chain(dir, f) { flow = dir; f(); flow = 0; },
    /** A separate moving piece, turning around x, y, z. */
    sub(name, x, y, z, f) { subs[name] = { list: [], at: [x, y, z] }; cur = subs[name].list; f(); cur = subs.body.list; },
    subs,
  };
}
const grip = (k, x, y, h, w = .1, rake = -.2, d = .058) => { k.cut([[-w * .55, h * .5], [w * .5, h * .5], [w * .42, -h * .18], [w * .5, -h * .5], [-w * .5, -h * .5], [-w * .42, 0]].map(([a, b]) => [a - b * rake * -1, b]), d, 'black', x, y); for (let i = 0; i < 4; i++) k.box(w * .7, .008, d + .024, 'rubber', x + (h * .2 - i * h * .16) * rake, y + h * .2 - i * h * .16, 0, 0, .003); };
const guard = (k, x, y, r = .045) => { k.ring(r, .007, 'gun', x, y, 0, 0, 0, Math.PI, Math.PI, 12); k.box(.012, .05, .014, 'steel', x + r * .1, y - .015, 0, .25, .004); };
const screw = (k, x, y, z, r = .012) => { for (const s of [-1, 1]) k.Z(r, .008, 'steel', x, y, s * z, 8); };

export const ITEMS = {
  pistol: ['ranged', 'Pistol', k => {
    k.cut([[-.065, .052], [-.06, .122], [-.045, .13], [.29, .13], [.305, .115], [.305, .052]], .048, 'steel'); k.cut([[-.07, .05], [.29, .05], [.29, .018], [.13, .01], [.1, -.005], [-.06, .0]], .044, 'gun');
    for (let i = 0; i < 6; i++) k.box(.008, .056, .067, 'gun', -.045 + i * .017, .09, 0, .12, .002);
    k.box(.075, .03, .068, 'gun', .125, .112, 0, 0, .004); k.X(.019, .019, .03, 'black', .316, .092); k.X(.011, .011, .034, 'rubber', .317, .092); k.X(.012, .012, .1, 'gun', .23, .036, 0);
    grip(k, -.03, -.075, .2, .1, .22); k.box(.105, .022, .07, 'gun', -.056, -.182, 0, -.1, .008); guard(k, .062, .006); screw(k, .02, .03, .031, .009);
    k.box(.014, .022, .018, 'lime', .272, .142); for (const z of [-.017, .017]) k.box(.014, .02, .012, 'lime', -.045, .141, z);
    return { muzzle: [.34, .09] }; }],
  smg: ['ranged', 'SMG', k => {
    k.cut([[-.1, .02], [-.1, .13], [-.08, .145], [.3, .145], [.33, .12], [.33, .03], [.28, .02]], .06, 'gun'); k.box(.3, .02, .036, 'black', .1, .158); for (let i = 0; i < 9; i++) k.box(.014, .014, .042, 'gun', -.03 + i * .033, .17, 0, 0, .003);
    k.box(.09, .035, .084, 'black', .13, .115, 0, 0, .005); k.box(.045, .02, .03, 'yellow', .05, .118, .046, 0, .006); k.box(.12, .012, .084, 'yellow', .13, .062, 0, 0, .003);
    k.X(.03, .03, .05, 'steel', .35, .09); k.X(.046, .046, .17, 'black', .455, .09); for (let i = 0; i < 4; i++) k.X(.048, .048, .008, 'gun', .4 + i * .035, .09); k.X(.018, .018, .01, 'rubber', .543, .09);
    k.cut([[-.035, .1], [.035, .1], [.05, -.08], [.085, -.19], [.015, -.21], [-.02, -.08]], .034, 'steel', .2, -.06, { smooth: 0 }); for (let i = 0; i < 3; i++) k.box(.055, .007, .058, 'gun', .218 + i * .012, -.09 - i * .05, 0, .2, .002);
    grip(k, -.02, -.07, .19, .09, .15, .05); guard(k, .075, .012, .04);
    for (const z of [-.026, .026]) k.X(.009, .009, .24, 'steel', -.21, .1, z, 0, 8); k.cut([[-.02, .07], [.012, .07], [.012, -.09], [-.012, -.1], [-.03, -.02]], .07, 'black', -.33, .06); k.box(.02, .035, .02, 'lime', .27, .185);
    return { fore: [.3, .0], muzzle: [.5, .09] }; }],
  shotgun: ['ranged', 'Pump shotgun', k => {
    k.X(.027, .027, .74, 'steel', .51, .1); k.X(.031, .031, .025, 'gun', .875, .1); k.X(.018, .018, .008, 'rubber', .889, .1); k.X(.024, .024, .66, 'gun', .47, .042); k.X(.031, .031, .03, 'steel', .8, .042); k.box(.022, .075, .05, 'gun', .74, .072);
    k.cut([[-.1, .0], [-.09, .11], [-.06, .128], [.2, .128], [.22, .11], [.22, .012], [.1, -.005]], .06, 'gun'); k.box(.11, .038, .078, 'black', .09, .09, 0, 0, .005); screw(k, -.05, .03, .039); screw(k, .17, .03, .039);
    k.cut([[-.14, .045], [.14, .04], [.15, .0], [.13, -.045], [-.12, -.045], [-.15, .0]], .062, 'wood', .4, .034, { bev: .014 }); for (let i = 0; i < 8; i++) k.box(.01, .092, .096, 'dark', .305 + i * .027, .034, 0, 0, .004);
    k.cut([[0, .055], [-.1, .05], [-.36, .035], [-.38, .03], [-.385, -.12], [-.36, -.125], [-.17, -.055], [-.07, -.05], [.0, -.035]], .046, 'wood', -.07, .055, { bev: .014 }); k.cut([[0, .078], [.028, .078], [.028, -.082], [0, -.082]], .05, 'rubber', -.478, .008);
    guard(k, .05, .0, .05); k.Y(.009, .009, .02, 'amber', .862, .137);
    for (let i = 0; i < 4; i++) { k.Y(.0165, .0165, .062, 'yellow', -.045 + i * .04, .055, .052); k.Y(.0175, .0175, .016, 'brass', -.045 + i * .04, .024, .052); }
    return { fore: [.29, .02], muzzle: [.9, .1] }; }],
  rifle: ['ranged', 'Assault rifle', k => {
    k.cut([[-.12, .02], [-.12, .11], [-.09, .13], [.27, .13], [.3, .11], [.3, .02], [.17, .005]], .054, 'gun'); k.box(.09, .035, .074, 'black', .1, .095, 0, 0, .004); k.box(.035, .016, .03, 'steel', .02, .105, .042); screw(k, -.08, .04, .036, .009); screw(k, .25, .04, .036, .009);
    k.cut([[0, .045], [.03, .055], [.33, .05], [.35, .035], [.35, -.03], [.02, -.045], [0, -.03]], .062, 'olive', .3, .08, { bev: .012 }); for (let i = 0; i < 5; i++) for (const s of [-1, 1]) k.box(.034, .016, .006, 'black', .37 + i * .055, .085, s * .044, .3, .003);
    k.box(.62, .014, .034, 'black', .22, .143); k.X(.017, .017, .22, 'steel', .75, .09); k.X(.028, .028, .09, 'gun', .885, .09); for (let i = 0; i < 3; i++) k.box(.01, .062, .012, 'black', .86 + i * .024, .09, 0, 0, .002); k.cut([[-.012, 0], [.02, 0], [.006, .07], [-.006, .07]], .012, 'gun', .68, .1); k.Z(.03, .03, 'gun', .68, .1);
    k.cut([[-.04, .05], [.045, .05], [.05, -.05], [.085, -.17], [.1, -.21], [.02, -.235], [-.01, -.17], [-.035, -.06]], .034, 'black', .15, -.03); for (let i = 0; i < 3; i++) k.box(.06, .008, .056, 'gun', .165 + i * .016, -.09 - i * .048, 0, .3, .002);
    grip(k, -.04, -.07, .19, .09, .25, .048); guard(k, .06, .004, .042);
    k.X(.03, .03, .12, 'gun', -.17, .085); k.cut([[.0, .035], [-.2, .035], [-.215, .03], [-.215, -.13], [-.2, -.135], [-.13, -.06], [0, -.03]], .042, 'olive', -.2, .09, { bev: .012 }); k.box(.024, .17, .068, 'rubber', -.425, .045, 0, 0, .01);
    k.X(.032, .026, .05, 'gun', .22, .205); k.X(.024, .024, .15, 'gun', .13, .205); k.X(.028, .028, .04, 'gun', .04, .205); k.X(.027, .027, .006, 'cyan', .247, .205); for (const x of [.09, .18]) k.box(.022, .04, .034, 'black', x, .17);
    return { fore: [.29, .03], muzzle: [.94, .09] }; }],
  nailgun: ['ranged', 'Nail gun', k => {
    k.cut([[-.11, .02], [-.13, .1], [-.1, .17], [-.03, .19], [.2, .185], [.26, .15], [.27, .05], [.22, .01], [.04, .0]], .085, 'orange', 0, 0, { bev: .02 }); k.box(.15, .045, .13, 'black', .07, .12, 0, 0, .012); for (let i = 0; i < 4; i++) k.box(.012, .05, .136, 'orange', .02 + i * .032, .12, 0, .3, .003);
    k.X(.062, .05, .07, 'gun', .3, .095); k.X(.034, .028, .09, 'steel', .37, .095); k.X(.016, .011, .07, 'steel', .445, .09); k.cut([[-.012, .03], [.05, .03], [.05, -.045], [.03, -.05], [.02, .0], [-.012, .0]], .024, 'yellow', .4, .05);
    k.cut([[-.05, .1], [.045, .1], [.03, -.05], [.045, -.1], [-.06, -.1], [-.05, -.02]], .05, 'black', -.03, -.075, { bev: .014 }); k.box(.018, .06, .022, 'yellow', .035, -.01, 0, .2, .006); k.box(.21, .085, .125, 'black', -.045, -.21, 0, 0, .02); k.box(.212, .018, .127, 'orange', -.045, -.196, 0, 0, .005); k.box(.05, .012, .01, 'lime', -.02, -.232, .064);
    k.cut([[0, .028], [.33, .1], [.345, .045], [.02, -.045]], .026, 'steel', .07, -.125); for (let i = 0; i < 9; i++) { k.Y(.004, .004, .075, 'blade', .115 + i * .031, -.045 + i * .0076, 0, .22, 6); k.Y(.0085, .0085, .006, 'steel', .107 + i * .031, -.008 + i * .0076, 0, .22, 8); }
    return { fore: [.2, -.02], muzzle: [.5, .09] }; }],
  railgun: ['ranged', 'Railgun', k => {
    k.cut([[-.2, .02], [-.21, .12], [-.16, .16], [.24, .16], [.32, .13], [.32, .01], [.26, -.02], [-.12, -.02]], .07, 'white', 0, 0, { bev: .016 }); k.box(.16, .05, .108, 'gun', .1, .105, 0, 0, .008); for (let i = 0; i < 3; i++) k.box(.03, .022, .112, 'cyan', .06 + i * .045, .105, 0, 0, .004); k.box(.3, .016, .108, 'teal', .04, .0, 0, 0, .004);
    for (const s of [-1, 1]) { k.cut([[0, 0], [.8, 0], [.86, s * .02], [.82, s * .045], [.02, s * .05]], .036, 'gun', .3, .07 + s * .035); k.box(.76, .008, .022, 'cyan', .7, .07 + s * .033, 0, 0, .002); }
    for (let i = 0; i < 6; i++) { k.cut([[-.018, -.1], [.018, -.1], [.026, -.03], [.026, .03], [.018, .1], [-.018, .1], [-.026, .03], [-.026, -.03]], .062, 'steel', .38 + i * .13, .07); k.box(.018, .05, .088, 'cyan', .38 + i * .13, .07, 0, 0, .004); }
    k.X(.046, .046, .22, 'teal', .03, -.035, .06); for (const x of [-.09, .15]) k.X(.05, .05, .02, 'steel', x, -.035, .06); k.wire([[.15, -.03, .06], [.24, -.07, .06], [.33, -.02, .05], [.38, .0, .03]], .011, 'black');
    k.X(.04, .034, .09, 'gun', .19, .225); k.X(.03, .03, .17, 'gun', .08, .225); k.X(.035, .035, .005, 'cyan', .237, .225); for (const x of [.03, .13]) k.box(.02, .05, .03, 'black', x, .185);
    grip(k, -.05, -.085, .18, .09, .22, .05); guard(k, .05, -.02, .045); k.cut([[0, .05], [-.2, .05], [-.22, .04], [-.23, -.1], [-.19, -.11], [-.13, -.04], [0, -.04]], .05, 'black', -.2, .075, { bev: .012 }); k.box(.025, .165, .08, 'rubber', -.435, .045, 0, 0, .01);
    return { fore: [.26, .0], muzzle: [1.15, .07] }; }],
  rocket: ['ranged', 'Rocket launcher', k => {
    k.X(.098, .098, .92, 'olive', .07, .13, 0, 0, 28); for (const x of [-.34, -.12, .3]) k.X(.106, .106, .035, 'gun', x, .13, 0, 0, 28); k.X(.112, .124, .07, 'gun', .53, .13, 0, 0, 28); k.lathe([[.085, 0], [.1, .02], [.115, .06], [.165, .17], [.155, .17], [.105, .06], [.085, .02]], 'gun', -.38, .13, 0, LIMIT, 28); k.X(.08, .08, .01, 'rubber', -.41, .13);
    k.X(.108, .108, .05, 'yellow', .42, .13, 0, 0, 28); for (let i = 0; i < 3; i++) k.box(.045, .006, .1, 'yellow', -.24, .226 - i * .0, (i - 1) * .001, 0, .002);
    k.lathe([[0, .28], [.02, .25], [.062, .12], [.078, .04], [.078, 0], [.045, -.02], [.045, -.06]], 'orange', .6, .13, 0, -LIMIT, 26); k.X(.08, .08, .022, 'steel', .605, .13, 0, 0, 26); k.X(.05, .05, .04, 'yellow', .57, .13);
    grip(k, .0, -.075, .2, .085, .16, .05); guard(k, .075, .012, .042); k.cut([[-.035, .07], [.035, .07], [.03, -.09], [-.03, -.09]], .046, 'black', .31, -.05, { bev: .012 });
    k.box(.16, .11, .05, 'gun', .12, .29, .02, 0, .012); k.box(.012, .07, .036, 'cyan', .203, .295, .02); k.box(.02, .04, .03, 'black', .12, .235, .02); k.box(.13, .03, .09, 'black', -.2, .02, 0, 0, .012); k.wire([[-.3, .03, .05], [-.12, -.07, .07], [.1, -.02, .07], [.25, .03, .05]], .01, 'sand', 16);
    return { fore: [.3, -.06], muzzle: [.85, .13] }; }],

  katana: ['melee', 'Katana', k => {
    const n = 18, curve = u => u * u * .1, spine = [], belly = [], line = [];
    for (let i = 0; i <= n; i++) { const u = i / n, x = .15 + u * .94; spine.push([x, curve(u) + .026]); if (u < .95) { belly.push([x, curve(u) - .03]); line.push([x, curve(u) - .012 + Math.sin(i * 2.1) * .003]); } }
    const tip = [1.155, .128], low = [1.11, .085];
    k.cut([...spine, tip, low, ...belly.reverse()], .012, 'blade', 0, 0, { bev: .003, thin: (x, y) => { const u = (x - .15) / .94, d = (y - curve(u) + .03) / .056; return .35 + Math.min(1, Math.max(0, d)) * .9; } });
    k.cut([[1.085, .1], low, ...belly, ...line], .006, 'edge', 0, 0, { bev: .002 }); // the bright tempered line
    k.X(.03, .03, .035, 'brass', .15, -.002, 0, 0, 6); k.X(.078, .078, .012, 'gun', .128, 0, 0, 0, 28); k.X(.066, .066, .018, 'brass', .128, 0, 0, 0, 28); k.X(.024, .025, .32, 'black', -.04, 0); k.X(.03, .028, .03, 'brass', -.205, 0);
    for (let i = 0; i < 7; i++) for (const s of [-1, 1]) k.box(.012, .066, .056, 'teal', -.17 + i * .043, 0, 0, s * .6, .004);
    return { fore: [-.13, 0], muzzle: [1.1, .1], edge: [[.35, .0], [1.14, .1]] }; }],
  axe: ['melee', 'Fire axe', k => {
    k.wire([[-.22, -.03, 0], [-.14, -.012, 0], [.02, .006, 0], [.3, 0, 0], [.6, -.004, 0], [.92, 0, 0]], .0265, 'wood', 34); k.lathe([[0, -.03], [.03, -.03], [.036, -.01], [.026, .03]], 'dark', -.215, -.028, 0, -LIMIT, 14); for (let i = 0; i < 7; i++) k.X(.031, .031, .014, 'rubber', -.14 + i * .026, -.008 + i * .002);
    // bit: narrow at the handle, flaring to a long curved edge, thin at the front
    const body = [[-.062, -.03], [.062, -.03], [.066, .06], [.085, .13], [.125, .195], [.185, .25]], arc = [], rim = [], N = 12; for (let i = 0; i <= N; i++) { const u = i / N, x = .185 - u * .35; arc.push([x, .25 + Math.sin(u * Math.PI) * .042 - u * .012]); rim.push([x * 1.06 + .0, .29 + Math.sin(u * Math.PI) * .06 - u * .012]); }
    const thin = (x, y) => 1 - .8 * Math.min(1, Math.max(0, (y - .04) / .27));
    k.cut([...body, ...arc.slice(1, -1), [-.165, .238], [-.105, .18], [-.076, .12], [-.066, .06]], .07, 'orange', .8, 0, { thin }); k.cut([...arc, ...rim.reverse()], .07, 'edge', .8, -.004, { thin, bev: .003 });
    k.cut([[-.05, .02], [.05, .02], [.04, -.05], [.012, -.14], [-.045, -.235], [-.035, -.13], [-.055, -.05]], .06, 'steel', .8, -.02, { thin: (x, y) => 1 - .8 * Math.min(1, Math.max(0, -y / .22)) }); // pick
    k.box(.15, .095, .094, 'gun', .8, 0, 0, 0, .016); k.box(.024, .04, .05, 'pale', .885, 0, 0, 0, .006); screw(k, .765, .0, .048, .014); screw(k, .835, .0, .048, .014);
    return { fore: [.3, 0], muzzle: [.8, .25], edge: [[.45, .05], [1, .2]] }; }],
  chainsaw: ['melee', 'Chainsaw', k => {
    k.cut([[-.16, -.09], [-.17, .06], [-.12, .13], [.12, .14], [.22, .1], [.25, .02], [.24, -.09], [.18, -.12], [-.1, -.12]], .13, 'orange', .02, .01, { bev: .026 }); k.cut([[-.1, .0], [-.08, .06], [.1, .065], [.13, .0]], .15, 'black', .01, .125, { bev: .014 }); for (let i = 0; i < 5; i++) k.box(.012, .07, .19, 'black', -.09 + i * .03, .03, 0, .25, .003);
    k.Z(.062, .194, 'gun', .1, .0); k.Z(.045, .206, 'black', .1, .0); k.box(.07, .012, .21, 'steel', .1, .0, 0, .6, .004); k.X(.022, .022, .07, 'steel', .22, -.075, .075); k.X(.028, .028, .02, 'gun', .255, -.075, .075); k.Y(.02, .02, .03, 'black', -.07, .2, .03); k.box(.05, .012, .03, 'yellow', .0, .2, -.02);
    k.cut([[0, -.068], [.62, -.058], [.69, -.035], [.715, 0], [.69, .042], [.62, .064], [0, .072]], .016, 'steel', .25, 0, { bev: .003 }); for (let i = 0; i < 4; i++) k.Z(.018, .026, 'gun', .38 + i * .12, .002, 0, 12); k.cut([[0, .012], [.5, .01], [.5, -.004], [0, -.004]], .024, 'black', .34, -.032, { bev: .001 });
    const tooth = (x, y, s) => { k.box(.03, .014, .03, 'black', x, y, 0, 0, .003); k.cut([[-.012, 0], [.012, 0], [.014, s * .026], [-.004, s * .016]], .018, 'edge', x, y + s * .004, { bev: .002 }); };
    k.chain(1, () => { for (let i = 0; i < 16; i++) tooth(.26 + i * .041, .078 - i * .0006, 1); }); k.chain(-1, () => { for (let i = 0; i < 16; i++) tooth(.26 + i * .041, -.074 + i * .0008, -1); }); for (let i = 0; i < 5; i++) { const a = -1.15 + i * .575; k.box(.03, .024, .026, 'edge', .9 + Math.cos(a) * .072, .002 + Math.sin(a) * .066, 0, a, .004); }
    k.wire([[.16, .1, .1], [.13, .27, .09], [.1, .285, 0], [.13, .27, -.09], [.16, .1, -.1]], .019, 'black', 26); k.cut([[-.012, 0], [.012, 0], [.05, .12], [.028, .135]], .15, 'black', .2, .14, { bev: .008 });
    k.wire([[-.14, .1, 0], [-.27, .1, 0], [-.335, .03, 0], [-.31, -.075, 0], [-.14, -.09, 0]], .024, 'black', 24); k.box(.045, .03, .02, 'yellow', -.23, .07, 0, .1, .006);
    return { fore: [.1, .24], muzzle: [.95, 0], edge: [[.3, 0], [.95, 0]] }; }],
  sledge: ['melee', 'Sledgehammer', k => {
    k.X(.028, .024, 1.0, 'yellow', .32, 0); k.lathe([[0, -.02], [.034, -.02], [.038, 0], [.03, .3], [.026, .31]], 'rubber', -.2, 0, 0, -LIMIT, 18); for (let i = 0; i < 6; i++) k.X(.036, .036, .01, 'black', -.15 + i * .036, 0); k.X(.031, .031, .06, 'black', .7, 0);
    const oct = (r, h, y, paint) => k.add(new THREE.CylinderGeometry(r, r, h, 8), paint, .84, y, 0, 0, Math.PI / 8, 0);
    oct(.092, .2, 0, 'gun'); for (const s of [-1, 1]) { k.add(new THREE.CylinderGeometry(s > 0 ? .112 : .092, s > 0 ? .092 : .112, .05, 8), 'gun', .84, s * .125, 0, 0, Math.PI / 8, 0); oct(.114, .07, s * .183, 'steel'); k.add(new THREE.CylinderGeometry(s > 0 ? .1 : .114, s > 0 ? .114 : .1, .016, 8), 'edge', .84, s * .226, 0, 0, Math.PI / 8, 0); }
    k.box(.2, .075, .2, 'gun', .84, 0, 0, 0, .02); k.box(.02, .05, .05, 'yellow', .945, 0); k.box(.1, .03, .205, 'yellow', .84, 0, 0, 0, .004);
    return { fore: [.32, 0], muzzle: [.84, .2], edge: [[.5, 0], [1.02, 0]] }; }],
  bat: ['melee', 'Nail bat', k => {
    k.lathe([[0, -.15], [.03, -.15], [.043, -.138], [.043, -.122], [.027, -.105], [.024, -.05], [.025, .12], [.032, .28], [.047, .45], [.063, .62], [.071, .76], [.069, .84], [.055, .885], [.03, .9], [0, .903]], 'pale', 0, 0, 0, -LIMIT, 26); for (let i = 0; i < 9; i++) k.X(.0305, .0305, .02, i % 2 ? 'black' : 'rubber', -.08 + i * .024, 0, 0, .12);
    for (const x of [.47, .845]) k.X(x < .6 ? .052 : .071, x < .6 ? .054 : .069, .022, 'gun', x, 0); // iron bands
    const R = x => x < .62 ? .063 - (.62 - x) * .1 : .07;
    for (let i = 0; i < 15; i++) { // driven right through: head on one side, point out of the other
      const x = .52 + (i % 5) * .073 + (i % 3) * .012, a = i * 2.4 + .3, r = R(x), c = Math.cos(a), s = Math.sin(a), lean = ((i * 7) % 5 - 2) * .09, h = .095 + (i % 4) * .016;
      k.add(new THREE.ConeGeometry(.0125, h, 7), 'steel', x + lean * .05, c * (r + h * .45), s * (r + h * .45), a, 0, -lean);
      k.add(new THREE.CylinderGeometry(.02, .02, .008, 10), 'steel', x, -c * (r + .006), -s * (r + .006), a, 0, 0); }
    const w = []; for (let i = 0; i <= 90; i++) { const u = i / 90, a = u * 26, x = .55 + u * .25; w.push([x, Math.cos(a) * (R(x) + .007), Math.sin(a) * (R(x) + .007)]); } k.wire(w, .0042, 'gun', 150);
    return { fore: [.14, 0], muzzle: [.8, 0], edge: [[.45, 0], [.92, 0]] }; }],

  grenade: ['utility', 'Frag grenade', k => {
    k.lathe([[0, -.115], [.045, -.113], [.078, -.085], [.094, -.04], [.096, .01], [.084, .055], [.055, .085], [.04, .1], [0, .1]], 'olive'); const rows = [[-.082, .07, 7], [-.043, .086, 9], [.0, .09, 9], [.041, .08, 9]];
    rows.forEach(([y, r, n], j) => { for (let i = 0; i < n; i++) { const a = i / n * 6.2832; k.box(.05, .034, .042, 'olive', Math.sin(a) * r, y, Math.cos(a) * r, 0, .009, 0, a); } });
    k.Y(.042, .042, .035, 'steel', 0, .115); k.box(.085, .045, .05, 'steel', .008, .148, 0, 0, .012); k.cut([[-.02, .02], [.06, .02], [.1, -.02], [.125, -.13], [.112, -.16], [.1, -.13], [.078, -.03], [.045, -.0], [-.02, -.002]], .024, 'steel', .0, .165, { bev: .003 }); k.X(.006, .006, .1, 'brass', -.02, .15, 0, 0, 8); k.ring(.045, .0075, 'yellow', -.112, .145, 0, 0, .3); k.Y(.082, .082, .008, 'yellow', 0, .058);
    return { muzzle: [0, 0] }; }],
  shield: ['utility', 'Riot shield', k => {
    const arc = (r, h, y, paint, w = 1.02) => k.add(new THREE.CylinderGeometry(r, r, h, 26, 1, true, LIMIT - w / 2, w), paint, -.36, y, 0), R = .62;
    for (const r of [R + .012, R - .004]) for (const [y, h] of [[-.45, .07], [.65, .07], [.1, .045]]) arc(r, h, y, 'black'); for (const z of [-1, 1]) k.box(.035, 1.17, .045, 'black', -.36 + Math.cos(.51) * R, .1, z * Math.sin(.51) * R, 0, .014); arc(R + .02, .17, .1, 'gun', .5);
    for (const [y, w] of [[-.45, .4], [.65, .4], [-.45, 0], [.65, 0], [-.45, -.4], [.65, -.4]]) k.X(.014, .014, .012, 'steel', -.36 + Math.cos(w) * (R + .016), y, Math.sin(w) * (R + .016), 0, 8);
    k.box(.03, .18, .4, 'black', .23, .1, 0, 0, .012); k.wire([[.22, .22, .1], [.07, .2, .1], [.03, .1, .1], [.07, .0, .1], [.22, -.02, .1]], .018, 'rubber'); k.box(.02, .34, .1, 'black', .2, .1, -.12, 0, .01); k.box(.012, .06, .3, 'white', .283, .1, 0, 0, .004);
    return { muzzle: [.3, 0], glass: [R, 1.04, 1.13, .1] }; }],
  grapple: ['utility', 'Grapple hook', k => {
    k.cut([[-.1, .02], [-.11, .1], [-.06, .14], [.2, .135], [.24, .11], [.24, .03], [.18, .01]], .07, 'teal', 0, 0, { bev: .014 }); grip(k, -.03, -.08, .19, .09, .2, .05); guard(k, .06, .0, .042); k.box(.08, .03, .104, 'black', .17, .1, 0, 0, .006);
    k.Z(.082, .02, 'steel', .05, .1, .048); k.Z(.082, .02, 'steel', .05, .1, .108); k.Z(.02, .13, 'gun', .05, .1, .07); for (let i = 0; i < 4; i++) k.ring(.066 - (i % 2) * .008, .012, 'sand', .05, .1, .062 + i * .011); k.wire([[.1, .15, .08], [.2, .16, .06], [.28, .1, .02], [.32, .085, 0]], .009, 'sand');
    k.X(.036, .034, .07, 'gun', .27, .08); k.X(.017, .017, .17, 'steel', .37, .08); k.X(.028, .028, .035, 'gun', .45, .08); k.X(.02, .001, .1, 'edge', .515, .08);
    for (let i = 0; i < 3; i++) { const a = i * 2.094 + LIMIT, c = Math.cos(a), s = Math.sin(a), at = (x, r) => [x, .08 + s * r, c * r]; k.wire([at(.455, .02), at(.52, .055), at(.52, .105), at(.46, .135), at(.4, .13)], .0125, 'steel', 14); k.add(new THREE.ConeGeometry(.02, .05, 8), 'edge', ...at(.385, .125), 0, 0, LIMIT); }
    return { muzzle: [.55, .08] }; }],
  jetpack: ['utility', 'Jetpack', k => {
    for (const s of [-1, 1]) {
      k.lathe([[0, .3], [.03, .295], [.065, .265], [.09, .2], [.1, .13], [.1, -.16], [.085, -.21], [.05, -.225], [0, -.225]], 'white', s * .125, .02); k.lathe([[.045, 0], [.06, -.03], [.092, -.12], [.084, -.12], [.052, -.03], [.035, 0]], 'gun', s * .125, -.2); k.Y(.055, .055, .01, 'amber', s * .125, -.245);
      for (const y of [.15, -.1]) k.Y(.104, .104, .035, 'orange', s * .125, y); k.Y(.105, .105, .008, 'black', s * .125, .025); k.cut([[0, .1], [.075, -.04], [.075, -.1], [0, -.08]].map(([a, b]) => [a * s, b]), .014, 'orange', s * .22, -.1, { bev: .004 }); k.Y(.014, .014, .04, 'steel', s * .125, .335); }
    k.box(.15, .34, .12, 'gun', 0, .02, 0, 0, .03); k.Z(.045, .03, 'black', 0, .09, .07); k.Z(.034, .034, 'cyan', 0, .09, .071); k.box(.08, .03, .02, 'yellow', 0, .0, .066); for (const s of [-1, 1]) k.wire([[s * .05, -.1, .06], [s * .06, -.17, .08], [s * .125, -.18, .09], [s * .125, -.13, .1]], .011, 'steel', 12); for (const s of [-1, 1]) k.wire([[s * .06, .17, -.05], [s * .08, .16, -.16], [s * .08, -.05, -.17], [s * .06, -.12, -.05]], .016, 'black', 14);
    return { muzzle: [0, -.4] }; }],
  trap: ['utility', 'Bear trap', k => {
    k.box(.76, .024, .07, 'gun', 0, -.105, 0, 0, .006); k.box(.07, .022, .46, 'gun', 0, -.107, 0, 0, .006); k.add(new THREE.CylinderGeometry(.105, .115, .022, 24), 'steel', 0, -.078, 0); k.add(new THREE.CylinderGeometry(.07, .07, .01, 24), 'amber', 0, -.066, 0);
    for (const s of [-1, 1]) { k.cut([[0, 0], [.13, .012], [.15, .035], [.13, .055], [0, .035]].map(([a, b]) => [a * s, b]), .09, 'steel', s * .275, -.1, { bev: .006 }); k.box(.05, .075, .12, 'gun', s * .29, -.07, 0, 0, .01); k.Z(.016, .14, 'steel', s * .29, -.055); }
    for (let i = 0; i < 6; i++) k.ring(.022, .0065, 'gun', .42 + i * .032, -.105 - (i % 2) * .006, .02, i % 2 ? LIMIT : .3);
    for (const [name, s] of [['jawA', 1], ['jawB', -1]]) k.sub(name, 0, -.055, s * .012, () => { k.ring(.275, .021, 'steel', 0, 0, 0, 0, 0, 0, Math.PI, 30); for (let i = 1; i < 11; i++) { const a = i / 11 * Math.PI; k.add(new THREE.ConeGeometry(.024, .1, 4), 'edge', Math.cos(a) * .232, Math.sin(a) * .232, 0, 0, 0, a + LIMIT); } });
    return { muzzle: [0, 0] }; }],
  patch: ['utility', 'Patch kit', k => {
    k.box(.44, .15, .16, 'white', 0, -.075, 0, 0, .035); k.box(.44, .13, .16, 'white', 0, .078, 0, 0, .035); k.box(.425, .014, .15, 'gun', 0, .006, 0, 0, .004); for (const x of [-.2, .2]) for (const y of [-.135, .13]) k.box(.055, .04, .172, 'gun', x, y, 0, 0, .012);
    for (const s of [-1, 1]) { k.box(.19, .06, .012, 'teal', 0, -.02, s * .083, 0, .005); k.box(.06, .19, .012, 'teal', 0, -.02, s * .083, 0, .005); k.box(.04, .06, .02, 'steel', s * .13, .005, .082, 0, .005); }
    k.wire([[-.085, .135, 0], [-.085, .195, 0], [-.06, .212, 0], [.06, .212, 0], [.085, .195, 0], [.085, .135, 0]], .015, 'black', 24); k.X(.022, .022, .1, 'rubber', 0, .212);
    return { muzzle: [0, 0] }; }],
  spare: ['utility', 'Spare limb', k => { // a workshop arm: socket, piston, elbow, three-fingered grabber
    k.lathe([[.085, .3], [.118, .3], [.124, .28], [.112, .12], [.082, .06], [.0, .05]], 'orange', 0, .06); k.lathe([[0, .22], [.09, .23], [.1, .295], [.08, .3]], 'rubber', 0, .06); for (const y of [.31, .19]) k.Y(.123, .12, .022, 'black', 0, y); k.box(.04, .045, .02, 'steel', .02, .31, .122);
    k.Y(.04, .04, .1, 'gun', 0, .08); k.Z(.058, .12, 'gun', 0, .02); k.Z(.036, .134, 'yellow', 0, .02); k.Y(.026, .026, .24, 'steel', .02, -.12); k.Y(.016, .016, .2, 'brass', -.038, -.1); k.Y(.024, .024, .09, 'gun', -.038, -.05); k.wire([[.03, .1, .05], [.08, .0, .05], [.075, -.13, .04], [.035, -.23, .03]], .01, 'teal', 14);
    k.lathe([[0, .035], [.05, .035], [.058, .015], [.058, -.02], [.045, -.035], [0, -.035]], 'orange', 0, -.255); for (let i = 0; i < 3; i++) { const a = i * 2.094 + .4, c = Math.cos(a), s = Math.sin(a), at = (r, y) => [c * r, y, s * r]; k.wire([at(.035, -.28), at(.075, -.33), at(.07, -.4), at(.03, -.45)], .0165, 'gun', 12); k.add(new THREE.SphereGeometry(.021, 10, 8), 'rubber', ...at(.03, -.45)); }
    return { muzzle: [0, 0] }; }],
};
/** Things in flight. Not items: they are only ever seen as shots. */
export const PROPS = {
  rocketShot: ['ranged', 'Rocket', k => {
    k.X(.052, .052, .34, 'olive', .02, 0); k.lathe([[0, .2], [.018, .18], [.05, .08], [.062, .02], [.062, 0], [0, 0]], 'orange', .18, 0, 0, -LIMIT, 20); k.X(.056, .056, .03, 'yellow', .1, 0); k.X(.035, .05, .05, 'gun', -.17, 0); k.X(.03, .03, .01, 'amber', -.198, 0);
    for (let i = 0; i < 4; i++) { const a = i * LIMIT + .785; k.add(new THREE.BoxGeometry(.12, .1, .01), 'gun', -.12, Math.cos(a) * .08, Math.sin(a) * .08, a); } return { muzzle: [-.2, 0] }; }],
  hook: ['utility', 'Hook', k => { k.X(.017, .017, .16, 'steel', -.02, 0); k.X(.02, .001, .1, 'edge', .11, 0);
    for (let i = 0; i < 3; i++) { const a = i * 2.094 + LIMIT, c = Math.cos(a), s = Math.sin(a), at = (x, r) => [x, s * r, c * r]; k.wire([at(.05, .02), at(.11, .06), at(.11, .11), at(.05, .14), at(-.01, .135)], .0135, 'steel', 14); k.add(new THREE.ConeGeometry(.021, .055, 8), 'edge', ...at(-.03, .13), 0, 0, LIMIT); } return { muzzle: [0, 0] }; }],
  nail: ['ranged', 'Nail', k => { k.X(.0085, .0085, .2, 'steel', -.08, 0, 0, 0, 7); k.X(.0085, .0005, .035, 'edge', .037, 0, 0, 0, 7); k.X(.022, .022, .01, 'steel', -.18, 0, 0, 0, 10); return { muzzle: [0, 0] }; }],
};
export const CLASS = { ranged: 0xffffff, melee: 0x7fe0ff, utility: 0x7dffb0 };

/** One material for every item. Blood, heat (how hard the glowing parts glow) and chain position belong to each copy. */
function material() {
  const m = std(0xffffff, 1, 1, { body: true, grime: .3, gore: 0, bump: .1 }), base = m.onBeforeCompile, u = m.userData.u;
  u.uHeat = { value: 1 }; u.uChain = { value: 0 }; m.vertexColors = true; m.customProgramCacheKey = () => 'item';
  m.onBeforeCompile = s => {
    base(s);
    s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nattribute vec4 aM; varying vec4 vM; uniform float uChain;').replace('#include <begin_vertex>', '#include <begin_vertex>\nvM=aM; transformed.x+=aM.w*uChain;');
    s.fragmentShader = s.fragmentShader.replace('#include <common>', '#include <common>\nvarying vec4 vM; uniform float uHeat;')
      .replace('#include <roughnessmap_fragment>', '#include <roughnessmap_fragment>\nroughnessFactor=vM.x;').replace('#include <metalnessmap_fragment>', '#include <metalnessmap_fragment>\nmetalnessFactor=vM.y;')
      .replace('#include <emissivemap_fragment>', '#include <emissivemap_fragment>\ntotalEmissiveRadiance+=vColor.rgb*vM.z*(vM.z>1.?uHeat:1.)*(1.-bM);');
  };
  return m;
}
/** Outline shell with rounded-off normals, so the line has no gaps at hard corners. */
function shell(parts) {
  return mergeGeometries(parts.map(p => { const g = new THREE.BufferGeometry(); g.setAttribute('position', p.attributes.position.clone()); const q = mergeVertices(g, 1e-4); q.computeVertexNormals(); return q; }));
}
let crackTex;
function cracks() {
  return crackTex ??= canvasTex(512, 512, (g, w) => { // red = how early each crack shows. Two impact points with rays and rings.
    g.fillStyle = '#000'; g.fillRect(0, 0, w, w); let s = 5; const r = () => (s = s * 16807 % 2147483647) / 2147483647;
    for (const [cx, cy, n] of [[230, 190, 13], [330, 380, 10], [140, 420, 7]]) for (let i = 0; i < n; i++) {
      let a = i / n * 6.28 + r() * .3, x = cx, y = cy; const L = 90 + r() * 260;
      for (let d = 0; d < L; d += 16) { const nx = x + Math.cos(a) * 16, ny = y + Math.sin(a) * 16; g.strokeStyle = `rgb(${255 - d * .7 | 0},0,0)`; g.lineWidth = 4 - d / 110; g.beginPath(); g.moveTo(x, y); g.lineTo(nx, ny); g.stroke(); if (r() < .35) { const b = a + 1.57; g.lineWidth = 1.6; g.beginPath(); g.moveTo(nx, ny); g.lineTo(nx + Math.cos(b) * (14 + d * .28), ny + Math.sin(b) * (14 + d * .28)); g.stroke(); } x = nx; y = ny; a += (r() - .5) * .5; }
    }
  });
}
function glassMat() {
  const m = new THREE.MeshPhysicalMaterial({ color: 0xa9c8d8, roughness: .1, transparent: true, opacity: .34, side: THREE.DoubleSide, clearcoat: 1, depthWrite: false }), u = m.userData.u = { uCrack: { value: 0 }, uCracks: { value: cracks() } };
  m.customProgramCacheKey = () => 'visor';
  m.onBeforeCompile = s => {
    Object.assign(s.uniforms, u); s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nvarying vec2 vC;').replace('#include <begin_vertex>', '#include <begin_vertex>\nvC=uv;');
    s.fragmentShader = s.fragmentShader.replace('#include <common>', '#include <common>\nvarying vec2 vC; uniform float uCrack; uniform sampler2D uCracks;')
      .replace('#include <emissivemap_fragment>', '#include <emissivemap_fragment>\nfloat ck=texture2D(uCracks,vC).r; ck=uCrack>.01?smoothstep(1.02-uCrack,1.1-uCrack,ck)*step(.05,ck):0.; diffuseColor.a=mix(diffuseColor.a,.95,ck); diffuseColor.rgb=mix(diffuseColor.rgb,vec3(1.),ck); totalEmissiveRadiance+=vec3(.55,.62,.68)*ck;');
  };
  return m;
}

const baked = {}, lines = {};
function bake(id) {
  const k = kit(), info = (ITEMS[id] ?? PROPS[id])[2](k), out = { info, parts: [] };
  for (const [name, { list, at }] of Object.entries(k.subs)) out.parts.push({ name, at, geo: mergeVertices(mergeGeometries(list), 1e-5), hull: shell(list) });
  if (info.glass) { const [r, w, h, y] = info.glass; out.glass = new THREE.CylinderGeometry(r, r, h, 30, 1, true, LIMIT - w / 2, w); out.glass.translate(-.36, y, 0); }
  return out;
}
/** Cheap after the first call for an id: geometry and shader are shared. userData: id, cls, label, fore, muzzle, edge, hull[] and set({ gore, heat, chain, crack }). */
export function makeItem(id, { line = false } = {}) {
  const b = baked[id] ??= bake(id), [cls, label] = ITEMS[id] ?? PROPS[id], g = new THREE.Group(), mat = material(), u = mat.userData.u, hull = [], sub = {}; let glass;
  u.uSeed.value = id.length * 1.7 + id.charCodeAt(0);
  for (const p of b.parts) {
    const m = new THREE.Mesh(p.geo, mat); m.position.set(...p.at); m.castShadow = m.receiveShadow = true; sub[p.name] = m; g.add(m);
    if (line) { const c = lines[cls] ??= outline(new THREE.Group().add(Object.assign(new THREE.Mesh(p.hull), { castShadow: true })), new THREE.Color(CLASS[cls]).lerp(new THREE.Color(0xffffff), .6), .02)[0].material, h = new THREE.Mesh(p.hull, c); h.isOutline = true; m.add(h); hull.push(h); }
  }
  if (b.glass) { glass = new THREE.Mesh(b.glass, glassMat()); glass.renderOrder = 3; g.add(glass); }
  if (sub.jawA) { sub.jawA.rotation.x = .85; sub.jawB.rotation.x = -.85; }
  g.userData = { id, cls, label, fore: null, ...b.info, hull, sub,
    set({ gore, heat, chain, crack }) { if (gore !== undefined) u.uGore.value = gore; if (heat !== undefined) u.uHeat.value = heat; if (chain !== undefined) u.uChain.value = chain; if (crack !== undefined && glass) glass.material.userData.u.uCrack.value = crack; } };
  return g;
}
export const PITCH = .041; // distance between two teeth of the chainsaw: moving the chain by one pitch looks like endless running
