# Mercy Rule

First-person 1v1 cage fighting. Read the repo's root AGENTS.md first.

## How it fits together

- `channel.ts` is the menu card. It loads `game.ts` (menus, ladder, training, online, main loop) only when someone plays.
- `sim.ts` is the whole fight: 60 steps a second, no DOM, no `Math.random`, no clock. **Both players online run it and must
  get the same answer**, so keep it that way: use the state's own random numbers, and only the rounded maths already there.
- Changed anything in `sim.ts`, `powers.ts`, `roster.ts` or `movedata.ts`? Raise `RULES_VERSION`, so two different versions never meet online.
- `movedata.ts` is written by `art/movelist.py` (damage, reach, timing; `moves.py` fits the animation to it). `roster.ts` holds stats and stories.
- `powers.ts` is the four abilities each fighter has on 1 to 4: names, timings, what they do. The rules for them are in `sim.ts`,
  when the computer uses them in `ai.ts`, and how they look (weapons, anchor, fire, light) in `relics.ts`. The
  weapons themselves, up close, are built in `forge.ts`: shapes, worn metal, flames, silk and lightning, with no pictures to load. In first
  person `actor.ts` lifts the fists and weapons into view (`CARRY`, `BARE`); only their owner sees that, and it changes no rule. Anything new there must
  also be in `Relics.show()`, so it's prepared while loading instead of in the middle of a fight.
- `ai.ts` is the computer opponent. It sees the fight late, like a person does; difficulty changes how late.
- `rollback.ts` is online play: your own buttons act at once, the other player's are guessed and corrected.
- `world.ts` draws a fight from two states: `stage.ts` (arena), `actor.ts` (a fighter's body), `fx.ts` (sparks, rain
  splashes), `ink.ts` (`PAINT`: each fighter's three colours), `tails.ts` (loose cloth: coat,
  sash, scarf, apron), `post.ts` (camera look), `looks.ts` (skin, hair, cloth), `quality.ts` (Low to Ultra).
- Everything a fighter is made of goes through `marked()` (`looks.ts`), so the last pass knows which spots are fighters: they stay
  sharp and outlined while the cage behind them smears. A new material on a fighter needs it too.
- `Actor.sink` is only for your own eyes: off your feet, your body drops out of the picture and your hands fly out in front of you. It runs after
  the camera is placed and after everything that's worked out from where the body is.
- Nothing may be cut open by the camera. `Actor.room` keeps your own shoulders and hips out of the picture (hands and feet stay where they
  were, so a kick swings up from below) and your arms off your eyes; `Actor.spare` stops the other fighter's fists and feet just short of
  them. Both only move what's drawn. Sleeves (`aLimb`) are never hidden. If you add a move, play it and look at its frozen frame.
- `thrown.ts` is the two things that really fly across the cage: Nightjar's feather and Blackout's ball.
- Anything that glows uses `LIGHT` (`ink.ts`), never three's `AdditiveBlending`: that one also adds to the channel that says what's a fighter.
- Once a throw can't be escaped, Nightjar's and Last Rites' are seen from the side (`shot` 'grab', `CLOSE` in `world.ts`): too close to
  read in first person. The other two stay in first person. `lens.under` brushes shadows onto painted floors.
- In a fight `KEY` (`looks.ts`) is a lamp by the watcher's shoulder and `lens.pop` darkens the yard, so the other fighter always stands
  out. The lamp gives pale skin less light than dark: check all four after changing it.
- First person must keep the other fighter in the clear part of the picture whatever is happening to you (the block in `world.ts` that
  starts "Whatever happens to you"), unless the player looks away.
- `live.ts` is the light strips round the cage. Its GLSL says how bright a spot on the walls is, and the strips, fence and floor all
  read it. They're steady: they never flash or pulse with the fight.
- Testing in a browser with no window: switch `requestPointerLock` off. There, a locked mouse makes endless fake moves, which look
  like a memory leak in the game.
- The view stays clear. Nothing is drawn over the fight or behind it to dress up a blow: no painted backgrounds, trails, giant words, speed lines,
  flashes or sparks for show. An ability shows only what's really there (a weapon, a flame on the floor, the thing thrown). Paint is for the menus: `Lens.paint` is
  only on while choosing a fighter.
- A knockout is staged in `World.frame()`: the last blow, the fall from the side (`fall`), then the winner (`win`, after `WINNER` steps).
- `hud.ts` is what's over the fight (`paint()` gives any element a fighter's colours as `--c`, `--d`, `--k`), `input.ts` keyboard, mouse and controller (no touch: the game asks for one of those), `audio.ts` every sound (all made in code).

## Changing the art

Nothing in `assets/` is drawn by hand: `art/` builds it with Python (Blender's `bpy`, numpy, numba, scipy, opencv, pygltflib).
`build.py <fighter> <folder> 2048` makes a fighter (`bodies.py` shapes, `muscle.py` carves the muscles, `skin.py` paints, `gear.py` dresses),
`moves.py` the animations, `stage.py <folder> final` the arena and its light,
`crowd.py` the crowd. Models are then squeezed with
`gltf-transform meshopt in.glb out.glb --level high --quantize-position 14 --quantize-normal 10 --quantize-texcoord 14`.
After packing the models, run `node art/lod.mjs <folder with the .glb files>`: it writes the `.lod` lists that slower machines and
shadows use, and they must be made again whenever a `.glb` changes. `art/brush.py assets/art` makes the brush marks, and `node art/pictures.cjs` photographs the fighters for the posters and portraits: run it
again when a fighter's look changes. `assets/banner.webp` (the menu's TV picture) is put together from the same pictures.
Set `MR_DL` to the folder holding the source body and motion data.

## Credits

- Bodies start from the MakeHuman base mesh (CC0).
- Movement starts from the Carnegie Mellon motion capture database (mocap.cs.cmu.edu, free to use; created with funding
  from NSF EIA-0196217).
- Fonts: Big Shoulders Display and Barlow Condensed (SIL Open Font License, copies in `assets/fonts/`).
- Everything else (textures, clothes, arena, sound) is made by the code here.

Tests: `tests/mercy-rule.test.ts` (rules, computer opponent) and `tests/mercy-rule-online.test.ts` (online sync).
