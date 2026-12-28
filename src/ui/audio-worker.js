// Renders sound away from the main thread, so preparing it never costs a frame. Ask with 'sound:pistol', 'song:train', 'place:roofs' or 'room:roofs'.
// 'warm:locker,roofs' makes tracks ahead of time, one after the other, and lets urgent requests in between.
import { rng, finish } from './audio-dsp.js';
import { SOUNDS, buildSound } from './audio-sounds.js';
import { renderSong } from './audio-music.js';
import { renderAmbience, renderRoom } from './audio-ambience.js';

const kept = {}, each = (song, f) => Object.fromEntries(Object.entries(song).map(([k, chans]) => [k, chans.map(f)]));
const keep = id => kept[id] ??= each(renderSong(id), x => Int16Array.from(x, v => v * 32767)); // 16 bits: a finished track is 11 MB instead of 23
const RENDER = {
  sound: id => Array.from({ length: SOUNDS[id].n }, (_, v) => finish([buildSound(id, rng(v + 1), v)], SOUNDS[id].lvl, SOUNDS[id])),
  song: id => each(keep(id), x => Float32Array.from(x, v => v / 32767)), place: id => [renderAmbience(id)], room: id => [renderRoom(id)],
};
const warm = ids => { if (ids.length) { try { keep(ids[0]); } catch (e) { console.error(ids[0], e); } setTimeout(warm, 0, ids.slice(1)); } };
onmessage = ({ data }) => {
  const [kind, id] = data.split(':'); if (kind === 'warm') return warm(id.split(','));
  let made = {}; try { made = RENDER[kind](id); } catch (e) { console.error(data, e); } // one broken recipe is silent, the rest still play
  for (const [part, chans] of Object.entries(made)) postMessage({ name: data, part, chans }, chans.map(x => x.buffer)); // one piece at a time, so the main thread copies in slices
  postMessage({ name: data });
};
