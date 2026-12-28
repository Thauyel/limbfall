// One batch for everything flat: smoke, fire, sparks, tracers, beams, rings, class shapes, scorch marks. One draw call, drawn in the order it was pushed.
import * as THREE from 'three';

export const K = { soft: 0, puff: 1, star: 2, streak: 3, ring: 4, shaft: 5, circle: 6, diamond: 7, cross: 8, flame: 9, bolt: 10, scorch: 11, bar: 12, mark: 13, cut: 14 };
export const BEHIND = 3;
const STRIDE = 17, MAX = 2600;

/** Tileable cloud noise, two channels, so the shader never has to compute any. */
function noise(n = 256) {
  const d = new Uint8Array(n * n * 4); let s = 9; const r = () => (s = s * 16807 % 2147483647) / 2147483647, ch = [new Float32Array(n * n), new Float32Array(n * n)];
  for (const c of ch) for (const [cells, k] of [[4, .5], [8, .27], [16, .15], [32, .08]]) {
    const g = Float32Array.from({ length: cells * cells }, r), at = (x, y) => g[(y % cells) * cells + x % cells], q = t => t * t * (3 - 2 * t);
    for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) { const u = x / n * cells, v = y / n * cells, i = u | 0, j = v | 0, a = q(u - i), b = q(v - j); c[y * n + x] += k * ((at(i, j) * (1 - a) + at(i + 1, j) * a) * (1 - b) + (at(i, j + 1) * (1 - a) + at(i + 1, j + 1) * a) * b); }
  }
  for (let i = 0; i < n * n; i++) { d[i * 4] = ch[0][i] * 255; d[i * 4 + 1] = ch[1][i] * 255; }
  const t = new THREE.DataTexture(d, n, n); t.wrapS = t.wrapT = THREE.RepeatWrapping; t.magFilter = THREE.LinearFilter; t.minFilter = THREE.LinearMipmapLinearFilter; t.generateMipmaps = true; t.needsUpdate = true; return t;
}

