# Dogfight

Last one flying wins. Three planes each; three events: the course (2 laps), the range (70 s), the dogfight (storm closes in).
In the first two the bottom half lose a plane, but never their last. Computer pilots fill the empty seats.

Other things to play (`MODES` in `rules.ts`): **Arena** (straight to the dogfight), **Time trial** (two laps, no guns, no one in your way) and
**Target trial** (the same, and each balloon takes 1 s off your time, each bullseye 2 s). In trials friends fly together but can't touch each
other, there are no computer pilots, and everything that moves restarts with the run, so every run is the same.

Five named maps (`MAPS`), or a new island every time. **Best times belong to those exact islands**: changing their seeds, `map.ts`, the `land`
numbers in `looks.ts` or `courseTargets` changes the course under everyone's saved times.

Fighting: Q/E rolls (nothing hits you, gun help loses you), held it also drops flares (rockets chase them, over half the bullets go wide).
F is the plunger; right click + F is the rocket (follows who it's locked on to, hits hard, long wait).

The owner's rules: friends in a lobby, funny round pilots in 20th-century planes, simple, nothing unnecessary, flying that feels good.
**Controls are only** mouse, left and right click, W A S D, Q, E, Shift, F, V. Don't add keys. (Esc just lets go of the mouse.)

## No graphics (runs in tests)
- `rules.ts`: numbers for events, planes, guns, scoring, who loses a plane, storm size.
- `flight.ts`: how a plane flies, and `Look` (where the mouse points). Fixed steps of 1/60 s.
- `map.ts`: the island, made from one seed number, the same on every computer: height map, solid things, gates, deck.
- `looks.ts`: the five sorts of place: lie of the land, colours, light.
- `trial.ts`: best times (kept in the browser) and how the run you're flying compares.
- `targets.ts`, `bots.ts`: the range and the target trial, and the computer pilots (they press the same controls as people).
- `core.ts`: the match. Everyone flies their own plane and decides when they're hit; the host flies the bots and referees.
  If the host leaves, the next one carries on. Snapshots go out 15 times a second; a message must stay under 8192 bytes.

## Graphics and the rest
- `stage.ts` draws a `Core`: camera, planes, effects. `air.ts` (light, haze), `sky.ts` (sky, clouds, sea, storm), `land.ts`, `props.ts`,
  `planes.ts`, `bean.ts` (pilots), `fx.ts`, `post.ts` (glow, colour). Everything is built in code; there are no model files.
- `game.ts` ties it together: lobby, pause, rooms. `hud.ts`, `input.ts`, `audio.ts` (all sound is made in code), `style.css` (all under `.dogfight`).
- `banner.webp` is a picture taken in the game.

In `npm run dev`, `window.dogfight` in the browser console holds the running match.
`tests/dogfight.test.ts` flies the planes, checks islands can be flown, and plays whole matches, online ones included.
