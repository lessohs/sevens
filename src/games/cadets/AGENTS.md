# CADETS (agent instructions)

An arcade racer set in 2500. You're a cadet in a repulsor racer flying down a road through four worlds, dodging (hop, dive, roll, bubble)
and firing missiles at "the Exalted" (fallen superheroes). Two ways to play, as the owner asked on 24 Dec 2026: **the Daily**, one endless road a
day, the same for everyone, faster until you die; and **time trials** at normal pace against your friends' ghosts.
Stay in this folder (plus `tests/cadets*.test.ts`), except for crews (below). Everything on screen and every sound is made by code: no image, model
or audio files, and nothing borrowed from an existing franchise (names, characters, ships, logos, music). When you design a
villain, check it can't be mistaken for somebody's: we changed three for that reason.

The owner wants it bold and polished, and complained that an earlier game was too loud: keep the default volumes moderate.

## How it's put together

- `channel.ts`, `banner.ts`: all the site menu loads. `mount` fetches `game.ts` with a dynamic `import()` and copes with
  the player leaving first. Keep three.js out of these two files.
- `core/`: **the rules, pure TypeScript, no DOM, no three.js, fully tested.** Everything lives in *track space*: `s`
  metres along the road, `x` metres right of centre, `y` metres above the deck. `Track.frame(s)` turns that into the world,
  so a loop plays exactly like the flat.
  - `track.ts` segments to a ribbon; `tracks.ts` the eight events, their villains and medals, and Survival's generator;
    `course.ts` what's laid on the road (patterns with a way through); `run.ts` one run: flight, guns, score, clock;
    `attacks.ts` what villains do; `foes.ts` who they are; `craft.ts` craft, guns, perks, paint, upgrades, ranks;
    `scenes.ts` the set pieces: what each lays on the road and when; `roster.ts` who the rivals are and what they say, `rivals.ts` how they fly (`Field`), `streak.ts` the three streaks;
    `daily.ts` the Daily Run, `replay.ts` recording a run and flying it again, `director.ts` which camera when, `quality.ts` staying smooth;
    `save.ts` localStorage (`cadets:*`), medals, money, unlocks, ghosts; `bot.ts` the autopilot.
- `render/`: reads a `Run`, never writes to it.
  - `view.ts` owns the renderer; `stage.ts` builds one track dressed as its world, in steps; `action.ts` villains, bullets
    and what each event looks like; `rivals.ts` the class (one mesh, one bone each); `props.ts` obstacles; `deck.ts` the road and the marks attacks leave on it;
    `scenes.ts` runs the set pieces, `sets/*.ts` is what each one looks like; `camera.ts`; `hangar.ts` the menus' live background; `post.ts` the picture (HDR, bloom, AO, shafts, motion blur, grade).
  - `kit.ts` is the model shop (lofts, bevelled boxes, tubes) that every model is built from; `materials.ts` is the one
    material they share, with per-vertex paint/metal/glow and surface patterns; `field.ts` draws scenery by the thousand
    and finds spots clear of the road; `fx.ts` particles and beams; `heroes.ts` villains; `craft.ts` the racers;
    `sky.ts` a shader per world; `worlds/*.ts` the scenery and mood (light, haze, grade) of each world.
