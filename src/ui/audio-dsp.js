// Small synthesis kit. A sound is layers added into a Float32Array; plain maths, so it runs in the worker and in Node.
export const SR = 48000, TAU = Math.PI * 2;
const CTRL = 16; // filter and pitch parameters move every 16 samples
export const make = s => new Float32Array(Math.ceil(s * SR));
export const db = v => 10 ** (v / 20);
export const rng = seed => { let a = seed >>> 0; return () => { a = (a + 0x6D2B79F5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; };
export const between = (R, lo, hi) => lo * (hi / lo) ** R(); // even in pitch, not in hertz
/** Parameter curves, all functions of seconds. */
export const sweep = (f0, f1, t) => s => f1 + (f0 - f1) * Math.exp(-s / t);
export const glide = (f0, f1, t) => s => f0 * (f1 / f0) ** Math.min(1, s / t);
export const bump = (lo, hi, t, w) => s => lo + (hi - lo) * Math.exp(-(((s - t) / w) ** 2));
export const wander = (R, rate) => { const p = Array.from({ length: 64 }, () => R() * 2 - 1); return s => { const x = s * rate, i = Math.floor(x), k = x - i, e = k * k * (3 - 2 * k); return p[i & 63] * (1 - e) + p[(i + 1) & 63] * e; }; };

/** Runs tick(i) under an attack, hold, decay envelope (d is a time constant) and adds it to out from `at`. */
function run(out, { at = 0, a = .001, h = 0, d = .1, gain = 1, am }, tick) {
  const n0 = Math.round(at * SR), A = Math.max(1, a * SR), H = A + h * SR, k = Math.exp(-1 / (d * SR)), n = Math.min(out.length - n0, Math.ceil(H + d * SR * 7));
  let e = 1, m = 1;
  for (let i = 0; i < n; i++) { if (am && i % CTRL === 0) m = am(i / SR); out[n0 + i] += gain * m * (i < A ? i / A : i < H ? 1 : (e *= k)) * tick(i); }
}
function svf(type, f, q) {
  let s1 = 0, s2 = 0, a1, a2, a3; const K = 1 / q, moving = typeof f === 'function';
  const set = hz => { const g = Math.tan(Math.PI * Math.min(Math.max(hz, 15), SR * .45) / SR); a1 = 1 / (1 + g * (g + K)); a2 = g * a1; a3 = g * a2; };
  set(moving ? f(0) : f);
  return (x, i) => {
    if (moving && i % CTRL === 0) set(f(i / SR));
    const v3 = x - s2, v1 = a1 * s1 + a2 * v3, v2 = s2 + a2 * s1 + a3 * v3; s1 = 2 * v1 - s1; s2 = 2 * v2 - s2;
    return type === 'lp' ? v2 : type === 'bp' ? v1 * K : x - K * v1 - v2;
  };
}
/** Filtered noise. Its loudness does not depend on the starting frequency, so gains compare across layers. */
export function noise(out, R, o) {
  const { type = 'bp', q = .7, f = 1000 } = o, f0 = typeof f === 'function' ? Math.max(f(0), typeof o.a === 'number' ? f(o.a) : 0) : f, go = svf(type, f, q);
  const width = type === 'lp' ? f0 * 1.11 : type === 'bp' ? 1.57 * f0 / q : 24000 - f0, k = .7 * Math.sqrt(24000 / Math.min(24000, width));
  run(out, o, i => k * go(R() * 2 - 1, i));
}
const blep = (p, i) => p < i ? (p /= i, p + p - p * p - 1) : p > 1 - i ? (p = (p - 1) / i, p * p + p + p + 1) : 0;
export function tone(out, o) {
  const { f = 100, wave = 'sin' } = o, moving = typeof f === 'function'; let p = o.phase ?? 0, inc = (moving ? f(0) : f) / SR;
  run(out, o, i => {
    if (moving && i % CTRL === 0) inc = f(i / SR) / SR;
    p += inc; if (p >= 1) p -= 1;
    if (wave === 'sin') return Math.sin(TAU * p);
    const saw = 2 * p - 1 - blep(p, inc); if (wave === 'saw') return saw;
    let u = p + (o.width ?? .5); if (u >= 1) u -= 1; return saw - (2 * u - 1 - blep(u, inc)); // pulse
  });
}
/** A struck object: list of [hertz, ring time, level]. */
export function modes(out, { at = 0, gain = 1, list, a = .0004 }) {
  const n0 = Math.round(at * SR), A = a * SR;
  for (const [f, d, g] of list) {
    if (f > SR * .45) continue;
    const r = Math.exp(-1 / (d * SR)), c = 2 * r * Math.cos(TAU * f / SR), n = Math.min(out.length - n0, Math.ceil(d * SR * 7)); let y1 = 0, y2 = -Math.sin(TAU * f / SR) / r;
    for (let i = 0; i < n; i++) { const y = c * y1 - r * r * y2; y2 = y1; y1 = y; out[n0 + i] += gain * g * (i < A ? i / A : 1) * y; }
  }
}
/** Many tiny events: bubbles (rise > 0), crackle, debris, snow. bias > 1 packs them towards the start. */
export function grains(out, R, { at = 0, dur, n, f, d, gain = 1, rise = 0, bias = 1, noisy = false, fade = 0 }) {
  for (let j = 0; j < n; j++) {
    const u = R() ** bias, f0 = between(R, ...f), dd = between(R, ...d), g = gain * (.15 + .85 * R() ** 2) * (1 - fade * u), t = at + dur * u;
    if (noisy) noise(out, R, { at: t, a: .0003, d: dd, f: f0, q: 1.6, gain: g }); else tone(out, { at: t, a: Math.min(.002, dd / 3), d: dd, f: rise ? s => f0 * (1 + rise * s / dd) : f0, gain: g });
  }
}
/** The pressure wave of an explosion or shot: a jump, then a fast fall through zero. */
export function blastwave(out, { at = 0, gain = 1, t = .001 }) { const n0 = Math.round(at * SR), n = Math.min(out.length - n0, t * SR * 6); for (let i = 0; i < n; i++) { const x = i / SR / t; out[n0 + i] += gain * Math.min(1, i / 3) * (1 - x) * Math.exp(-x); } }
export function filt(x, type, f, q = .7) { const go = svf(type, f, q); for (let i = 0; i < x.length; i++) x[i] = go(x[i], i); return x; }
export function drive(x, k) { const n = 1 / Math.tanh(k); for (let i = 0; i < x.length; i++) x[i] = Math.tanh(k * x[i]) * n; return x; }
export function add(out, x, gain = 1, at = 0) { const n0 = Math.round(at * SR), n = Math.min(x.length, out.length - n0); for (let i = 0; i < n; i++) out[n0 + i] += gain * x[i]; return out; }
/** Plucked string (Karplus-Strong) with a fractional delay so it stays in tune. */
export function pluck(out, R, { at = 0, f, d = .6, bright = .6, gain = 1 }) {
  const len = SR / f - .5, n = Math.ceil(len) + 1, line = new Float32Array(n), k = Math.exp(-len / (d * SR)), n0 = Math.round(at * SR), m = Math.min(out.length - n0, d * SR * 6); let lp = 0, y1 = 0;
  for (let i = 0; i < n; i++) line[i] = lp += bright * (R() * 2 - 1 - lp);
  for (let i = 0; i < m; i++) { let r = i - len; while (r < 0) r += n; const a = Math.floor(r) % n, y = line[a] + (line[(a + 1) % n] - line[a]) * (r % 1), v = k * .5 * (y + y1); y1 = y; line[i % n] = v; out[n0 + i] += gain * v * Math.min(1, i / 24); }
}
/** Stereo room (8 delay lines). `wrap` runs the input twice so the tail of a loop is already in its start. */
export function verb(x, { t = 1, damp = .4, wrap = false }) {
  const L = new Float32Array(x.length), Rr = new Float32Array(x.length), len = [1129, 1367, 1559, 1783, 1951, 2203, 2411, 2689], lines = len.map(n => new Float32Array(n)), g = len.map(n => 10 ** (-3 * n / (t * SR))), lp = new Float32Array(8), y = new Float32Array(8);
  for (let pass = wrap ? 0 : 1, i0 = 0; pass < 2; pass++, i0 += x.length) for (let i = 0; i < x.length; i++) {
    let s = 0; for (let j = 0; j < 8; j++) { const v = lines[j][(i0 + i) % len[j]]; lp[j] += (1 - damp) * (v - lp[j]); s += y[j] = lp[j] * g[j]; } s *= .25;
    for (let j = 0; j < 8; j++) lines[j][(i0 + i) % len[j]] = y[j] - s + x[i] + 1e-20;
    if (pass) { L[i] = (y[0] - y[2] + y[4] - y[6]) * .35; Rr[i] = (y[1] - y[3] + y[5] - y[7]) * .35; }
  }
  return [L, Rr];
}
/** Turns `dur + fade` seconds into a seamless loop by blending the extra tail into the start. */
export function loopify(x, dur, power = .5) { const n = Math.round(dur * SR), F = x.length - n, o = x.slice(0, n); for (let i = 0; i < F; i++) { const k = i / F; o[i] = x[i] * k ** power + x[n + i] * (1 - k) ** power; } return o; }

/** Loudness as the ear weighs it (ITU BS.1770 filters at 48 kHz). */
export function kweight(x) {
  const y = new Float32Array(x.length); let a1 = 0, a2 = 0, b1 = 0, b2 = 0, c1 = 0, c2 = 0;
  for (let i = 0; i < x.length; i++) {
    const u = 1.53512485958697 * x[i] - 2.69169618940638 * a1 + 1.19839281085285 * a2 + 1.69065929318241 * b1 - .73248077421585 * b2; a2 = a1; a1 = x[i];
    const v = u - 2 * b1 + b2 + 1.99004745483398 * c1 - .99007225036621 * c2; b2 = b1; b1 = u; c2 = c1; c1 = v; y[i] = v;
  }
  return y;
}
/** Loudest window in LUFS. */
export function loudest(chans, win = .1) {
  const w = Math.min(chans[0].length, Math.round(win * SR)), ys = chans.map(kweight); let s = 0, m = 0;
  for (let i = 0; i < ys[0].length; i++) { for (const y of ys) { s += y[i] * y[i]; if (i >= w) s -= y[i - w] * y[i - w]; } if (s > m) m = s; }
  return -.691 + 10 * Math.log10(m / Math.round(win * SR) + 1e-12);
}
/** Removes rumble, softens the ends and sets the loudness, rounding off peaks above .8. */
export function finish(chans, lufs, { loop = false, win = .1, ceil = .97 } = {}) {
  for (const x of chans) if (!loop) {
    filt(x, 'hp', 28); const n = Math.min(x.length >> 2, .02 * SR);
    for (let i = 0; i < 16; i++) x[i] *= i / 16;
    for (let i = 0; i < n; i++) x[x.length - 1 - i] *= i / n;
  }
  const k = db(lufs - loudest(chans, win)), knee = ceil * .8, r = ceil - knee;
  for (const x of chans) for (let i = 0; i < x.length; i++) { const v = x[i] * k, m = Math.abs(v); x[i] = m > knee ? Math.sign(v) * (knee + r * Math.tanh((m - knee) / r)) : v; }
  return chans;
}