const VERT = /* glsl */`
attribute vec3 aO,aU,aV; attribute vec4 aC,aK; varying vec2 q; varying vec4 c; varying vec4 k; varying vec3 w;
void main(){ q=position.xy; c=aC; k=aK; w=aO+aU*q.x+aV*q.y; vec4 v=viewMatrix*vec4(w,1.); gl_Position=projectionMatrix*v;
  if(k.z>1.5){ k.z-=2.; v.z-=w.z+1.02; vec4 b=projectionMatrix*v; gl_Position.z=b.z/b.w*gl_Position.w; } } // same place on the screen, but behind every fighter and outline
`;
// k = kind, p, additive (1 = light, 0 = matter, BEHIND = light drawn behind all fighters), seed. Output is premultiplied, so light and matter share one blend mode.
const FRAG = /* glsl */`
varying vec2 q; varying vec4 c,k; varying vec3 w; uniform sampler2D uN; uniform float uT;
float edge(float d,float t){ float f=fwidth(d); return smoothstep(t+f,t-f,abs(d)); }
void main(){
  float kind=floor(k.x+.5),p=k.y,add=k.z,s=k.w,a=0.,r=length(q); vec3 col=c.rgb;
  if(kind<.5){ a=max(0.,1.-r); a=a*a*(.4+.6*a); }
  else if(kind<1.5){ // puff. p > 0 burns: 1 white hot, 0 out. The rim cools first, so fire folds into smoke.
    if(r>1.) discard;
    vec2 uv=q*.23+vec2(s*3.17,s*7.31); float n=texture2D(uN,uv).r, m=texture2D(uN,uv*2.7+n*.35).g, up=texture2D(uN,uv+vec2(-.035,.05)).r;
    float d=(1.-r)*1.35+(n-.5)*1.9+(m-.5)*.9; a=smoothstep(.12,.75,d)*smoothstep(1.,.7,r);
    float lit=clamp(.72+(n-up)*3.4+q.y*.22+(m-.5)*.5,.22,1.35), h=clamp(p*1.7-(.9-d)*.75-(1.-p)*(.4+n*.5),0.,1.);
    col*=lit; if(p>0.){ vec3 f=mix(vec3(.62,.17,.02),vec3(2.2,.78,.1),smoothstep(.1,.6,h))*(.45+.7*lit); f=mix(f,vec3(3.4,2.1,.7),smoothstep(.7,1.05,h)); col=mix(col,f,smoothstep(.03,.3,h)); }
  }
  else if(kind<2.5){ // star of uneven spikes, p = how many
    float t=(atan(q.y,q.x)/6.2832+.5)*p+s, i=floor(t), f=abs(fract(t)-.5)*2., L=.45+.55*fract(sin((mod(i,p)+s*13.)*127.1)*43758.5);
    float x=1.-r/L; a=x>0.?smoothstep(1.,.0,f*(.35+r*3.2)/max(x,.02)*.9):0.; a=max(a*min(1.,x*2.5),smoothstep(.32,.0,r)); col=mix(col,vec3(max(col.r,max(col.g,col.b))*1.25),smoothstep(.34,.05,r)); }
  else if(kind<3.5){ float x=q.x*.5+.5; a=exp(-q.y*q.y*7.)*x*x*smoothstep(1.,.93,x)*smoothstep(1.,.75,abs(q.y)); col=mix(col,vec3(max(col.r,max(col.g,col.b))),x*x*.5); }
  else if(kind<4.5){ float n=texture2D(uN,q*.35+s).r; float e=1.-p; a=smoothstep(e-.02,.93,r)*smoothstep(1.,.95,r); a*=.65+.7*n; }
  else if(kind<5.5){ float x=1.-abs(q.x); a=(x*x*.55+smoothstep(.8,1.,x)*.45)*mix(1.,.12,q.y*.5+.5)*(.85+.15*texture2D(uN,vec2(q.x*.2+s,q.y*.4-uT*.12)).r); }
  else if(kind<6.5){ a=edge(r-.94,p); }
  else if(kind<7.5){ a=edge((abs(q.x)+abs(q.y)-.96)*.7071,p); }
  else if(kind<8.5){ vec2 b=abs(q); float d=max(min(max(b.x-.95,b.y-.35),max(b.x-.35,b.y-.95)),-1.); vec2 e=b-.35; if(d<0.&&min(e.x,e.y)<0.){ d=max(d,-.94); } a=edge(d,p); }
  else if(kind<9.5){ // flame lick along +x, p = how ragged
    float x=q.x*.5+.5, n=texture2D(uN,vec2(q.x*.3-uT*2.6+s,q.y*.35+s*3.)).r; float wd=mix(.5,.06,x)*(1.+(n-.5)*p*2.2)*smoothstep(-.02,.12,x);
    a=smoothstep(wd,wd*.25,abs(q.y+(n-.5)*p*x*1.2))*smoothstep(1.,.55,x+(n-.5)*p); col=mix(col,vec3(max(col.r,max(col.g,col.b))*1.2),smoothstep(.55,0.,x)*smoothstep(.3,0.,abs(q.y))); }
  else if(kind<10.5){ // electric line, p = how wild
    float n=texture2D(uN,vec2(q.x*s*.6+uT*.7,uT*1.9+s)).r-.5, m=texture2D(uN,vec2(q.x*s*2.4-uT,uT*3.1)).g-.5; float d=abs(q.y-(n*1.6+m*.7)*p); a=exp(-d*26.)+exp(-d*6.)*.22; a*=smoothstep(1.,.96,abs(q.x)); }
  else if(kind<11.5){ // burn mark; c.r and c.g are the ends of the platform it lies on
    if(w.x<c.r||w.x>c.g) discard; float n=texture2D(uN,q*.3+s).r,m=texture2D(uN,vec2(atan(q.y,q.x)*.6,s)).r; a=smoothstep(1.02,.4,r+(m-.5)*.8)*min(1.,.72+.6*n); col=vec3(0.); }
  else if(kind>12.5){ // bullet marks and cuts. p = what was hit: 0 tile and stone, 1 metal, 2 wood, 3 snow. c.r and c.g are the ends of the platform, c.b the light there
    if(w.x<c.r||w.x>c.g) discard; float n=texture2D(uN,q*.4+s).r-.5, ang=atan(q.y,q.x), m=texture2D(uN,vec2(ang*1.3,s)).g-.5, hit, rim;
    if(kind>13.5){ float e=texture2D(uN,vec2(q.x*1.7,s)).g-.5, wd=(1.-q.x*q.x)*(.5+.4*q.x+e), d=(q.y+n*.6+e*.5)/max(.04,wd); hit=smoothstep(.6,.3,abs(d)); rim=smoothstep(1.3,.7,d)*smoothstep(-.1,.3,d)*.8; }
    else { float d=r+n*.7+m*.3, deep_=.2+.2*fract(s*5.37); hit=smoothstep(deep_+.1,deep_-.04,d)*(.6+.4*fract(s*3.1)); rim=smoothstep(.82,.55,d)*(.55+.45*fract(s*7.7)); if(p<.5) rim=max(rim,smoothstep(.09,.02,abs(sin(ang*(1.+floor(fract(s*2.3)*3.)*.5)+s*11.+n*5.))*r)*smoothstep(1.,.5,r)*.7); }
    vec3 pale=p<.5?vec3(.33,.34,.33):p<1.5?vec3(.36,.38,.42):p<2.5?vec3(.42,.26,.13):vec3(.3,.4,.62), deep=p>2.5?vec3(.16,.22,.38):vec3(.02);
    col=mix(pale*(.75+.5*n)*c.b,deep*c.b,hit); a=max(rim*(p>2.5?.55:.85),hit); }
  else { float x=1.-abs(q.y); a=smoothstep(0.,.35,x)*smoothstep(1.,.97,abs(q.x)); }
  a*=c.a; if(a<.003) discard; if(kind>10.5&&kind<11.5) gl_FragColor=vec4(0.,0.,0.,a); else gl_FragColor=vec4(col*a,a*(1.-add));
}`;

