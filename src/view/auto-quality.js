// Decides when the automatic quality steps down or back up. It looks at whole seconds of play, so one slow frame, loading or a busy moment changes nothing.
const DOWN = { high: 'medium', medium: 'low' }, UP = { low: 'medium', medium: 'high' };
const SLOW = 1 / 48, BAD = 4, GOOD = 20, TRIAL = 40; // seconds in a row before a step down, before a step up, and how long a step up must hold to count as a success

/** top = the quality to start from and never go above. judge(dt) returns the new quality, or nothing. */
export function createAuto(top) {
  let now = top, t = 0, n = 0, slow = 0, bad = 0, good = 0, wait = GOOD, held = Infinity;
  const auto = {
    /** After a new arena or a switch: ignore the next second. Comfortable seconds before it still count, since rounds are short. */
    rest() { t = -1; n = slow = bad = 0; },
    judge(dt) {
      if (!(dt > 0)) return; // paused
      held += dt; t += dt; if (t <= 0) return; n++; if (dt > SLOW) slow++; if (t < 1) return;
      const share = slow / n; t = n = slow = 0; bad = share > .5 ? bad + 1 : 0; good = share < .05 ? good + 1 : share > .2 ? 0 : good; // a few late frames neither help nor hurt
      if (bad >= BAD && DOWN[now]) { wait = held < TRIAL ? wait * 3 : GOOD; now = DOWN[now]; good = 0; auto.rest(); return now; } // the last step up was too much: wait much longer before the next try
      if (good >= wait && now !== top) { held = 0; now = UP[now]; good = 0; auto.rest(); return now; }
    },
  };
  return auto;
}
