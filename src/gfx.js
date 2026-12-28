// Renderer, surface shader, blood map and the fixed lights. Shared by the stills and the game.
import * as THREE from 'three';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { FullScreenQuad } from 'three/addons/postprocessing/Pass.js';
import { mergeGeometries, mergeVertices } from 'three/addons/utils/BufferGeometryUtils.js';

export const RECT = [-17, -5, 34, 20];  // world area the blood map covers: x, y, width, height
export const FRONT = 1.1;               // z of every platform's front face
export const V = (x, y, z = 0) => new THREE.Vector3(x, y, z);

let seed = 7;
export const setSeed = s => { seed = s; };
export const rnd = (a = 1, b) => {
  seed = (seed * 16807) % 2147483647;
  const r = seed / 2147483647;
  return b === undefined ? r * a : a + r * (b - a);
};

/** Random lattice for the noise functions. A texture read is far cheaper than eight hashes, and its mipmaps stop distant grime from shimmering. */
function noiseTex() {
  const N = 64, d = new Uint8Array(N ** 3); let s = 1234567;
  for (let i = 0; i < d.length; i++) { s = (s * 16807) % 2147483647; d[i] = s >> 8; }
  const t = new THREE.Data3DTexture(d, N, N, N);
  t.format = THREE.RedFormat; t.wrapS = t.wrapT = t.wrapR = THREE.RepeatWrapping; t.unpackAlignment = 1;
  t.magFilter = THREE.LinearFilter; t.minFilter = THREE.LinearMipmapNearestFilter; t.generateMipmaps = true; t.needsUpdate = true; return t;
}
/** Uniforms every surface reads. uPre: 0 normal, 1 no blood, 2 all blood, 3 where each pixel looks up its blood (for pre-drawn scenery). */
export const shared = {
  uSplat: { value: null }, uRect: { value: new THREE.Vector4(...RECT) }, uNoise: { value: noiseTex() }, uPre: { value: 0 }, uTime: { value: 0 }, uClean: { value: 0 }, // 1 = gore off: wounds show dark stuffing instead of flesh
  uFeet: { value: Array.from({ length: 8 }, () => new THREE.Vector4(0, -99, 0, 0)) }, // contact shadows: x, height of the floor, z, strength
  uRimC: { value: [new THREE.Color(0), new THREE.Color(0)] }, uRimD: { value: [new THREE.Vector3(), new THREE.Vector3()] }, // each map's two back lights, so bodies can catch them on their edges
};

export const NOISE = /* glsl */`
uniform mediump sampler3D uNoise;
float h31(vec3 p){p=fract(p*.1031);p+=dot(p,p.zyx+31.32);return fract((p.x+p.y)*p.z);}
float vn(vec3 p){vec3 i=floor(p),f=fract(p);f=f*f*(3.-2.*f);return texture(uNoise,(i+f+.5)/64.).r;}
float fbm(vec3 p){return vn(p)*.5+vn(p*2.1+3.)*.27+vn(p*4.3+7.)*.15+vn(p*9.1)*.08;}
vec3 bumpN(vec3 N,vec3 vp,float h){vec3 sx=dFdx(vp),sy=dFdy(vp),r1=cross(sy,N),r2=cross(N,sx);float d=dot(sx,r1);
  return normalize(abs(d)*N-sign(d)*(dFdx(h)*r1+dFdy(h)*r2));}
`;

export const PAT = { none: 0, tile: 1, plank: 2, panel: 3, brick: 4, corrugated: 5, windows: 6, bark: 7, fabric: 8, grate: 9, strata: 10 };

/** Adds grime, a surface pattern and blood to a standard material. No UVs or textures needed.
 * Scenery is baked in its rest position, so patterns and blood stay glued to it when its group moves. */
