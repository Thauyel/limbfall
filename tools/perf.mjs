// Time per frame in a running AI fight, forced to finish on the graphics card each frame. Same seed, same frames, every time.
// Usage: node tools/perf.mjs locker roofs ...   Env: QUALITY=high SIZE=2560x1600 FROM=300 FRAMES=120 SEED=5, INTEL=1 uses Edge on the built-in chip, CODE='js' runs before measuring (view in scope)
import { createServer } from 'vite';
import { chromium } from 'playwright-core';
const E = process.env, intel = !!E.INTEL, [w, h] = (E.SIZE ?? (intel ? '1280x720' : '2560x1600')).split('x').map(Number), maps = process.argv.slice(2).length ? process.argv.slice(2) : ['locker', 'roofs', 'train', 'sawmill', 'orbit'];
const server = await createServer({ cacheDir: 'node_modules/.vite-view', server: { port: 0, hmr: false, watch: null }, logLevel: 'error' }); await server.listen();
const browser = await chromium.launch({ channel: intel ? 'msedge' : 'chrome', args: ['--use-angle=d3d11', '--enable-gpu', '--ignore-gpu-blocklist', intel ? '--force_low_power_gpu' : '--force_high_performance_gpu'] });
let code = 0;
try {
  const page = await browser.newPage({ viewport: { width: w, height: h } }); page.on('pageerror', e => console.log('PAGE', e.message)); page.on('console', m => m.type() === 'error' && !/404/.test(m.text()) && console.log(m.text().slice(0, 600)));
  await page.goto(server.resolvedUrls.local[0] + 'viewtest.html'); await page.waitForFunction(() => window.ready); const i = await page.evaluate(q => window.vt.init(q), E.QUALITY ?? (intel ? 'low' : 'high')); console.log(i.gpu, 'loaded in', i.loadMs, 'ms');
  for (const id of maps) console.log(id.padEnd(8), await page.evaluate(async ([id, from, frames, seed, code, w0, h0]) => {
    const { vt } = window, view = vt.view, st = view.stage, gl = st.renderer.getContext(), px = new Uint8Array(4), done = () => gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, px);
    await vt.start(id, seed); await vt.run(from, { draw: 6 }); if (code) new Function('view', 'stage', code)(view, st); const p0 = st.renderer.info.programs.length;
    for (let i = 0; i < 60; i++) { view.frame(1e-6, 1); done(); } // wake the card
    const t = [], js = [], box = st.arena.view, asp = w0 / h0; let out = 0; // the camera may never show anything outside the arena's view box
    for (let i = 0; i < frames; i++) { const s = vt.match.step(); if (s) break; const a = performance.now(); view.step(vt.match.sim); view.frame(1 / 60, 1); const b = performance.now(); done(); t.push(performance.now() - a); js.push(b - a); const { x, y, height: H } = view.camera; if (x - H * asp / 2 < box.x0 - .01 || x + H * asp / 2 > box.x1 + .01 || y - H / 2 < box.y0 - .01 || y + H / 2 > box.y1 + .01) out++; }
    const q = (l, p) => [...l].sort((a, b) => a - b)[Math.min(l.length - 1, l.length * p | 0)].toFixed(1); return `p10 ${q(t, .1)}  median ${q(t, .5)}  p90 ${q(t, .9)} ms   js ${q(js, .5)}   ${view.stats.size.join('x')} ${view.stats.quality}  ${view.stats.draws} draws ${(view.stats.tris / 1e6).toFixed(2)}M tris  programs ${p0} -> ${st.renderer.info.programs.length}  camera outside its box ${out}x`;
  }, [id, +(E.FROM ?? 300), +(E.FRAMES ?? 120), +(E.SEED ?? 5), E.CODE ?? '', w, h]));
} catch (e) { code = 1; console.log('FAILED', e.message.slice(0, 800)); }
await browser.close(); await server.close(); process.exit(code);
