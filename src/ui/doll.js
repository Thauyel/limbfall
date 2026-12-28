// The body figure of the display, seen from behind, so its right arm is on the right. Colour comes from --c on a parent.
const DOLL = { // x, y, w, h, corner in a 44 x 66 box
  head: [16, 1, 12, 13, 5], torso: [14, 16, 16, 20.5, 4], armR1: [31.5, 16.5, 6.5, 11, 3], armR2: [31.5, 29, 6.5, 13, 3], armL1: [6, 16.5, 6.5, 11, 3], armL2: [6, 29, 6.5, 13, 3],
  legR1: [23, 38, 7, 12, 3], legR2: [23, 51.5, 7, 13.5, 3], legL1: [14, 38, 7, 12, 3], legL2: [14, 51.5, 7, 13.5, 3] };
let uid = 0;
const box = (p, attrs) => { const [x, y, w, h, r] = DOLL[p]; return `<rect x="${x}" y="${y}" width="${w}" height="${h}" rx="${r}" ${attrs}/>`; };
/** state: 'ok' | 'wounded' striped | 'broken' grey with a crack | 'gone' empty outline. n is the figure's own number, for its stripes. */
export const partSvg = (n, p, state = 'ok') => {
  const [x, y, w, h, r] = DOLL[p];
  if (state === 'gone') return `<rect x="${x + .5}" y="${y + .5}" width="${w - 1}" height="${h - 1}" rx="${r}" fill="none" stroke="#fff" stroke-opacity=".55" stroke-dasharray="1.6 1.6"/>`;
  if (state === 'broken') return `${box(p, 'fill="#8b8f96"')}<path d="M${x} ${y + h * .45}l${w * .35} ${h * .14}l${w * .2} ${-h * .2}l${w * .45} ${h * .16}" stroke="#0b0d12" stroke-width="1.6" fill="none"/>`;
  return box(p, state === 'wounded' ? `fill="url(#st${n})"` : 'style="fill:var(--c)"');
};
/** states: { armR1: 'gone', ... }, torso: 0..1. Every part sits in a <g data-p>, so the live display can redraw one at a time. */
export function dollSvg(states = {}, torso = 1) {
  const n = uid++, [x, y, w, h] = DOLL.torso;
  return `<svg class="doll" data-n="${n}" viewBox="4 0 36 66" aria-hidden="true"><defs><pattern id="st${n}" width="4" height="4" patternUnits="userSpaceOnUse" patternTransform="rotate(45)"><rect width="4" height="4" style="fill:var(--c)"/><rect width="1.9" height="4" fill="#0b0d12"/></pattern><clipPath id="cl${n}">${box('torso', '')}</clipPath></defs>${Object.keys(DOLL).map(p => `<g data-p="${p}">${p === 'torso'
    ? `${box(p, 'fill="#ffffff24"')}<g clip-path="url(#cl${n})"><rect class="gauge" x="${x}" y="${y}" width="${w}" height="${h}" style="fill:var(--c);transform:translateY(${h * (1 - torso)}px)"/></g>` : partSvg(n, p, states[p])}</g>`).join('')}</svg>`;
}
export const TORSO_H = DOLL.torso[3];
export const DROP = '<svg viewBox="0 0 10 14" aria-hidden="true"><path d="M5 0C7 4 9.6 6.4 9.6 9.4A4.6 4.6 0 0 1 .4 9.4C.4 6.4 3 4 5 0Z" fill="#ff2a2a"/></svg>';