export function dress(mat, o = {}) {
  const u = {
    ...shared,
    uGore: { value: o.gore ?? 0 }, uSeed: { value: o.seed ?? 0 },
    uSize: { value: new THREE.Vector2(...(o.size ?? [1, 1])) },
    uGrime: { value: o.grime ?? .3 }, uAll: { value: o.all ? 1 : 0 }, uBump: { value: o.bump ?? 1 }, uSnow: { value: o.snow ?? 0 }, uWet: { value: o.wet ?? 0 },
    uScroll: { value: 0 }, uSway: { value: o.sway ?? 0 }, uHaze: { value: new THREE.Color(o.haze ?? 0) },
  };
  mat.userData.u = u;
  const pat = PAT[o.pattern ?? 'none'], body = !!o.body, chan = o.chan ?? 'r';
  mat.customProgramCacheKey = () => `dress${pat}${body}${chan}`;
  mat.onBeforeCompile = s => {
    Object.assign(s.uniforms, u);
    s.vertexShader = s.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vWP,vWN,vOP; uniform float uSway,uTime;')
      .replace('#include <begin_vertex>', `#include <begin_vertex>
        vOP=position; vec4 wp_=vec4(position,1.); vec3 wn_=objectNormal;
        #ifdef USE_INSTANCING
          transformed.x+=uSway*position.y*position.y*sin(uTime*1.2+instanceMatrix[3].x*.7);
          wp_=instanceMatrix*wp_; wn_=mat3(instanceMatrix)*wn_;
        #endif
        vWP=wp_.xyz; vWN=wn_;`);
    s.fragmentShader = s.fragmentShader
      .replace('#include <common>', `#include <common>
        #define PAT ${pat}
        #define FRONT_Z ${chan === 'r' ? (FRONT - .5).toFixed(2) : '-99.'}
        ${body ? '#define BODY' : ''}
        varying vec3 vWP,vWN,vOP; uniform vec4 uFeet[8]; uniform sampler2D uSplat; uniform vec4 uRect; uniform vec2 uSize;
        uniform vec3 uHaze; uniform float uGore,uSeed,uGrime,uSnow,uWet,uAll,uBump,uPre,uScroll; float bM=0.,thick=0.,hgt=0.,snowM=0.,wetM=0.,dry=0.; vec3 winE=vec3(0.); vec4 preO=vec4(0.);
        ${NOISE}`)
      .replace('#include <color_fragment>', `#include <color_fragment>
        {
        vec3 wn=normalize(vWN);
        #ifdef BODY
          vec3 P=vOP; float n=fbm(P*9.+uSeed); hgt=fbm(P*vec3(16.,7.,16.)+uSeed)*.018*uBump;
          diffuseColor.rgb*=mix(1.-uGrime,1.12,n);
          float t=mix(.95,.31,uGore); bM=smoothstep(t,t+.035,fbm(P*6.+uSeed*3.7)); hgt+=bM*.006;
        #else
          vec3 P=vWP; P.x+=uScroll; vec2 q=abs(wn.y)>.6?P.xz:(abs(wn.x)>.6?P.zy:P.xy);
          float n=fbm(P*1.3), fine=fbm(P*7.), side=step(abs(wn.y),.6);
          float alb=mix(1.-uGrime,1.+uGrime*.35,n)*mix(1.-uGrime*.4,1.+uGrime*.2,fine);
          alb*=mix(1.,.55+.6*vn(vec3(P.x*5.,P.y*.55,P.z*5.)),uGrime*side);
          hgt=fine*.012;
          #if PAT==1
            vec2 t=q/uSize,f=abs(fract(t)-.5); float g=smoothstep(.455,.485,max(f.x,f.y));
            alb*=(.86+.24*h31(vec3(floor(t),3.)))*(1.-${chan === 'g' ? '.28' : '.55'}*g); hgt-=g*${chan === 'g' ? '.018' : '.03'};
            alb*=1.-.45*step(.965,h31(vec3(floor(t),9.)));
          #elif PAT==2
            float r=floor(q.y/uSize.y); float off=h31(vec3(r,2.,1.))*9.; vec2 t=vec2(q.x/uSize.x+off,q.y/uSize.y); vec2 f=abs(fract(t)-.5);
            float g=max(smoothstep(.44,.49,f.y),smoothstep(.494,.499,f.x));
            float gr=vn(vec3(q.x*1.6+off,q.y*22.,r)); alb*=(.72+.4*h31(vec3(floor(t),5.)))*(.75+.4*gr)*(1.-.7*g); hgt+=gr*.012-g*.05;
          #elif PAT==3
            vec2 t=q/uSize,f=abs(fract(t)-.5); float g=smoothstep(.485,.495,max(f.x,f.y));
            vec2 rv=abs(abs(fract(t)-.5)-.44)*uSize; float riv=1.-smoothstep(.02,.032,length(rv));
            float rust=smoothstep(.56,.72,n*.7+fine*.4); alb*=(.9+.16*h31(vec3(floor(t),3.)))*(1.-.6*g);
            diffuseColor.rgb=mix(diffuseColor.rgb,vec3(.16,.075,.035),rust*uGrime); hgt+=riv*.03-g*.04;
          #elif PAT==4
            float r=floor(q.y/uSize.y); vec2 t=vec2(q.x/uSize.x+.5*mod(r,2.),q.y/uSize.y),f=abs(fract(t)-.5);
            float g=max(smoothstep(.45,.485,f.x),smoothstep(.4,.46,f.y)); alb*=(.7+.5*h31(vec3(floor(t),3.)))*(1.-.45*g); hgt-=g*.04;
          #elif PAT==5
            float c=abs(wn.y)>.6?.5:sin(q.x*6.2832/uSize.x)*.5+.5; c=smoothstep(.2,.8,c); hgt+=c*.09; alb*=.72+.36*c;
            float rust=smoothstep(.6,.78,n*.7+fine*.45); diffuseColor.rgb=mix(diffuseColor.rgb,vec3(.17,.07,.03),rust*uGrime);
          #elif PAT==6
            vec2 t=q/uSize,f=fract(t),c=floor(t),blur=fwidth(t); float id=h31(vec3(c,floor(P.z)+uSeed)), home=h31(vec3(floor(c.y/2.),floor(c.x/5.),uSeed+4.)); // people live next to each other: whole stretches lit or dark
            vec2 b=smoothstep(vec2(.5),vec2(.5)-max(blur,.04),abs(f-.5)+vec2(.2,.26)); float w=b.x*b.y*step(abs(wn.y),.5);
            winE=mix(vec3(1.,.56,.24),vec3(.45,.75,1.),step(.9,home))*w*step(.62,home)*step(.45,id)*(.08+.42*id*id); alb*=(1.-.4*w)*(.8+.3*step(.93,f.y));
            winE+=uHaze*exp(-max(0.,vWP.y+7.)*.17)*step(abs(wn.y),.5);
          #elif PAT==7
            float gr=vn(vec3(P.x*1.2,P.y*9.,P.z*9.)); alb*=.55+.7*gr; hgt+=gr*.06;
          #elif PAT==10
            float b=vn(vec3(P.y*2.3+n*1.6,3.,floor(P.z*.02))); alb*=.62+.62*b; hgt+=b*.25;
          #elif PAT==9
            vec2 t=fract(q/uSize); float g=step(.3,t.x)*step(.3,t.y)*(1.-side); alb*=1.-.85*g; hgt-=g*.02;
          #endif
          diffuseColor.rgb*=alb;
          if(uSnow>0.){ snowM=smoothstep(.35,.6,wn.y+(n-.5)*.9)*uSnow;
            diffuseColor.rgb=mix(diffuseColor.rgb,vec3(.86,.91,.97),snowM); hgt=mix(hgt,n*.12,snowM); }
          if(uWet>0.) wetM=uWet*smoothstep(.42,.6,vn(vec3(P.xz*.9,P.y*.4))*.65+fine*.35)*step(.6,wn.y);
          vec2 sp=vWP.xy+vec2(fine-.5,n*.5+fine*.5-.5)*vec2(.13,.1); if(wn.y>.6) sp.y+=(${FRONT.toFixed(2)}-vWP.z)*.8; else if(abs(wn.x)>.6) sp.x-=sign(wn.x)*(${FRONT.toFixed(2)}-vWP.z)*.45; // an end face carries on the stains of the front around the corner
          float reach=${chan === 'none' ? '0.' : `max(uAll,max(step(.6,wn.y),step(FRONT_Z,vWP.z)))`};
          vec4 sB=texture2D(uSplat,(sp-uRect.xy)/uRect.zw); float m=sB.${chan === 'g' ? 'g' : 'r'}*reach; dry=1.-smoothstep(.12,.8,sB.${chan === 'g' ? 'a' : 'b'}/max(sB.${chan === 'g' ? 'g' : 'r'},.02));
          if(uPre>.5){ m=uPre>1.5?reach:0.; dry=0.; }
          m+=(fine-.5)*.16*step(.02,m); bM=smoothstep(.34,.42,m); thick=smoothstep(.4,.95,m); hgt=mix(hgt,hgt*.2+n*.05+smoothstep(.3,.8,m)*mix(.05,.016,step(.6,wn.y)),bM);
          preO=vec4(sp,reach,${chan === 'g' ? '1.' : '0.'});
        #endif
        vec3 blood=mix(vec3(.27,.0,.003),vec3(.1,0.,.002),smoothstep(.3,.7,vn(vWP*3.)));
        #ifndef BODY
          blood=mix(vec3(.32,.001,.003),vec3(.11,0.,.001),thick)*(.75+.5*fine); blood=mix(blood,mix(vec3(.5,.012,.016),vec3(.17,0.,.003),thick),snowM); blood=mix(blood,mix(vec3(.2,.008,.007),vec3(.11,.004,.004),thick),dry);
        #endif
        diffuseColor.rgb=mix(diffuseColor.rgb,blood,bM*.97);
        #ifndef BODY
          if(wn.y>.6) for(int i=0;i<8;i++){ vec4 f=uFeet[i]; if(abs(vWP.y-f.y)<.3){ vec2 e=(vWP.xz-f.xz)*vec2(3.1,3.6); diffuseColor.rgb*=1.-f.w*exp(-dot(e,e)); } }
        #endif
        }`)
      .replace('#include <roughnessmap_fragment>', `#include <roughnessmap_fragment>
        roughnessFactor=mix(roughnessFactor,.95,snowM); roughnessFactor=mix(roughnessFactor,.05,wetM); roughnessFactor=mix(roughnessFactor,mix(.26,.1,thick)+.5*dry,bM);`)
      .replace('#include <metalnessmap_fragment>', '#include <metalnessmap_fragment>\nmetalnessFactor*=(1.-bM)*(1.-snowM);')
      .replace('#include <normal_fragment_maps>', '#include <normal_fragment_maps>\nnormal=bumpN(normal,-vViewPosition,hgt*(1.-wetM));')
      .replace('#include <lights_physical_fragment>', `#include <lights_physical_fragment>
        material.specularColorBlended*=mix(1.,nonPerturbedNormal.y>.6?.15:.5,bM); material.specularF90*=mix(1.,nonPerturbedNormal.y>.6?.008:.08,bM); // seen this flat, a pool would mirror the lit back wall as one grey sheet`)
      .replace('#include <lights_fragment_end>', `#include <lights_fragment_end>
        reflectedLight.indirectSpecular*=1.-bM*(nonPerturbedNormal.y>.6?.92:.5); // lamps may glint in blood, the pale room may not wash it out${pat === PAT.windows ? '\nreflectedLight.directDiffuse*=.12; reflectedLight.directSpecular*=0.;' : ''}`) // the back lights are for the fighters, not for a city miles away
      .replace('#include <emissivemap_fragment>', '#include <emissivemap_fragment>\ntotalEmissiveRadiance+=winE; totalEmissiveRadiance+=vec3(.022,0.,0.)*bM*(1.-dry);')
      // the lookup is stored relative to where this pixel's ray meets the play plane, which keeps it exact in 16-bit floats
      .replace('#include <dithering_fragment>', `#include <dithering_fragment>
        if(uPre>2.5){ vec3 r=vWP-cameraPosition; vec2 hit=cameraPosition.xy-r.xy*cameraPosition.z/r.z; gl_FragColor=vec4(preO.xy-hit,preO.z*(preO.w+1.),1.); }`);
  };
  return mat;
}