export class Quads {
  constructor() {
    this.n = 0; this.data = new Float32Array(MAX * STRIDE); this.buf = new THREE.InstancedInterleavedBuffer(this.data, STRIDE, 1).setUsage(THREE.DynamicDrawUsage);
    const g = new THREE.InstancedBufferGeometry(), b = new THREE.PlaneGeometry(2, 2); g.index = b.index; g.setAttribute('position', b.attributes.position);
    for (const [name, size, at] of [['aO', 3, 0], ['aU', 3, 3], ['aV', 3, 6], ['aC', 4, 9], ['aK', 4, 13]]) g.setAttribute(name, new THREE.InterleavedBufferAttribute(this.buf, size, at));
    this.mat = new THREE.ShaderMaterial({ vertexShader: VERT, fragmentShader: FRAG, uniforms: { uN: { value: noise() }, uT: { value: 0 } }, transparent: true, depthWrite: false, side: THREE.DoubleSide,
      blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneMinusSrcAlphaFactor });
    this.mesh = new THREE.Mesh(g, this.mat); this.mesh.frustumCulled = false; this.mesh.renderOrder = 6;
  }
  begin(t) { this.n = 0; this.mat.uniforms.uT.value = t % 100; }
  /** Any quad: centre, half axes u and v, colour, opacity, kind, p, additive, seed. */
  raw(x, y, z, ux, uy, uz, vx, vy, vz, r, g, b, a, kind, p, add, seed) {
    if (this.n >= MAX || a <= 0) return; const d = this.data; let i = this.n++ * STRIDE;
    d[i++] = x; d[i++] = y; d[i++] = z; d[i++] = ux; d[i++] = uy; d[i++] = uz; d[i++] = vx; d[i++] = vy; d[i++] = vz; d[i++] = r; d[i++] = g; d[i++] = b; d[i++] = a; d[i++] = kind; d[i++] = p; d[i++] = add; d[i] = seed;
  }
  /** Facing the camera, turned by rot. hw and hh are half sizes. */
  put(kind, x, y, z, hw, hh, rot, r, g, b, a, p = 0, add = 1, seed = 0) { const c = Math.cos(rot), s = Math.sin(rot); this.raw(x, y, z, c * hw, s * hw, 0, -s * hh, c * hh, 0, r, g, b, a, kind, p, add, seed); }
  /** Lying on the floor. */
  flat(kind, x, y, z, hw, hd, r, g, b, a, p = 0, add = 1, seed = 0) { this.raw(x, y, z, hw, 0, 0, 0, 0, -hd, r, g, b, a, kind, p, add, seed); }
  /** A line from one point to another. */
  line(kind, x0, y0, x1, y1, z, hw, r, g, b, a, p = 0, add = 1, seed = 0) { const dx = (x1 - x0) / 2, dy = (y1 - y0) / 2, l = Math.hypot(dx, dy) || 1e-6; this.raw(x0 + dx, y0 + dy, z, dx, dy, 0, -dy / l * hw, dx / l * hw, 0, r, g, b, a, kind, p, add, seed); }
  end() { this.mesh.geometry.instanceCount = this.n; this.mesh.visible = this.n > 0; this.buf.clearUpdateRanges(); this.buf.addUpdateRange(0, this.n * STRIDE); this.buf.needsUpdate = true; }
}

