// Keyboard and mouse as held states. A tap shorter than one step still counts, and nothing stays stuck when the window loses focus.
const KEYS = { KeyA: 'left', ArrowLeft: 'left', KeyD: 'right', ArrowRight: 'right', Space: 'jump', KeyW: 'jump', ArrowUp: 'jump', KeyS: 'down', ArrowDown: 'down', KeyE: 'pickup', KeyQ: 'utility', KeyF: 'kick' };
export function createInput(canvas) {
  const down = new Set(), tapped = new Set(), mouse = { x: innerWidth / 2, y: innerHeight / 2, attack: false, throw: false };
  let on = false;
  const clear = () => { down.clear(); tapped.clear(); mouse.attack = mouse.throw = false; };
  addEventListener('keydown', e => {
    const k = KEYS[e.code]; if (!on || !k || e.metaKey) return; // Ctrl or Alt with a game key must not open a browser menu mid-fight
    e.preventDefault(); if (!e.repeat) { down.add(e.code); tapped.add(k); }
  });
  addEventListener('keyup', e => down.delete(e.code));
  // e.buttons holds every button, so a release that happened outside the window is noticed at the next move.
  const buttons = e => {
    mouse.x = e.clientX; mouse.y = e.clientY; if (!on) return;
    const attack = !!(e.buttons & 1), toss = !!(e.buttons & 2);
    if (e.type === 'mousedown') { if (attack && !mouse.attack) tapped.add('attack'); if (toss && !mouse.throw) tapped.add('throw'); }
    if (e.type === 'mousedown' || !attack) mouse.attack = attack; if (e.type === 'mousedown' || !toss) mouse.throw = toss;
  };
  for (const t of ['mousedown', 'mousemove', 'mouseup']) addEventListener(t, buttons);
  addEventListener('blur', clear);
  addEventListener('contextmenu', e => e.preventDefault());
  addEventListener('dragstart', e => e.preventDefault());
  canvas.addEventListener('wheel', e => e.preventDefault(), { passive: false });
  const held = k => tapped.has(k) || [...down].some(c => KEYS[c] === k);
  return { mouse, held, clear,
    enable(v) { on = v; clear(); },
    /** The input for one simulation step. Taps are used up here. */
    read(toWorld) {
      const { x: aimX, y: aimY } = toWorld(mouse.x, mouse.y);
      const i = { move: held('right') - held('left'), jump: held('jump'), down: held('down'), pickup: held('pickup'), utility: held('utility'), kick: held('kick'), attack: mouse.attack || tapped.has('attack'), throw: mouse.throw || tapped.has('throw'), aimX, aimY };
      tapped.clear(); return i;
    } };
}