export const std = (color, rough = .7, metal = 0, o = {}) =>
  dress(new THREE.MeshStandardMaterial({ color, roughness: rough, metalness: metal }), o);
export const glow = (color, k = 3) => new THREE.MeshBasicMaterial({ color: new THREE.Color(color).multiplyScalar(k) });

export const bloodMat = new THREE.MeshPhysicalMaterial({
  color: 0x8a0006, roughness: .2, clearcoat: .55, clearcoatRoughness: .12, emissive: 0x220001, envMapIntensity: .7 });
/** Liquid is never a perfect ball: every drop bulges and wobbles in its own way. */
bloodMat.onBeforeCompile = s => {
  s.uniforms.uTime = shared.uTime;
  s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nuniform float uTime;').replace('#include <begin_vertex>', `#include <begin_vertex>
    #ifdef USE_INSTANCING
      float id=float(gl_InstanceID); vec3 w=position*vec3(2.1,1.7,2.3)+vec3(id*1.7,uTime*3.+id*.9,id*2.3); transformed*=1.+.3*sin(w.x+w.y)*sin(w.y*1.3+w.z)+.14*sin(w.z*2.1+w.x);
    #endif`);
};
export const meatMat = new THREE.MeshPhysicalMaterial({
  color: 0x7d0a10, roughness: .32, clearcoat: .5, clearcoatRoughness: .25, emissive: 0x180001, envMapIntensity: .8 });
export const fatMat = new THREE.MeshStandardMaterial({ color: 0xe0917c, roughness: .4 });
export const boneMat = new THREE.MeshStandardMaterial({ color: 0xf1e6cc, vertexColors: true, roughness: .45, emissive: 0x15120c });

const BANDS = 40, DRY = 22; // seconds until a fresh pool is dark and dull
/** Persistent blood. Red channel = platforms and props, green channel = back wall. Stamps add up, the shader thresholds them.
 * Give world coordinates everywhere: stamps that land on moving scenery are carried back to its rest position by themselves. */