/** Moving puffs and sparks. Plain arrays, oldest replaced first. */
const PF = 19, SP = 14;
export class Sparks {
  constructor(quads, world, puffs = 700, sparks = 900) { this.q = quads; this.w = world; this.np = puffs; this.ns = sparks; this.p = new Float32Array(puffs * PF); this.s = new Float32Array(sparks * SP); this.ip = this.is = 0; this.density = 1; }
  clear() { this.p.fill(0); this.s.fill(0); }
  /** heat 1 = fire that cools into smoke of the given colour over `burn` seconds. drag slows it, rise lifts it. */
  puff(x, y, z, vx, vy, s0, s1, life, r, g, b, a, { heat = 0, burn = .4, drag = 3, rise = 0, spin = 0, add = 0 } = {}) {
    const R = this.w.rnd, d = this.p; if (R() > this.density) return; let i = this.ip * PF; this.ip = (this.ip + 1) % this.np;
    d[i] = life; d[i + 1] = life; d[i + 2] = x; d[i + 3] = y; d[i + 4] = z; d[i + 5] = vx; d[i + 6] = vy; d[i + 7] = s0; d[i + 8] = s1; d[i + 9] = r; d[i + 10] = g; d[i + 11] = b; d[i + 12] = a; d[i + 13] = heat ? burn : -add; d[i + 18] = heat; d[i + 14] = drag; d[i + 15] = rise; d[i + 16] = R() * 6.28; d[i + 17] = spin || (R() - .5) * 1.2;
  }
  /** A hot fleck drawn as a streak along its path. g = gravity share, bounce off platforms. */
  spark(x, y, z, vx, vy, life, r, g, b, size = .012, grav = 1, drag = .6, stretch = .035) {
    const d = this.s; if (this.density < 1 && this.w.rnd() > this.density) return; let i = this.is * SP; this.is = (this.is + 1) % this.ns;
    d[i] = life; d[i + 1] = life; d[i + 2] = x; d[i + 3] = y; d[i + 4] = z; d[i + 5] = vx; d[i + 6] = vy; d[i + 7] = r; d[i + 8] = g; d[i + 9] = b; d[i + 10] = size; d[i + 11] = grav; d[i + 12] = stretch; d[i + 13] = drag;
  }
  step(dt) {
    const p = this.p, s = this.s, w = this.w, G = w.gravity;
    for (let k = 0, i = 0; k < this.np; k++, i += PF) if (p[i] > 0) { p[i] -= dt; const f = Math.exp(-p[i + 14] * dt); p[i + 5] *= f; p[i + 6] = p[i + 6] * f + p[i + 15] * dt; p[i + 2] += p[i + 5] * dt + w.wind * dt; p[i + 3] += p[i + 6] * dt; p[i + 16] += p[i + 17] * f * dt; }
    for (let k = 0, i = 0; k < this.ns; k++, i += SP) if (s[i] > 0) {
      s[i] -= dt; const grav = s[i + 11], f = Math.exp(-s[i + 13] * dt); s[i + 5] *= f; s[i + 6] = s[i + 6] * f + G * grav * dt;
      const x = s[i + 2] + s[i + 5] * dt, y = s[i + 3] + s[i + 6] * dt, hit = grav > .3 && s[i + 6] < 0 ? w.under(x, y, s[i + 3]) : -1;
      if (hit >= 0) { s[i + 6] *= -.4; s[i + 5] *= .7; s[i] *= .75; } else { s[i + 2] = x; s[i + 3] = y; }
    }
  }
  drawPuffs() {
    const p = this.p, q = this.q, amb = this.w.amb;
    for (let k = 0, i = 0; k < this.np; k++, i += PF) if (p[i] > 0) {
      const t = 1 - p[i] / p[i + 1], z = p[i + 7] + (p[i + 8] - p[i + 7]) * (1 - (1 - t) * (1 - t)), burn = p[i + 13], heat = burn > 0 ? p[i + 18] * Math.max(0, 1 - t * p[i + 1] / burn) : 0, add = burn < 0 ? -burn : 0;
      const a = p[i + 12] * Math.min(1, t * 14 + .25) * (1 - t) ** .8, e = add ? 1 : 0; q.put(K.puff, p[i + 2], p[i + 3], p[i + 4], z, z, p[i + 16], p[i + 9] * (e || amb[0]), p[i + 10] * (e || amb[1]), p[i + 11] * (e || amb[2]), a, heat, add, (k * .137) % 1);
    }
  }
  drawSparks() {
    const s = this.s, q = this.q;
    for (let k = 0, i = 0; k < this.ns; k++, i += SP) if (s[i] > 0) {
      const t = s[i] / s[i + 1], vx = s[i + 5], vy = s[i + 6], v = Math.hypot(vx, vy) || .001, h = s[i + 10], L = Math.max(h * 1.5, v * s[i + 12] * .5), a = Math.min(1, t * 2.5);
      q.put(K.streak, s[i + 2] - vx / v * L * .6, s[i + 3] - vy / v * L * .6, s[i + 4], L, h * (.5 + .5 * t), Math.atan2(vy, vx), s[i + 7], s[i + 8], s[i + 9], a, 0, 1, 0);
    }
  }
}
