// The rules of the automatic quality, without a browser. Usage: node tools/quality-check.mjs
import assert from 'node:assert/strict';
import { createAuto } from '../src/view/auto-quality.js';
const run = (a, fps, seconds) => { const out = []; for (let t = 0; t < seconds; t += 1 / fps) { const q = a.judge(1 / fps); if (q) out.push([Math.round(t), q]); } return out; };
let a = createAuto('high'); run(a, 60, 5);
a.judge(.1); assert.deepEqual(run(a, 60, 10), [], 'one slow frame'); for (let i = 0; i < 600; i++) assert.equal(a.judge(0), undefined, 'paused');
a.rest(); assert.deepEqual(run(a, 20, .9), [], 'loading'); run(a, 60, 2); assert.deepEqual(run(a, 30, 2.5), [], 'busy for two seconds'); run(a, 60, 2);
const down = run(a, 30, 6); assert.deepEqual(down.map(d => d[1]), ['medium']); const up = run(a, 60, 30); assert.equal(up[0][1], 'high'); assert.ok(up[0][0] >= 19 && up[0][0] <= 23, 'climbs after about 20 s');
a = createAuto('high'); run(a, 30, 6); run(a, 60, 12); a.rest(); assert.equal(run(a, 60, 11)[0]?.[1], 'high', 'a new round does not start the count again');
run(a, 30, 6); assert.deepEqual(run(a, 60, 55), [], 'a failed climb waits three times as long'); assert.equal(run(a, 60, 15)[0][1], 'high');
a = createAuto('high'); let switches = 0; for (let i = 0; i < 60; i++) { switches += run(a, 40, 10).length; switches += run(a, 60, 25).length; } assert.ok(switches < 80, `flip-flops: ${switches} switches in 35 minutes of alternating load`);
a = createAuto('low'); assert.deepEqual(run(a, 60, 120), [], 'never above what the card is good for'); a = createAuto('high'); assert.deepEqual(run(a, 7, 30).map(d => d[1]), ['medium', 'low'], 'a very slow machine still steps down');
console.log('quality-check passed,', switches, 'switches under alternating load');