export class BloodMap {
  constructor(renderer) {
    this.r = renderer; this.plats = []; this.movers = []; this.n = 0; const N = this.max = 3000;
    this.rt = new THREE.WebGLRenderTarget(4096, 2400, { depthBuffer: false, format: THREE.RGBAFormat, generateMipmaps: false });
    shared.uSplat.value = this.rt.texture;
    this.cam = new THREE.OrthographicCamera(RECT[0], RECT[0] + RECT[2], RECT[1] + RECT[3], RECT[1], -1, 1);
    const geo = new THREE.InstancedBufferGeometry(); geo.setAttribute('position', new THREE.Float32BufferAttribute([-1, -1, 0, 1, -1, 0, 1, 1, 0, -1, 1, 0], 3)); geo.setIndex([0, 1, 2, 0, 2, 3]);
    this.a = new THREE.InstancedBufferAttribute(new Float32Array(N * 4), 4); this.b = new THREE.InstancedBufferAttribute(new Float32Array(N * 3), 3);
    for (const x of [this.a, this.b]) x.setUsage(THREE.DynamicDrawUsage); geo.setAttribute('aA', this.a); geo.setAttribute('aB', this.b);
    this.mesh = new THREE.Mesh(geo, new THREE.ShaderMaterial({
      depthTest: false, depthWrite: false, transparent: true,
      blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneFactor,
      vertexShader: 'attribute vec4 aA;attribute vec3 aB;varying vec2 vC,vU;void main(){vC=aB.z>0.?vec2(aB.z,0.):vec2(0.,-aB.z);vU=position.xy;vec2 p=position.xy*aA.zw;float c=cos(aB.x),s=sin(aB.x);gl_Position=projectionMatrix*viewMatrix*vec4(aA.xy+vec2(c*p.x-s*p.y,s*p.x+c*p.y),0.,1.);}',
      fragmentShader: 'varying vec2 vC,vU;void main(){float d=1.-length(vU);if(d<=0.)discard;gl_FragColor=vec4(vC,vC)*d;}',
    }));
    // drying: a narrow band of the map a frame loses a little freshness, so the whole map ages over DRY seconds at almost no cost
    this.band = new THREE.Mesh(new THREE.PlaneGeometry(RECT[2], RECT[3]), new THREE.ShaderMaterial({ depthTest: false, depthWrite: false, transparent: true, blending: THREE.CustomBlending, blendEquation: THREE.ReverseSubtractEquation, blendSrc: THREE.OneFactor, blendDst: THREE.OneFactor,
      uniforms: { s: { value: BANDS / 60 / DRY } }, vertexShader: 'void main(){gl_Position=vec4(sign(position.xy),0.,1.);}', fragmentShader: 'uniform float s;void main(){gl_FragColor=vec4(0.,0.,s,s);}' }));
    this.band.frustumCulled = false; this.air = new THREE.Scene(); this.air.add(this.band); this.at = 0; this.due = 0;
    this.mesh.frustumCulled = false; this.scene = new THREE.Scene(); this.scene.add(this.mesh); this.clear();
  }
  clear() { this.r.setRenderTarget(this.rt); this.r.setClearColor(0, 0); this.r.clear(); this.r.setRenderTarget(null); this.n = 0; }
  dry(dt) { for (this.due = Math.min(4, this.due + dt * 60); this.due >= 1; this.due--) { const h = this.rt.height / BANDS; this.rt.scissor.set(0, this.at * h, this.rt.width, h); this.rt.scissorTest = true; this.draw(this.air); this.rt.scissorTest = false; this.at = (this.at + 1) % BANDS; } }
  draw(scene) { const r = this.r, ac = r.autoClear, su = r.shadowMap.autoUpdate; r.autoClear = r.shadowMap.autoUpdate = false; r.setRenderTarget(this.rt); r.render(scene, this.cam); r.setRenderTarget(null); r.autoClear = ac; r.shadowMap.autoUpdate = su; }
  /** World position to the rest position of whatever moving scenery is there. */
  rest(x, y) { for (const m of this.movers) { const p = m.rest(x, y); if (p) return p; } return [x, y]; }
  stamp(x, y, rx, ry = rx, rot = 0, wall = false, k = 1) { if (!wall) [x, y] = this.rest(x, y); this.put(x, y, rx, ry, rot, wall, k); }
  put(x, y, rx, ry = rx, rot = 0, wall = false, k = 1) {
    if (this.n >= this.max) this.flush();
    const i = this.n++, a = this.a.array, b = this.b.array;
    a[i * 4] = x; a[i * 4 + 1] = y; a[i * 4 + 2] = rx; a[i * 4 + 3] = ry; b[i * 3] = rot; b[i * 3 + 2] = wall ? -k : k;
  }
  flush() {
    if (!this.n) return;
    this.mesh.geometry.instanceCount = this.n;
    for (const x of [this.a, this.b]) { x.clearUpdateRanges(); x.addUpdateRange(0, this.n * x.itemSize); x.needsUpdate = true; }
    this.draw(this.scene); this.n = 0;
  }
  /** Puddle on a platform top at height y, running over the front edge as drips. */
  pool(x, y, r, drips = 4) {
    [x, y] = this.rest(x, y);
    const p = this.plats.find(([a, t, w]) => Math.abs(t - y) < .06 && Math.abs(a - x) < w / 2), max = p ? p[3] * .62 : 1.1; // drips end on the platform
    for (let i = 0; i < 9; i++) this.put(x + rnd(-r, r) * .8, y + rnd(.35, 1.35), r * rnd(.35, .8), rnd(.22, .5));
    for (let i = 0; i < drips; i++) {
      const dx = x + rnd(-r, r) * .85, L = Math.min(rnd(.25, 1.1), max * rnd(.45, 1)), w = rnd(.045, .1);
      this.put(dx, y + .12, w * 2.4, .3);
      this.put(dx, y - L * .45, w, L, 0, false, 1.5); this.put(dx, y - L * 1.05, w * 1.3, w * 1.7, 0, false, 1.4);
    }
    for (let i = 0; i < 14; i++) this.put(x + rnd(-r, r) * 2.2, y + rnd(.05, 1.5), rnd(.03, .1), rnd(.03, .07));
  }
  smear(x0, x1, y) {
    for (let x = x0, s = Math.sign(x1 - x0) * .12; (x1 - x) * s > 0; x += s) this.stamp(x, y + .8 + Math.sin(x * 3) * .1, .24, rnd(.16, .3), rnd(-.2, .2), false, 1);
  }
  /** Directional spray on the back wall. */
  wall(x, y, a, len = 3, n = 90, spread = .38) {
    for (let i = 0; i < 7; i++) this.put(x + rnd(-.35, .35) + Math.cos(a) * .4, y + rnd(-.3, .3) + Math.sin(a) * .4, rnd(.25, .55), rnd(.22, .45), rnd(3), true, .8);
    for (let i = 0; i < n; i++) {
      const t = Math.pow(rnd(), .7), b = a + rnd(-spread, spread) * (.4 + t), r = .13 * (1.1 - t) * rnd(.4, 1.3) + .018;
      this.put(x + Math.cos(b) * len * t, y + Math.sin(b) * len * t - t * t * .5, r * rnd(1.2, 3.4), r, b - t * .3, true, 1.4);
    }
    for (let i = 0; i < 7; i++) { const dx = x + rnd(-.6, .6) + Math.cos(a) * rnd(1.4), L = rnd(.4, 1.5); this.put(dx, y - L * .6, .055, L, 0, true, 1.4); this.put(dx, y - L * 1.35, .07, .1, 0, true, 1.3); }
  }
}

