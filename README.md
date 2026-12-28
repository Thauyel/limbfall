# Limbfall

A gory 2D physics platform shooter in the browser. You fight up to three AI rivals, weapons fall from the sky, and body parts that get shot off stay off. First to five round wins takes the match.

![Cold Storage, one of the five maps](plan/img/locker.jpg)

## Play on your computer

You need [Node.js](https://nodejs.org). Then:

```
npm install
npm start
```

On Windows you can double-click `Play Limbfall.cmd` instead of `npm start`.

## Controls

| Key | Action |
|---|---|
| A, D | Run |
| Space | Jump, or kick off a wall |
| S | Drop through thin platforms |
| Mouse | Aim, left button attacks, right button throws |
| E | Pick up or swap |
| Q | Use your utility |
| F | Kick |
| M, F11, Esc | Sound, full screen, pause |

## For developers

- `npm run dev` starts a development server, `npm run build` packs the game into `dist`.
- `npm test` runs the rules, bodies and match tests without a browser. `npm run play` plays the real page with Chrome.
- `BLUEPRINT.md` explains how the simulation, view, interface and sound fit together. All numbers are in `src/sim/config.js`, the maps in `src/sim/arenas.js`.
- Built with three.js, Rapier 2D and Vite. Sound and graphics are generated in code.