- `ui/`: `hud.ts`, `menus.ts`, `art.ts` (painted event cards), `faces.ts` (the rivals' portraits), `cadets.css` (all under `.cadets`).
- `audio/`: `sound.ts` effects and engine, `music.ts` a small sequencer whose layers follow the action.
- `replayer.ts` plays a tape on screen, `photo.ts` is photo mode, `ui/studio.ts` the replay's bar.
- `input.ts`: keys, mouse, controller and touch become one `Input`. `game.ts`: the loop, screens, loading, Survival warps,
  automatic graphics.

`Run` steps at 120 Hz (`DT`) and emits events (`run.emit`) into a ring; `game.ts` hands each to `sound`, `hud` and, through
the view, `action`. Nothing in `Run.step` or a frame should allocate.

## Staying smooth

- The rules tick at 120 Hz, screens don't. `core/glide.ts` draws everything that moves part way to its next tick and puts it back exactly, in play
  (`App.draw`) and in replays. **Anything new that moves goes in `Glide.each`**, or it will shudder against the rest. Nothing may read the leaned values into the rules.
- Nothing is built or sent to the graphics card mid-race: `View.whole` draws one triangle of everything behind the loading card (and in Survival's white-out).
  Whatever a race can show must be in the stage's or the action's group by then.
- The Daily's next world is made inside the warp: `makeStage` in steps of a few milliseconds (keep new work behind a `yield`), then `View.prepare` makes
  its shaders and its villains. `View.show` swaps them in at full white and keeps the old world until `prime` has drawn the new one, because the shaders
  they share would otherwise all be rebuilt with the screen frozen. The tunnel replaces the old world only once the screen is white.
- `TEMPO` in `core/run.ts` is how fast the whole game runs (the owner found full speed, then 0.8, far too fast; 0.64 since 25 Dec 2026). Turn that, not the speeds in `FLY`: the courses,
  medals and saved times are all built on those. The race clock runs at the same tempo. `FLY.answer` goes up as it goes down, so steering stays crisp.
- In the HUD, move things with `transform`/`translate`, never `left`/`width`.
- No Ctrl keys: Ctrl+W closes the tab.

## Keeping it clear

The owner asked for this on 25 Dec 2026: simpler, less clutter, smoother, slower; explosions hid the road and attacks weren't obvious. Before adding an effect
or a word to the screen, take one away.

- **Danger is one bright red, `DANGER` in `render/props.ts`, whoever sends it.** Nothing harmless on or over the road may be red, pink or orange: rails and lane lines are
  cool colours, and everything of yours (missiles, engines, bubble, bars) is white or cyan.
- An attack says where before it says when: a dark patch of road with a light edge that fills with red **from the middle out; full means now**. Zones get it in
  `deck.ts`, things that rise, fall or fly get it from `Props.mark` and `Props.lands`. A new attack must use one of those.
- Explosions are small, see-through and over in about a third of a second (`Particles.burst`). No smoke, no screen flash, no white-out. Nothing goes off round your own
  nose: that's where the road is.
- `CALM` in `render/view.ts` scales every shake and ripple; `SCENERY` in `render/stage.ts` is how bright the world's own lights are against the road's.
- The HUD shows only what you'd act on: time, how far, shield, bubble, missiles, boost, and overdrive or a streak once it's ready. Score, chain, medals and the rest are on the results
  screen. One prompt at a time, at the bottom, never over the craft. No pats on the back in flight.

## Getting past obstacles

The owner played it and found obstacles too hard to dodge, so this matters: keep them readable before making them pretty.

- **One colour, one meaning, in every world:** yellow is hop it, blue is dive under it, green is the way through (`HOP`, `DIVE`, `GO` in
  `render/props.ts`, and `.cx-warn` in the CSS). Villains' shockwaves and sweeps use the same two. Don't use those colours for anything else on the road.
- Signs: `Props.point` draws an arrow over each barrier, a painted strip that says when, and a lit lane through each wall (`gapAt`); `Hud.hazard`
  says HOP / DIVE / GO LEFT about a second ahead (`SAY.ahead`). Settings > ROAD SIGNS turns them all off. Never in a replay or photo.
- `core/assist.ts` is Settings > DODGE ASSIST: SOME (the default) leans the stick toward the gap when you're about to hit something, FULL also hops and
  dives when you've left it too late. It only changes the input, before `trim`, so replays and ghosts need nothing special. Assisted runs count.
- **Nobody turns gravity over.** The owner found it impossible (24 Dec 2026), so no villain has the `flip` attack in `foes.ts`. The code for it is still there; don't put
  it back in anyone's list unless he asks.
- `HIT.mercy` is how far into something you can be before it counts. A beam's only applies while diving, or you could fly under one level.

## Weapons and the bubble

- Space fires missiles and there are no guns ("for now", the owner). `GUNS` stays in `craft.ts` only so what people bought is kept. `MISSILE`, and
  `rack`/`reload` in `loadout`, are balanced so the bot beats every boss about as fast as it used to with guns; re-fly it after changing them.
- F is the bubble (`BUBBLE`): for a moment anything that would hit you breaks on it (`Run.parry`, called from `crash`), and shots go home. In the
  last `perfect` seconds it's a perfect parry and is ready again almost at once. A new thing that can hurt you gets this free if it goes through `crash`.
- Auto-fire (touch's default) only fires with a target, because missiles run out. With it off, touch gets a MISSILE button.

## Friends

- A **crew** is a five-letter code. `src/shared/crew.ts` (rules both sides need), `src/server/crewbook.ts` (the board, pure, tested in `tests/crew.test.ts`),
  `src/server/crew.ts` (the Durable Object and `/api/crew`), `crew.ts` here (the browser's side), FRIENDS in `menus.ts`.
- No accounts: a browser makes up an id and a secret key, and only that key can post as that id. Times aren't checked: it's for friends.
- Boards are named after tracks (seconds, with a packed ghost) and `day-N` (metres, last seven days kept). `App.share` sends whatever is better than the
  board has: after a run, on opening the game, and on joining. If it fails, it goes up next time. Nothing in the game ever waits on the server for long.
- Up to three friends' ghosts fly in a time trial (`App.gather`): the ones just quicker than you first. `target` is who the gap is measured against.
- A ghost is solid light in its owner's colour (`CraftView`'s `ghost`), a little larger with distance, thinner as you near it (`fade`). Name tags step
  aside for each other and dim under whatever you're aiming at.
- Your own line on a board comes from the save (`Crew.own`), so it's right before the server answers, or without it.

## Racing the class (resting)

The owner wanted only time trials for now, so nothing in the menus starts a race against the seven computer cadets. It all still works and is tested:
`App.fly(def, false)`, or `C.load('skyline')` in dev.

- `new Run(def, kit, 'race', tutorial, level)`: a `level` (0 Cadet, 1 Ace, 2 Legend) makes `run.field`; `null` is time attack, a hunt
  or Survival, and must fly exactly as it did before there were rivals (the medals depend on it). FLY and RACE start races on
  sprints. **Hunts have no field on purpose**: a boss's telegraphs need a road you can read, and the fight is the event.
- Each rival flies their own race against the clock, `q.true`: quick off the line, fading, so you catch them one by one. **Its
  sign against you is the only thing that decides who is in front.** `q.s`, what's drawn, is the same order with the big gaps
  drawn smaller (`RACE.ahead`/`behind`), opening out to the real gaps by the line (`RACE.open`). A nudge toward you on `true`
  (`wait`, `chase`, `lost`) fades out between 76% and 86% of the track: the finish is honest.
- They read the same obstacles, make mistakes (`slip`, `tidy`), get hit by villains, and spin when shot, rammed or swept.
- Fairness, all tested: never more than `abreast` of them in `slot` metres of road, so there's always a way through; contact costs
  no shield; `fair()` is 0 when anything solid is near, and every shove and every shot of Fuse's is multiplied by or waits for it.
- Races have their own book (`save.race`, `bankField`). They never write the solo time, medal or ghost.
- **Streaks** work in every mode: kills, spin-outs, villains and boss phases add to `run.chain`; a wreck empties it but not the
  slot (`run.held`). What a streak itself destroys doesn't count toward the next. A first-time prompt is shown until the
  streak has been used once (`save.told`).
- After changing pacing, fly whole races headless at every level with good and bad pilots before trusting it: the bot at any
  skill flies far better than most people, so also try one that never boosts and one whose stick is wrong half the time.

## The Daily

- One endless road a day: `dailyFor(n)` for the day, `dailyStage(D, k)` for each ten-kilometre stretch, built by `survivalStage` plus the day's twists.
  `n` comes from the player's own calendar (`dayOf`). **Changing anything these read changes every day's road**, so friends on different versions fly
  different ones. Do it knowingly.
- It ends when you do. `CLIMB` is the difficulty: faster with every kilometre, harder hits every stretch, a shield that mends slower and slower.
  Measured with simulated players: about 2½ minutes for a struggling one, 6 for a new one, 9 to 11 for a strong one. Real people do worse than bots.
- Medals are distances (`REACH`), the same every day. It has its own book in the save (`DailyBook`, metres). `save.survival` is the furthest ever.
- A go counts for the day it was started on. The row of days is worked out from the log, so a wrong clock can't spoil it.

## Replays

- A run is deterministic, so the tape is only inputs. **Whatever changes a run must go through `Run.step`'s input or `Tape.stage`**, and inputs
  are `trim`med before the simulation sees them. Nothing in `core/` may use `Math.random` or the time of day.
- After a run the tape is flown once out of sight (`faithful`) and REPLAY only appears if it ends exactly the same. If the button stops
  appearing, something outside the inputs is touching the run. (The dev hook's `jump`, `scene` and `foe` do, on purpose.)
- `direct` plans the shots from what happened; `render/director.ts` stands the cameras. Anything that takes the camera sets `view.guide`.

## Staying smooth

- `Governor` (pure, tested on made-up machines) turns sharpness while flying; the graphics level only ever changes behind the loading card.
  Loading ends with a few timed frames (`view.probe`): hopeless means rebuilding one level down there and then, plenty to spare means a level
  up next time. What it learns is in `cadets:tier`. Change sharpness before drawing a frame, never after: resizing wipes the canvas.
- Low has no baked reflections and Low and Medium no multisampling: the last pass smooths edges. Both are the big savings; keep them.
- A controller's B is an Escape sent to `window`, where listeners run in the order they were added. That's why `channel.ts` holds a place
  in the queue (`claim`): without it B leaves the game from every menu.

## Set pieces

Ten scripted disasters, one or two per track (`TrackDef.scenes`), and one on most Survival stages (`sceneFor`).

- **Rules and picture are separate.** `core/scenes.ts` lays ordinary course items (hurdles, beams, pillars, pads, cells) that carry a
  `scene` index and a `live` time; `render/sets/*` draws whatever is supposed to have put them there. The bot, rivals, near
  misses and prompts need no special cases beyond `run.looming(i)` ("about to land there").
- **One clock.** `scene.t` is seconds from the moment it hits (0). Before that it's worked out from how far away you are, at
  `SCENE.pace`, so it always lands `SCENE.hit` metres in front of you however fast you come; afterwards it runs in real time.
  Everything in a show is a function of `t`, so ghosts and medals stay fair. Nothing random may touch the rules.
- `run.gone[i] === 2` is asleep: not solid until its `live` time. Marks are painted on the deck for `SCENE.mark` seconds first.
- No villain walks on during one (`run.busy`), and sidekicks clear off. `Field.caught` catches one of the leading rivals.
- **To add one:** a `SceneId` and a row in `SCENES` (the banner, what to do about it, `lead`, `len`, `lay`), a `Maker` in `render/sets/`
  listed in `MAKE` and given `ROOM` (circles kept clear of scenery so it can be seen), a voice in `sound.ts`'s `scene()`, and a spot on a
  track that `roomFor` accepts. In a show use the `Cue` (`blast`, `dust`, `chunks`, `pass(t)`, `ramp(a, b)`); list in `own` the item
  kinds you draw yourself. `tests/cadets-scenes.test.ts` flies every one at several speeds and lines and fails if any can't be
  got through, isn't marked in time, or plays differently twice.
- After moving one, or adding one to a track with medals, re-fly the bot and check gold. Only ever make a medal easier: saved
  times are re-judged against the table.

## Tuning

`FLY` (flight), `HIT` (damage), `BOOST`, `OVER` (overdrive), `COMBO`, `SCORE`, `CLIMB` (Survival's ramp) in `run.ts`; `ATK` in
`attacks.ts`; `GAP`/`PACE` in `course.ts`; `PAY` in `save.ts`; `RACE` in `rivals.ts`; `STREAK` and `STREAKS` in `streak.ts`; `SCENE` in `scenes.ts`; `CAM` in `camera.ts`; `TIERS` in `post.ts`; `Q` in `quality.ts`; `CUTS` in `director.ts`; `TAPE` in `replay.ts`; `PAR` in `daily.ts`.
Speeds are m/s; the HUD multiplies by `KPH`.

## Adding things

- **A track:** a `TrackDef` in `TRACKS` (order is unlock order: each world's sprint then its hunt). Write `segs` like pace
  notes. The tests insist it's smooth, never crosses itself (34 m), and that the bot finishes it. Fly the bot, set gold
  about 4% over its best, silver near what steady cruising gets, bronze well past that.
- **A villain:** `FoeId` and `FOES` in `foes.ts`, a look in `HEROES` (`heroes.ts`: a build, a suit, a silhouette nobody else has,
  a cape, a stance), and add it to a track's `fights`. A **new attack** is an `AttackId`, a case in `attack()` that spawns
  bodies and zones with a telegraph of about a second, `run.busy` for as long as it needs your attention, how the bot
  avoids it (`bot.ts`), its look (`props.ts`/`action.ts`/`deck.ts`), a sound, and a pose. `every attack can be dodged` must pass.
- **A rival:** a row in `RIVALS` (their numbers are their personality), a face in `ui/faces.ts`. Lines at most 52 characters.
- **A boss:** the same in `BOSSES`, with `phases`.
- **A craft:** `CRAFT` in `core/craft.ts` and a branch in `craftShape` (`render/craft.ts`): hull, engines (`engine()` + `jets`), guns,
  wingtips. Bones 1–6 are ailerons, air brakes and engines.
- **A world:** `WorldId`, a `worlds/<id>.ts` generator with two moods, a sky shader, a deck style, a `SKINS` row in `props.ts`, `AIR`
  in `action.ts`, a song in `music.ts`, a palette in `ui/art.ts`. Place scenery with `Placer.clear` using its real radius times
  its scale (`clearAlong` for long things), or it ends up standing in the road.

## The picture

- `materials.uber({ beds })` is layered rock: ledges, fissures and glowing seams in the world's own colours. `windows: 'rooms'` works out a real
  room behind every lit window (the lowest tier gets `true`: lit panes only); each building's seed picks one of four kinds of front.
- Things that move without costing anything (shoals, rays, tugs, tumbling rocks, traffic) are ordinary `Field`s whose movement is in `vert`.
- `fx.ts`: `burst` is any explosion, `wreckage` what a big kill leaves (blasts in sequence, burning pieces). The last argument of `add`
  is a delay. Explosions stack up fast at 200 m/s: when several go off together, make each one small.
- There's one lamp (`Action.flash`). It dims itself near the camera and won't leave a fading blast for a muzzle flash.
- The camera may glance at anything, but `keep` (`camera.ts`) never lets the craft leave the picture.
- `materials.uber({ calm: true })` caps the sun's glare. The road uses it: a white-hot road hides what's on it.
- Your craft shows its shield (`CraftView.wear`, `Action.damage`).
- A villain's entrance over your head is only drawn: in the rules they start far up the road and can't be hit yet.

## The heads-up display

Every part has its own patch of screen: announcements at the top, the target's name right of the brackets and damage left of them,
pats on the back under the craft's nose, prompts below that, the slipstream bar at the very bottom. `hush` in `hud.ts` is the
priority: a prompt beats an announcement, which beats a callout (`RANK`); when it's busy there's one name and one number.

## Gotchas

- **Never change three.js's shared `ShaderChunk`**: other games use the same copy. Extend through `materials.uber`.
- `pow()` of a varying that can dip below 0 is NaN and shows as black dots: multisampling reads just outside the triangle.
  Clamp first. Per-instance values used in hashes must be `flat varying`.
- Worlds, `Action`, craft and the hangar each `mats.fork()` so they can dispose their own materials. Anything you make goes in
  a world's `own` list or its `dispose`. After changes, check that repeated quit/load keeps `info().geos` flat.
- `prefers-reduced-motion` turns down shake, flashes and the beat, and turns off impact frames. Don't add full-screen strobes.
- `requestAnimationFrame`'s clock can be behind `performance.now()`: the loop clamps dt at 0.

## Testing

`npm test` runs `tests/cadets.test.ts` (sums), `tests/cadets-sim.test.ts` (flying) and `tests/cadets-race.test.ts` (the class, streaks), `tests/cadets-scenes.test.ts` (set pieces), `tests/cadets-daily.test.ts` (dates, medals, old saves),
`tests/cadets-replay.test.ts` (replays, cameras, automatic quality), `tests/cadets-assist.test.ts` (dodge assist, lanes through walls), `tests/cadets-glide.test.ts` (even motion at any frame rate), `tests/cadets-parry.test.ts` (missiles, the bubble).

In `npm run dev`, `dev.ts` puts `window.__cadets` on `/play/cadets` (never in the built site). `?tier=low|medium|high|ultra` pins the
graphics level, `?bot` turns the autopilot on. With no graphics card, hold the loop and draw single frames:

```js
const C = __cadets; C.hold(); await C.load('skyline'); C.bot(true);
await C.load('skyline', true);           // the time trial (without `true`: against the computer cadets)
C.jump(4200); C.go(3); C.draw();        // jump to 4200 m, fly 3 s without drawing, draw one frame (returns draw calls)
C.foe('volta', 'strikes'); C.go(3); C.draw();
C.scene(0, 1000);                       // wind the track's first set piece back and stand 1000 m short of it
await C.daily(12);                      // day 12's endless road
C.hangar(2);                            // the menus' background
```

Always try real keys and touches too: the hook drives its own clock, so it can't see bugs in the real loop.