/** Airborne blood, meat and bone. The game updates the same instanced meshes every frame. */
export class Gore {
  constructor(scene) { this.scene = scene; this.drops = []; this.bits = []; this.bones = []; }
  /** Liquid spray: tapering ligaments that end in a bead, plus a mist of fine drops. */
  spurt(x, y, z, a, speed, { n = 120, spread = .35, t = .7, size = .06, g = -9 } = {}) {
    const put = (b, s, tt, vz, r, along) => { const vx = Math.cos(b) * s, vy = Math.sin(b) * s; this.drops.push([x + vx * tt, y + vy * tt + g * tt * tt / 2, z + vz * tt, along ? Math.cos(b) * 7 : vx, along ? Math.sin(b) * 7 : vy + g * tt, r]); };
    for (let j = 0; j < n / 5; j++) {
      const tt = Math.pow(rnd(), .8) * t, b = a + rnd(-1, 1) * rnd(.3, 1) * spread, s0 = rnd(.35, .85), len = rnd(.08, .3), vz = rnd(-1, 1) * speed * spread * .3, r = size * rnd(.3, .85) * (1.2 - .6 * tt / t), w = rnd(6), m = 26;
      for (let i = 0; i < m; i++) { const u = i / (m - 1); put(b + Math.sin(u * 4 + w) * .016, speed * (s0 + len * u), tt, vz, r * (.28 + .5 * Math.sin(u * 3.1) ** 2 + (u > .9 ? .4 : 0)), true); }
    }
    for (let i = 0; i < n * 1.3; i++) put(a + rnd(-1, 1) * rnd() * spread * 1.35, speed * rnd(.4, 1.15), Math.pow(rnd(), .8) * t, rnd(-1, 1) * speed * spread * .4, size * (.1 + .4 * rnd() ** 3));
    for (let i = 0; i < 26; i++) put(a + Math.sin(i * .7) * .07, speed * .8, i / 26 * t * .4, 0, size * 1.05 * (1 - i / 34), true); // unbroken core at the wound
  }
  chunks(x, y, r, n = 10, bone = 3) {
    for (let i = 0; i < n; i++) { const a = rnd(6.28), d = r * Math.sqrt(rnd()); this.bits.push([x + Math.cos(a) * d, y + Math.sin(a) * d, rnd(-.5, .7), rnd(.035, .12)]); }
    for (let i = 0; i < bone; i++) { const a = rnd(6.28), d = r * rnd(.4, 1); this.bones.push([x + Math.cos(a) * d, y + Math.sin(a) * d, rnd(-.3, .7), rnd(.7, 1.2)]); }
  }
  build() {
    const d = new THREE.Object3D(), up = V(0, 1), v = V(0, 0);
    const inst = (geo, mat, list, f) => {
      if (!list.length) return;
      const m = new THREE.InstancedMesh(geo, mat, list.length); m.castShadow = true; m.frustumCulled = false;
      list.forEach((p, i) => { d.scale.set(1, 1, 1); d.rotation.set(0, 0, 0); f(p); d.updateMatrix(); m.setMatrixAt(i, d.matrix); });
      this.scene.add(m);
    };
    inst(new THREE.IcosahedronGeometry(1, 3), bloodMat, this.drops, ([x, y, z, vx, vy, r]) => {
      const s = Math.hypot(vx, vy); d.position.set(x, y, z); v.set(vx, vy, 0).normalize(); d.quaternion.setFromUnitVectors(up, v);
      const k = 1 + Math.min(s * .16, 2.2); d.scale.set(r / Math.sqrt(k), r * k, r / Math.sqrt(k));
    });
    inst(lumpy(1, .35, 5), meatMat, this.bits, ([x, y, z, r]) => { d.position.set(x, y, z); d.rotation.set(rnd(6), rnd(6), rnd(6)); d.scale.set(r * rnd(.7, 1.5), r, r * rnd(.7, 1.1)); });
    inst(boneGeo(), boneMat, this.bones, ([x, y, z, k]) => { d.position.set(x, y, z); d.rotation.set(rnd(6), rnd(6), rnd(6)); d.scale.setScalar(k); });
  }
}

/** Light silhouette line around a model. Pushed back in depth so only the outer edge shows, never lines inside the body. */
export function outline(group, color, width = .026) {
  const mat = new THREE.ShaderMaterial({ side: THREE.BackSide, uniforms: { c: { value: new THREE.Color(color) }, w: { value: width } },
    vertexShader: 'uniform float w;void main(){vec4 m=modelViewMatrix*vec4(position,1.);m.xyz+=normalize(normalMatrix*normal)*w;gl_Position=projectionMatrix*m;m.z-=.9;vec4 b=projectionMatrix*m;gl_Position.z=b.z/b.w*gl_Position.w;}',
    fragmentShader: 'uniform vec3 c;void main(){gl_FragColor=vec4(c,1.);}' }), list = [];
  group.traverse(o => { if (o.isMesh && o.castShadow) list.push(o); });
  return list.map(o => { const h = new THREE.Mesh(o.geometry, mat); h.isOutline = true; o.add(h); return h; });
}

export function lumpy(r, k, detail = 3) {
  let g = new THREE.IcosahedronGeometry(r, detail); g.deleteAttribute('normal'); g.deleteAttribute('uv'); g = mergeVertices(g, r * 1e-3); const p = g.attributes.position, v = V(0, 0);
  for (let i = 0; i < p.count; i++) {
    v.fromBufferAttribute(p, i);
    const n = Math.sin(v.x * 5 / r + 1) * Math.sin(v.y * 4 / r + 2) * Math.sin(v.z * 6 / r) * .6 + Math.sin(v.x * 11 / r + v.y * 9 / r) * .25;
    v.multiplyScalar(1 + n * k); p.setXYZ(i, v.x, v.y, v.z);
  }
  g.computeVertexNormals(); return g;
}
export const lathe = (pts, seg = 22) => new THREE.LatheGeometry(pts.map(p => new THREE.Vector2(...p)), seg);
/** Same, but the profile is run through a spline. For anything soft: limbs, torsos, masks. */
export const softLathe = (pts, seg = 26) => lathe(new THREE.SplineCurve(pts.map(p => new THREE.Vector2(...p))).getPoints(36).map(p => [Math.max(p.x, 0), p.y]), seg);
/** Snapped bone: a knuckle at one end, the other end broken off and red. */
export const boneGeo = () => {
  const g = lathe([[0, -.13], [.032, -.122], [.04, -.095], [.022, -.06], [.019, 0], [.023, .06], [.02, .075], [.006, .06]], 9), p = g.attributes.position;
  for (let i = 0; i < p.count; i++) if (p.getY(i) > .055) { const a = Math.atan2(p.getZ(i), p.getX(i)); p.setY(i, p.getY(i) + .035 * Math.sin(a * 3 + 1) + .03 * Math.sin(a) - .02); } else if (p.getY(i) < -.11) p.setX(i, p.getX(i) * 1.3);
  g.computeVertexNormals(); return bloodyTip(g, .02, .06);
};
/** Colours for boneMat: ivory below y0, blood above y1. */
export const bloodyTip = (g, y0, y1) => { const p = g.attributes.position, c = new Float32Array(p.count * 3); for (let i = 0; i < p.count; i++) { const k = THREE.MathUtils.smoothstep(p.getY(i), y0, y1); c.set([1 - .62 * k, 1 - .96 * k, 1 - .95 * k], i * 3); } g.setAttribute('color', new THREE.BufferAttribute(c, 3)); return g; };

