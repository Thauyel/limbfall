// Low quality: the fixed scenery of a map is drawn once into a plate, then shown as a picture with depth. Blood still lands on it, because
// the plate also stores a version covered in blood and where every pixel looks up the blood map. Everything that moves is drawn as usual.
import * as THREE from 'three';
import { shared } from '../gfx.js';

export function createPlate(stage) {
  const W = 2304, H = 1296, eye = new THREE.PerspectiveCamera(24, W / H, 1, 400), feet = Array.from({ length: 4 }, () => new THREE.Vector3(0, -99, 0)); let rts = null, shown = null;
  /** The pictures take 70 MB, so they are made when low quality is first used. */
  function build() {
    rts = [0, 1, 2].map(i => new THREE.WebGLRenderTarget(W, H, { type: THREE.HalfFloatType, depthTexture: i ? null : new THREE.DepthTexture(W, H) })); rts[2].texture.minFilter = rts[2].texture.magFilter = THREE.NearestFilter;
    Object.assign(mesh.material.uniforms, { clean: { value: rts[0].texture }, gory: { value: rts[1].texture }, look: { value: rts[2].texture }, deep: { value: rts[0].depthTexture } });
  }
  const mesh = new THREE.Mesh(new THREE.PlaneGeometry(120, 80), new THREE.ShaderMaterial({
      uniforms: { ...shared, clean: { value: null }, gory: { value: null }, look: { value: null }, deep: { value: null }, vp: { value: new THREE.Matrix4() }, back: { value: new THREE.Matrix4() }, now: { value: new THREE.Matrix4() }, feet: { value: feet } },
      vertexShader: 'uniform mat4 vp;varying vec4 c;varying vec2 w;void main(){vec4 p=modelMatrix*vec4(position,1.);w=p.xy;c=vp*p;gl_Position=projectionMatrix*viewMatrix*p;}',
      fragmentShader: `uniform sampler2D clean,gory,look,uSplat;uniform highp sampler2D deep;uniform vec4 uRect;uniform vec3 feet[4];uniform mat4 back,now;varying vec4 c;varying vec2 w;
        void main(){vec2 n=clamp(c.xy/c.w,-.996,.996),u=n*.5+.5;float z=texture2D(deep,u).r;if(z>=1.)discard;
          vec4 q=back*vec4(n,z*2.-1.,1.),d=now*vec4(q.xyz/q.w,1.);gl_FragDepth=clamp(d.z/d.w*.5+.5,0.,1.); // real depth, so things pass behind platforms
          vec4 l=texture2D(look,u);vec3 a=texture2D(clean,u).rgb;
          if(l.z>.4){vec4 s=texture2D(uSplat,(w+l.xy-uRect.xy)/uRect.zw);vec2 b=l.z>1.5?s.ga:s.rb;a=mix(a,texture2D(gory,u).rgb*mix(vec3(1.),vec3(.4,.9,.9),1.-smoothstep(.12,.8,b.y/max(b.x,.02))),smoothstep(.34,.42,b.x));}
          for(int i=0;i<4;i++){vec2 e=(w-feet[i].xy)/vec2(.62,.11);a*=1.-.5*feet[i].z*exp(-dot(e,e));}
          gl_FragColor=vec4(a,1.);}` }));
    mesh.position.y = 4; mesh.renderOrder = 1; mesh.frustumCulled = false; mesh.visible = false; stage.scene.add(mesh); // here from the start, so its program is ready too
  /** Draws the map's fixed scenery three times: clean, bloody, and the lookup. */
  function draw(map) {
    const r = stage.renderer, v = stage.arena.view, h = Math.max(v.y1 - v.y0, (v.x1 - v.x0) / (W / H)) * 1.04, cx = (v.x0 + v.x1) / 2, cy = (v.y0 + v.y1) / 2, dist = h / 2 / Math.tan(eye.fov * Math.PI / 360);
    eye.position.set(cx, cy + dist * Math.sin(.16), dist * Math.cos(.16)); eye.lookAt(cx, cy, 0); eye.updateMatrixWorld();
    const others = stage.scene.children.filter(o => o.visible && !o.isLight && o !== map.root), plain = [], sky = stage.scene.background; for (const o of others) o.visible = false;
    const slow = map.live.children.filter(o => o.userData.slow); for (const o of slow) map.statics.add(o); map.live.visible = false; map.statics.visible = true; stage.scene.background = null;
    map.statics.traverse(o => { if (o.material && !o.material.userData.u) plain.push(o.material); });
    for (let i = 0; i < 3; i++) { shared.uPre.value = i + 1; if (i === 2) for (const m of plain) m.colorWrite = false; r.setRenderTarget(rts[i]); r.setClearColor(0, 0); r.clear(); r.render(stage.scene, eye); }
    for (const m of plain) m.colorWrite = true; shared.uPre.value = 0; r.setRenderTarget(null); stage.scene.background = sky; for (const o of others) o.visible = true; map.live.visible = true;
    const u = mesh.material.uniforms; u.vp.value.multiplyMatrices(eye.projectionMatrix, eye.matrixWorldInverse); u.back.value.copy(u.vp.value).invert();
  }
  return {
    /** Show this map as a plate, or go back to live scenery with null. */
    use(map) {
      if (shown) shown.statics.visible = true; mesh.visible = false; shown = map; if (!map) return;
      if (!rts) build(); draw(map); map.statics.visible = false; mesh.visible = true;
    },
    /** Soft shadows under the feet, since a picture cannot catch real ones. */
    update(list) {
      if (!shown) return; const c = stage.camera; mesh.material.uniforms.now.value.multiplyMatrices(c.projectionMatrix, c.matrixWorldInverse);
      list.slice(0, 4).forEach((f, i) => { const p = f.b.parts, y = Math.min(p.legR2.y ?? 99, p.legL2.y ?? 99) - .5; feet[i].set(f.x ?? 0, y, f.b.alive && f.b.ground ? 1 : 0); });
    },
    free() { rts?.forEach(r => { r.depthTexture?.dispose(); r.dispose(); }); },
  };
}
