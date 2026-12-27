# IDOL HANDS (agent instructions)

An endless runner in the spirit of Temple Run, for 1 to 12 friends, with the look and silliness of PEAK and RV There Yet.
Museum interns steal a golden idol; the temple's three giant stone hands gallop after them on their fingers.
Read the root `AGENTS.md` first (stay in this folder, `three` only, CSS scoped under `.idol-hands`, names via `textContent`).

**The only controls** (the owner's rule: add no others): mouse (lean), W jump, S slide, A/D turn and steer, Shift ZOOMIES,
Q relic, E save a friend / pass the idol / pay / start, F shout, Mouse 1 smash and shove, Mouse 2 look behind. Esc is the menu.

## The run

- **The path** (`core/track.ts`) is made from a seed, piece by piece: straights, corners, forks (`alt` 0/1, which join up
  again), stairs, and a shrine every so often, which starts the next of five places (`BIOMES`; looks in `render/looks.ts`).
  A spot is always (piece `i`, `alt`, metres along `s`, sideways `x`, height `y`); `place()` turns that into the world.
- **What's in the way** (`core/course.ts`): gap, half, beam, root, log, fire, block, rubble, door, each from its own distance
  on (`FROM`), spaced by the speed you'll be doing there. Every layout must be survivable: a bot (`core/bot.ts`) runs
  dozens of seeds in the tests.
- **Your runner** (`core/run.ts`, `Runner.step`, all numbers in `RULE`): one trip brings the hands right up behind you, a second one
  while they're there and you're caught. Coins fill the ZOOMIES bar. Turns are forgiving (early and late presses count).
- **Relics**: magnet, sheet, chicken, shroom, banana, jackpot. **Goals** (`core/goals.ts`): three at a time, each worth
  +1 score multiplier for good. Coins buy hats (`save.ts` `HAT_COST`) and, alone, getting back up (`reviveCost`).

## Friends

- Everyone's own browser runs their own runner; the relay only forwards messages (`core/net.ts` `Msg`, checked by
  `readMsg`; `Remote` carries friends on between messages). Same seed, so the same path. State goes at 13 Hz (limit: 60/s).
- **Camp** (`camp.ts`) is the lobby. Pressing E at the idol asks the host, who sends `go` with a seed. Someone who joins mid-run gets the
  seed in `hi` and comes in as a ghost.
- **The idol**: double coins for whoever holds it, but it heats up (`CREW.heat`) and burns; passing it raises everybody's multiplier.
- **Going down**: a friend within `CREW.reach` has `CREW.window` seconds to press E. Otherwise you're a ghost (you can boo
  people) until anybody reaches a shrine. Everyone down for two seconds: the host sends `over`.
- `paceFor` keeps the group together; `CREW.behind` turns a straggler into a ghost, `CREW.silent` stops waiting for a sleeping tab.

## Files

| File | What |
| --- | --- |
| `channel.ts`, `banner.ts` | the menu entry and its picture (no three.js in either) |
| `game.ts`, `idol.css` | menus, wardrobe, settings, rooms, pausing, results and awards, the loop |
| `session.ts` | one run on this screen: you, friends, the idol, hands, camera, words |
| `camp.ts` | the lobby |
| `core/` | the rules, pure (no three.js, no page): `track`, `course`, `run`, `bot`, `goals`, `net`, `rng` |
| `hud.ts`, `input.ts`, `audio.ts`, `save.ts` | the numbers and speech bubbles; keys and mouse; synthesised sound; localStorage |
| `render/stage.ts` | renderer, camera, light, quality ("Auto" steps down when frames are slow) |
| `render/world.ts`, `stock.ts` | builds the path and scenery a piece at a time, as instanced copies |
| `render/runner.ts`, `hands.ts`, `hand.ts` | the runners (outfits, faces, animation) and the hands |
| `render/paint.ts`, `sky.ts`, `post.ts`, `fx.ts`, `looks.ts`, `kit.ts` | the painted shader, sky and sea, the finished picture, particles, each place's colours, model loading |
| `art/` | the models are made by script in Blender: `build.py`, `scenery.py`, `lib.py` make `kit.bin` (how: top of `build.py`) |

## Worth knowing

- Anything you must jump or avoid has to read from the running camera at 10 metres: that's what the red and white
  stripes (`lip`) at every drop are for. Check new obstacles in all five places.
- Lights are few and fixed; lamps and fires go through `Glows` in the shader, so nothing recompiles mid-run.
- In dev, `window.__idol` has the session, `step(dt)` and `startRun(seed)`; `session.auto = true` makes the bot play.

Tests: `tests/idol-hands.test.ts` (the path never crosses itself, the bot survives, trips, turns, relics, revives) and
`tests/idol-hands-crew.test.ts` (messages, dead reckoning, pace, safe spots, goals).