export function canvasTex(w, h, draw) {
  const c = document.createElement('canvas'); c.width = w; c.height = h; draw(c.getContext('2d'), w, h);
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 8; return t;
}
const radial = stops => canvasTex(256, 256, (g) => {
  const r = g.createRadialGradient(128, 128, 0, 128, 128, 128); stops.forEach(([o, c]) => r.addColorStop(o, c)); g.fillStyle = r; g.fillRect(0, 0, 256, 256);
});
let _soft, _smoke, _flash, _beam;
export function sprite(kind, x, y, z, s, color = 0xffffff, k = 1, op = 1) {
  _soft ??= radial([[0, 'rgba(255,255,255,1)'], [.25, 'rgba(255,255,255,.45)'], [1, 'rgba(255,255,255,0)']]);
  _smoke ??= canvasTex(256, 256, g => {
    for (let i = 0; i < 60; i++) { const a = rnd(6.28), d = rnd(70), r = rnd(20, 58), X = 128 + Math.cos(a) * d, Y = 128 + Math.sin(a) * d, q = g.createRadialGradient(X, Y, 0, X, Y, r); q.addColorStop(0, 'rgba(255,255,255,.14)'); q.addColorStop(1, 'rgba(255,255,255,0)'); g.fillStyle = q; g.fillRect(0, 0, 256, 256); }
  });
  _flash ??= canvasTex(256, 256, g => {
    g.translate(128, 128);
    for (let i = 0; i < 9; i++) { g.save(); g.rotate(i / 9 * 6.28 + rnd(.3)); const L = rnd(60, 126), q = g.createLinearGradient(0, 0, L, 0); q.addColorStop(0, '#fff'); q.addColorStop(.4, 'rgba(255,220,130,.9)'); q.addColorStop(1, 'rgba(255,140,30,0)'); g.fillStyle = q; g.beginPath(); g.moveTo(0, -11); g.lineTo(L, 0); g.lineTo(0, 11); g.fill(); g.restore(); }
  });
  const m = new THREE.Sprite(new THREE.SpriteMaterial({
    map: { soft: _soft, smoke: _smoke, flash: _flash }[kind], color: new THREE.Color(color).multiplyScalar(k), opacity: op, transparent: true, depthWrite: false,
    blending: kind === 'smoke' ? THREE.NormalBlending : THREE.AdditiveBlending, rotation: rnd(6.28), fog: false }));
  m.position.set(x, y, z); m.scale.setScalar(s); return m;
}
/** Vertical light shaft that marks where a drop will land. */
export function beam(x, y0, y1, w, color, op = .5, z = 0) {
  _beam ??= canvasTex(128, 256, (g, W, H) => {
    const a = g.createLinearGradient(0, 0, W, 0); a.addColorStop(0, 'rgba(255,255,255,0)'); a.addColorStop(.5, 'rgba(255,255,255,1)'); a.addColorStop(1, 'rgba(255,255,255,0)');
    g.fillStyle = a; g.fillRect(0, 0, W, H); g.globalCompositeOperation = 'destination-in';
    const b = g.createLinearGradient(0, 0, 0, H); b.addColorStop(0, 'rgba(0,0,0,.15)'); b.addColorStop(1, 'rgba(0,0,0,1)'); g.fillStyle = b; g.fillRect(0, 0, W, H);
  });
  const m = new THREE.Mesh(new THREE.PlaneGeometry(w, y1 - y0), new THREE.MeshBasicMaterial({ map: _beam, color, opacity: op, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, fog: false }));
  m.position.set(x, (y0 + y1) / 2, z); return m;
}

/** Small lit room used only for reflections, so blood and metal pick up each map's own light colours. */
export function makeEnv(renderer, { top = 0x8899aa, bottom = 0x111111, panels = [] }) {
  const s = new THREE.Scene(), a = new THREE.Color(top), b = new THREE.Color(bottom);
  s.add(new THREE.Mesh(new THREE.SphereGeometry(20, 24, 16), new THREE.ShaderMaterial({
    side: THREE.BackSide, uniforms: { a: { value: a }, b: { value: b } },
    vertexShader: 'varying float h;void main(){h=normalize(position).y;gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}',
    fragmentShader: 'varying float h;uniform vec3 a,b;void main(){gl_FragColor=vec4(mix(b,a,smoothstep(-.5,.8,h)),1.);}' })));
  for (const [x, y, z, w, h, c, k] of panels) {
    const m = new THREE.Mesh(new THREE.PlaneGeometry(w, h), new THREE.MeshBasicMaterial({ color: new THREE.Color(c).multiplyScalar(k), side: THREE.DoubleSide }));
    m.position.set(x, y, z); m.lookAt(0, 0, 0); s.add(m);
  }
  const p = new THREE.PMREMGenerator(renderer), t = p.fromScene(s, .02).texture; p.dispose(); return t;
}

/** Joins the meshes under `root` into one per material, in root space. Fewer draws, same picture. */
export function bake(root) {
  root.updateMatrixWorld(true); const inv = root.matrixWorld.clone().invert(), sets = new Map(), kept = [], out = new THREE.Group();
  root.traverse(o => {
    if (o.isSprite || o.isInstancedMesh || o.userData.loose) { inv.clone().multiply(o.matrixWorld).decompose(o.position, o.quaternion, o.scale); kept.push(o); return; }
    if (!o.isMesh) return;
    const m = inv.clone().multiply(o.matrixWorld), z = Math.round(m.elements[14] / 3), key = `${o.material.uuid}${o.castShadow}${o.receiveShadow}${z}`; // sorted by depth in slices of 3
    if (!sets.has(key)) sets.set(key, { o, z, g: [] }); sets.get(key).g.push(flat(o.geometry, m, !!o.material.map));
  });
  for (const { o, z, g } of sets.values()) { const m = new THREE.Mesh(g.length > 1 ? mergeGeometries(g) : g[0], o.material); m.castShadow = o.castShadow; m.receiveShadow = o.receiveShadow; if (!o.material.transparent) m.renderOrder = -z; out.add(m); }
  for (const o of kept) out.add(o);
  return out;
}
function flat(geo, m, uv) {
  const g = new THREE.BufferGeometry(); for (const k of uv ? ['position', 'normal', 'uv'] : ['position', 'normal']) { const a = geo.attributes[k]; g.setAttribute(k, new THREE.BufferAttribute(new Float32Array(a.array), a.itemSize)); }
  const n = geo.attributes.position.count; g.setIndex(geo.index ? [...geo.index.array] : [...Array(n).keys()]); return g.applyMatrix4(m);
}

// Bloom, tone curve, edge smoothing, grade, vignette and grain in one full-screen pass.
const Final = () => new THREE.RawShaderMaterial({
  uniforms: { tDiffuse: { value: null }, tBloom: { value: null }, bloomK: { value: 1 }, toneMappingExposure: { value: 1 }, px: { value: new THREE.Vector2() }, seed: { value: 0 }, aa: { value: 1 },
    vig: { value: .85 }, sat: { value: 1.12 }, con: { value: 1.08 }, lift: { value: new THREE.Color(0) }, grain: { value: .035 }, ca: { value: .0007 }, dim: { value: 0 } },
  depthTest: false, depthWrite: false,
  vertexShader: 'precision highp float;attribute vec3 position;attribute vec2 uv;varying vec2 u;void main(){u=uv;gl_Position=vec4(position.xy,0.,1.);}',
  fragmentShader: /* glsl */`precision highp float;varying vec2 u;uniform sampler2D tDiffuse,tBloom;uniform vec2 px;uniform float vig,sat,con,grain,ca,seed,bloomK,aa,dim;uniform vec3 lift;
    #include <tonemapping_pars_fragment>
    #include <colorspace_pars_fragment>
    float h(vec2 p){vec3 q=fract(vec3(p.xyx)*.1031);q+=dot(q,q.yzx+33.33);return fract((q.x+q.y)*q.z);}
    float L(vec3 c){return dot(c,vec3(.3,.59,.11));}
    vec3 at(vec2 p){vec3 c=texture2D(tDiffuse,p).rgb;if(bloomK>0.)c+=texture2D(tBloom,p).rgb*bloomK;return sRGBTransferOETF(vec4(ACESFilmicToneMapping(c),1.)).rgb;}
    void main(){
      vec2 d=u-.5;float r=dot(d,d);vec3 c=at(u),m=c;
      if(aa>0.){
        float M=L(c),a=L(at(u+vec2(-px.x,-px.y))),b=L(at(u+vec2(px.x,-px.y))),e=L(at(u+vec2(-px.x,px.y))),f=L(at(u+px)),lo=min(M,min(min(a,b),min(e,f))),hi=max(M,max(max(a,b),max(e,f)));
        if(hi-lo>max(.04,hi*.09)){
          vec2 g=vec2(-((a+b)-(e+f)),(a+e)-(b+f));g=clamp(g/(min(abs(g.x),abs(g.y))+max((a+b+e+f)*.03125,.0078)),-8.,8.)*px;
          vec3 A=.5*(at(u-g/6.)+at(u+g/6.)),B=A*.5+.25*(at(u-g*.5)+at(u+g*.5));float l=L(B);c=(l<lo||l>hi)?A:B;
        }
      }
      vec2 o=d*r*ca*8.;c.r+=at(u+o).r-m.r;c.b+=at(u-o).b-m.b;
      float l=dot(c,vec3(.25,.65,.1));c=mix(vec3(l),c,sat);c=(c-.5)*con+.5;c+=lift*(1.-l)*(1.-l);c*=(1.-r*vig)*(1.-dim);
      c+=(h(gl_FragCoord.xy+seed)-.5)*grain;gl_FragColor=vec4(c,1.);}` });

export const QUALITY = { // px = most pixels drawn per frame
  low: { px: 1280 * 720, shadow: 1024, bloom: false, samples: 0, predraw: true, particles: .4, line: .04 },
  medium: { px: 1920 * 1080, shadow: 1024, bloom: true, samples: 0, particles: .75, line: .032 },
  high: { px: 2560 * 1600, over: 1.5, shadow: 2048, bloom: true, samples: 0, particles: 1, line: .026 }, // over = on a small screen draw more pixels than it has, which smooths wires and chains
  still: { px: 1e9, shadow: 4096, bloom: true, samples: 4, particles: 1 },
};
const POINTS = 3, FLASHES = 4; // the same in every map: a different count would recompile every material

export class Stage {
  constructor(canvas, w, h, dpr = 2, quality = 'still') {
    const r = this.renderer = new THREE.WebGLRenderer({ canvas, antialias: false, powerPreference: 'high-performance', preserveDrawingBuffer: quality === 'still' });
    r.shadowMap.enabled = true; r.shadowMap.type = THREE.PCFShadowMap; r.toneMapping = THREE.ACESFilmicToneMapping; r.info.autoReset = false;
    r.setOpaqueSort((a, b) => a.renderOrder - b.renderOrder || a.z - b.z); // near things first, so hidden pixels are never shaded
    this.scene = new THREE.Scene(); this.scene.fog = new THREE.Fog(0, 900, 1000); this.scene.background = new THREE.Color(0); this.camera = new THREE.PerspectiveCamera(24, w / h, 1, 400);
    this.blood = new BloodMap(r); this.gore = new Gore(this.scene);
    this.rt = new THREE.WebGLRenderTarget(4, 4, { type: THREE.HalfFloatType, resolveDepthBuffer: false });
    this.bloom = new UnrealBloomPass(new THREE.Vector2(4, 4), .32, .6, 1.5); this.bloom.renderToScreen = false; this.bloom.blendMaterial.visible = false; // the last pass adds it instead
    this.grade = Final(); this.quad = new FullScreenQuad(this.grade);
    this.time = 0; this.trauma = 0; this.flashK = 1; this.quality = quality; this.tick = [];
    this.lightPool(); this.setQuality(quality, w, h, dpr);
  }
  lightPool() {
    const s = this.scene, dir = () => { const l = new THREE.DirectionalLight(0, 0); s.add(l, l.target); return l; }, pt = () => { const l = new THREE.PointLight(0, 0, 10, 1.7); s.add(l); return l; };
    const l = this.lights = { hemi: new THREE.HemisphereLight(0, 0, 0), sun: dir(), rims: [dir(), dir()], points: Array.from({ length: POINTS }, pt), flashes: Array.from({ length: FLASHES }, pt) }; s.add(l.hemi);
    l.sun.castShadow = true; Object.assign(l.sun.shadow, { bias: -.0006, normalBias: .03, radius: 4 });
    for (const f of l.flashes) f.userData = { k: 0, t: 0, T: 1 };
  }
  /** Everything about a map that is not geometry: fog, light, reflections, colour grade. */
  look(m) {
    const { hemi, sun, rims, points } = this.lights, set = (l, [c, k, x, y, z]) => { l.color.set(c); l.intensity = k; l.position.set(x, y, z); }, off = [0, 0, 0, 0, 5];
    this.scene.fog.color.set(m.fog[0]); this.scene.background.set(m.fog[0]); this.scene.fog.near = m.fog[1]; this.scene.fog.far = m.fog[2]; this.scene.environment = m.env; this.scene.environmentIntensity = m.envK; this.bloom.strength = m.bloom ?? .32; this.renderer.toneMappingExposure = m.exposure;
    for (const [k, v] of Object.entries(m.grade)) { const u = this.grade.uniforms[k]; u.value.isColor ? u.value.set(v) : u.value = v; }
    hemi.color.set(m.hemi[0]); hemi.groundColor.set(m.hemi[1]); hemi.intensity = m.hemi[2]; set(sun, m.sun); const S = m.sun[5] ?? 14;
    Object.assign(sun.shadow.camera, { left: -S, right: S, top: S, bottom: -S, near: 1, far: 70 }); sun.shadow.camera.updateProjectionMatrix();
    rims.forEach((l, i) => { const [c, k, x, y, z] = m.rims[i] ?? off; set(l, [c, k, x, y, z]); shared.uRimC.value[i].set(c).multiplyScalar(k * (m.edge ?? .5)); shared.uRimD.value[i].set(x, y, z * .35).normalize(); }); points.forEach((l, i) => { set(l, m.points[i] ?? off); l.distance = m.points[i]?.[5] ?? 12; l.userData.k = l.intensity; });
    for (const f of this.lights.flashes) f.userData.t = f.intensity = 0;
  }
  /** Short light from the fixed pool. The weakest running flash makes room. o: { z, range, id } where a repeated id renews the same light. */
  flash(x, y, color = 0xffc26a, strength = 9, seconds = .08, { z = .9, range = 5 + strength * .1, id } = {}) {
    const P = this.lights.flashes, l = P.find(f => id !== undefined && f.userData.id === id && f.userData.t > 0) ?? P.reduce((a, b) => b.intensity < a.intensity ? b : a);
    if (l.userData.id !== id && l.intensity > strength) return;
    l.position.set(x, y, z); l.color.set(color); l.distance = range; l.userData = { k: strength * this.flashK, t: seconds, T: seconds, id }; l.intensity = l.userData.k;
  }
  /** 0..1, adds up and fades by itself. A pistol is about .06, a rocket .7. */
  shake(amount) { this.trauma = Math.min(1, this.trauma + amount); }
  update(dt) {
    this.time += dt; shared.uTime.value = this.time; this.blood.dry(dt); this.trauma = Math.max(0, this.trauma - dt * 1.5);
    for (const f of this.lights.flashes) { const u = f.userData; if (u.t > 0) { u.t -= dt; f.intensity = u.t > 0 ? u.k * (u.t / u.T) : 0; } }
  }
  setQuality(name, w = this.w, h = this.h, dpr = this.dpr) {
    const q = QUALITY[name]; this.quality = name; this.q = q; Object.assign(this, { w, h, dpr });
    const k = Math.min(Math.max(dpr, q.over ?? 0), Math.sqrt(q.px / (w * h))), W = Math.max(2, Math.round(w * k)), H = Math.max(2, Math.round(h * k)), sh = this.lights.sun.shadow;
    this.renderer.setPixelRatio(1); this.renderer.setSize(W, H, false); if (this.rt.samples !== q.samples) { this.rt.dispose(); this.rt.samples = q.samples; }
    this.rt.setSize(W, H); this.bloom.setSize(W, H); this.grade.uniforms.px.value.set(1 / W, 1 / H); this.grade.uniforms.aa.value = q.samples ? 0 : 1;
    if (sh.mapSize.x !== q.shadow) { sh.mapSize.set(q.shadow, q.shadow); sh.map?.dispose(); sh.map = null; }
    this.camera.aspect = w / h; this.camera.updateProjectionMatrix(); this.size = [W, H];
  }
  /** Frame the play plane: centre x, y and how many world units tall the view is. */
  frame(x, y, height, tilt = .16) {
    const dist = height / 2 / Math.tan(this.camera.fov * Math.PI / 360);
    this.camera.position.set(x, y + dist * Math.sin(tilt), dist * Math.cos(tilt)); this.camera.lookAt(x, y, 0);
  }
  add(...o) { this.scene.add(...o); return o[0]; }
  render() {
    const r = this.renderer, u = this.grade.uniforms; r.info.reset(); this.blood.flush();
    r.setRenderTarget(this.rt); r.render(this.scene, this.camera);
    if (this.q.bloom) this.bloom.render(r, null, this.rt, 0, false);
    u.tDiffuse.value = this.rt.texture; u.tBloom.value = this.bloom.renderTargetsHorizontal[0].texture; u.bloomK.value = this.q.bloom ? 1 : 0; u.toneMappingExposure.value = r.toneMappingExposure; u.seed.value = (u.seed.value + 7.13) % 97;
    r.setRenderTarget(null); this.quad.render(r);
  }
  /** Programs are built for a target, so compile with the real one bound. */
  compile(root = this.scene) { this.renderer.setRenderTarget(this.rt); const p = this.renderer.compileAsync(root, this.camera, this.scene); this.renderer.setRenderTarget(null); return p; }
  free() { this.scene.traverse(o => { o.geometry?.dispose(); for (const m of [o.material].flat()) { m?.map?.dispose(); m?.dispose(); } }); this.rt.dispose(); this.blood.rt.dispose(); this.bloom.dispose(); this.renderer.dispose(); }
}
