# BOYS DAY (agent instructions)

An endless co-op zombie road trip for 1–8 players, in the spirit of Zombie Highway, RV There Yet, PEAK and CoD Zombies.
A group of Queen's students (Kingston, Ontario) wake up in a paintball arena after a huge night out. The apocalypse
started while they were blacked out. They drive a battered city bus down a long, chaotic highway from pit stop to pit
stop, each one a new world, painting zombies as they go. A roller coaster: chaotic and crazy at times, with the chance
to chill. There is no finish line: the run ends when the bus is wrecked, and the score is how many pit stops you made
it through. Cartoony and silly, spooky but never grim.

Read `src/games/CLAUDE.md` first (the plug-in rules: stay in this folder, `three` only, scoped CSS under `.boys-day`,
controllers, cleanup, names via `textContent`).

## The run

**A run is a chain of legs.** Each leg is its own map (`makeRoute(seed, leg)`): a long highway over the hills
(`ROAD.legMin` and up: five minutes and more at the wheel) to a **pit stop**, then a **gate**. Pull into the ring and the
stop is cleared (the horde melts away, everyone's paid, the bus gets patched, the gate opens); hop off (E/Ⓐ) and chill,
climb back aboard and drive on through the gate into the next leg, where every screen rebuilds the world
(`Session.enterLeg`). Zombies get tougher and more numerous with every leg and wave; nothing caps it.

**Stops are generated** (`checkpoints.ts`, `checkpointOf(seed, leg)`): a place × a biome × a twist (`CHECKPOINT_COUNT`
combinations). `stopKind(n)`: every leg ends at a pit stop (`rest`); every third (`n % 3 === 2`) is **under siege**
(`boss`): the big one (`BOSS`, zombie kind 4) walks in for the **keg** (`KEG`, `run.keg`) with the horde all round
(`HORDE.near`/`far`); put it down and it's a pit stop like any other. The first stop is the driving range, where the
first ball you hit wins the **club**, and **Gordie** hitches a ride at the first stop you clear (he shoots from the aisle).

**The drive is the point, and it's a roller coaster** (`WAVES`, `waveStep`, `waveRate`): a quiet start to each leg
(`RUN.legCalm`), then round and round a **lull** (a few stragglers: time for the bong), a **build** ("HORDE INCOMING")
and a **surge** (everything at once), each wave bigger than the last. Zombies come out of the scenery beside the road
ahead (`HORDE.ahead`/`off`; some stand right in it to be yeeted), run to **cut the bus off** (`HORDE.lead`) and
**leap** onto its sides (from their kind's `reach`; zombie state `leap`). **There aren't many, and each takes some
killing** (`ZOMBIE[k].hp`, `HORDE.chew`: one hanging on really hurts; it takes a battering to knock one off).

**Twenty kinds** (`ZOMBIE`, `Z_KINDS`, `ZTrait`; looks in models.ts `Z_LOOK`), unlocking as the legs go by (`unlock`,
`kindsFor`), each introduced once with a tip (`Z_TIPS`): shamblers, sprinters, chonks, leapers, the big one, crawlers
(low), screamers (shriek and everything near goes wild, `SCREAM`), bloaters (burst when they die, `BLOAT`), riot cops
(`armor`), pouncers (leap from way out), spitters (hang back and spit acid, `SPIT`), linebackers (charge and ram,
`CHARGE`), wall spiders (climb onto the roof), lurkers (lie in the road playing dead, state `lurk`, then go for the
windscreen, `LURK`), burners, medics (heal the rest, `MEDIC`), clowns (jink about), brutes (drag the bus down, `DRAG`),
gremlins (in gangs, `PACK`) and wraiths (unseen until they're on you, `GHOST`). **Jump scares** (`SCARE`, fx `scare`):
in a build or a surge something lands on the windscreen (side 0) or at a window out of nowhere: a screech, a jolt,
the screen's edges flash red. **Zombie Highway rules on the move** (`CLING`): the ones hanging on pull
the wheel toward their side (`pullOf`) and **lean** the bus (`stepLean`); past `tipOf` it **rolls** (everyone hanging
on is thrown clear, the bus lies there for `run.down`), and `CLING.rolls` rolls end the run. **Scrape them off** by
brushing something solid (`scrapeSide`): wrecked cars are solid, so they're the hazard and the cure. On the road too:
stacks of **red barrels** (`Pickup` kind `boom`, `BOOM`: shoot them or ram them and everything within `BOOM.r` flies,
riders included; rammed, the bus feels it) and **barricades** right across the road (`planks`, `PLANKS`: floor it),
burning wrecks (`FIRE`), fallen trees, boulders, potholes and mud (`Hazard`), scrap, gas cans and repair kits.

**The autopilot** (`autopilot` in route.ts, `AUTO`; P, or View/Select off the wheel): anyone aboard can switch it on
(`run.auto`, the host's `Director.setAuto`); it frees the driver's seat, follows the road at a cruise, picks a lane round
whatever's blocking it and pulls up in the pit stop's ring. Taking the wheel switches it off. With nobody driving, the
host's screen moves the bus (on autopilot, or rolling to a stop). It **won't do the trials**: it hands back the wheel
`TRIAL.warn` road points before one and won't switch on in one (`Director.trialAhead`).

**Every leg has a trial** halfway along (route.ts `Trial`, `TRIAL`, `trialKind`: the lake on leg 1, the trestle on
leg 2, the canyon on leg 3, then any but the last one), shaped into the road's heights (`shapeTrial`) and the land
(`trialGround`), drawn by `trials.ts`:

- **The lake** (`water`): the road dips under a lake for a couple of hundred metres. The bus won't go in until it has
  `TRIAL.water.need` floaties (`run.floaties`: pink rings by the road before it, some off in the scenery, some round the
  shore; driven over, or picked up on foot, never shot). Strapped on (you see them on its sides), it floats: slower,
  bobbing (`FLOAT`), and you can paddle anywhere on the lake.
- **The trestle** (`rail`): a timber deck barely wider than the bus up and over a ridge, the gorge far below. Drive off
  the edge and the bus falls (`FALL`: the host takes the damage, the bus is winched back up behind). Once you're on it a
  zombie train (`TRAIN`, `run.train`, road distance) comes up the line behind you and hits a bus that dawdles.
- **The canyon** (`gap`): the bridge is out. A ramp up to the lip; with all three **plane parts** (`PARTS`, `run.parts`;
  one crate off the road on every leg, bolted on where you see them: a propeller, wings, a tail; `hasWings`) the bus
  flies over (`launch`, `airStep`, `carry`: you need a run at it). Without them it drops in. Or hop off and stand at the
  **winch** (`WINCH`, `run.bridge`) until the old drawbridge comes down, with the horde coming.

Crossing a trial pays everyone. You can **hop off anywhere** the bus has stopped (to grab a floatie or a part, or crank
the winch), as far as `FOOT.leash` from the bus. The driver's screen does the trials' physics (`Session.trialDrive`,
`floorAt`) and sends the bus's height while it's in the air or afloat (`bus.y`) and `do: fall`; the host does the rest.

**The pit stop** (route.ts `SHOP`, `RANGE`; world.ts `shop`/`range`/`pond`): a **shop** you walk into through its door
(four walls of `Obstacle`s, a level pad in `groundAt`), Chuck behind the counter; E/Ⓐ at the counter opens its shelves.
A **driving range** off one end (flags at `GOLF.flags`) and a **pond** off the other (a basin in `groundAt`) with a
dock. Golf and fishing are played for real in the world (`pitstop.ts`): on the mat, look down the range and hold to wind
up the swing; the ball flies, bounces and rolls over the real ground (`teeOff`, `ballStep`) and pays by distance and how
close it stops to a flag (`golfPay`). On the dock, hold to wind up a cast (`castFar`), wait for the bobber to dunk,
strike, then reel against the fish (`fishStep`); land it and you hold it up. The slot machine is by the shop door.
None of it opens until the stop's cleared (`run.done`).

**Biomes** (`BIOMES`, with a look each in `sky.ts` `LOOKS`): the sky, sun or moon, fog, weather, ground colours,
scenery and the post grade all change, and each names the `Shape` of its land (`terrain.ts` `shapedFor`: rolling
hills, ridges and gullies, dunes, or a plain). **Twists** (`TWISTS`): a bigger horde, better pay, a storm, and so on, with a note on
the leg's title card.

**On the bus**, everyone is in first person. One player drives from the cab (C/View: chase camera); the wheel is
first come (F/Ⓨ at the front). The rest walk the aisle (`Spot`), climb the hatch to the roof deck (Space/Ⓑ) and shoot
out of the windows (`wallHit`). At the back: the **bong** and the **cooler** (E/Ⓐ: heal a bit; the bong warps the
picture, beers sway the camera) and the **card table** (`HANG`, `hangAt`). B/D-pad↑ opens the **bus store**.

**On foot** (`FOOT`, `stepFoot`, `hopOff`, `hopOn`, `canBoard`): zombies within `HORDE.chase` go for walkers and
bite. Your health is yours (kept on your own screen); it comes back on the bus. At zero you're **knocked out**: hauled
aboard, out for `FOOT.ko` s, and you drop `RUN.koLoss` of your scrap. Stray too far (`FOOT.left`) and you're hauled
aboard too. Everyone on foot when the bus goes through the gate comes with it.

**Scrap is personal** (`run.cash[place]`, by place in the crew): kills, pickups, barricades, the pit stop's
amusements and clearing a stop pay it. Spend it (`priceOf`/`buy`, indices in `BUY` up to `BUY_MAX`) in two places
(`pitOnly`):

- **the bus store**, on the road: what you need right now: grenades, bandages, duct tape (`REPAIR`).
- **Chuck's shelves** at the pit stop (`buy(…, atPit)`; the director only allows it parked at a cleared stop): a full
  overhaul and a full tank (`PIT_SHOP`), `UPGRADES` (armour, snow plow, engine, tank, hoppers, pitchforks), `COMFORTS`
  (a roof couch, a boombox, a rooftop BBQ: bolted on where you can see them, `showBusParts`), the guns (`GUN_COST`; the
  run hands them out anyway, `ownsGun`), `KITS` (a red dot, a long barrel, a speed loader) and `FITS` costumes
  (roster.ts; `dressed` puts one on).

Or gamble it at the card table: **blackjack** against the dealer (`cards.ts`, `BLACKJACK`, `bjPay`) or **Texas
Hold'em** against the rest of the crew (`poker.ts`, refereed by the host: up to six seats, blinds, four streets,
fixed limit with a bet and three raises, all-ins and side pots).

**Guns** (Q/D-pad→ switches): the Marker, the Splatter Shotty (pellets), the Paint Minigun, the Long Tom (slow,
hits hard, flat) and the Balloon Launcher (lobbed, splash). **Paint grenades** (G/D-pad↓, `NADE`): you start with a
few, get more each leg, and buy them on the bus. **Space jumps** on foot (`FOOT.jump`, `stepJump`).

**The world is streamed** (world.ts `CHUNK`): a leg is too long to build at once, so the ground (square tiles, each
built by the stretch of road nearest it), the road ribbon, the scenery, the hazards and the pickups are built a stretch
at a time round the bus (`World.update(…, roadIndex)`, one new stretch a frame) and thrown away behind it. Everything
on a `Route` carries the road point it's by (`i`). The pit stop, the gate and the arch are built once. Collisions only
test what's near (`nearby`, obstacle buckets).

**Smooth and pretty**: each stretch is built a bite a frame (`Chunk.todo`: a few ground tiles, then the road, the
grass, the scenery…). The session watches real frame times and drops the drawing resolution when a machine can't keep
up (`RES` in session.ts), raising it again when it can; the HUD only writes to the page what changed and the minimap
redraws at 20 Hz. "Fancy" is multisampled (smooth edges through the glow), and the moon's shadow box moves in whole
texels so shadows don't crawl. Grass sways and smoke rises in their shaders off one clock (world.ts `swaying`,
`rising`); the bus kicks up dust at speed (fx.ts `dust`). "Fancy" also has ambient occlusion (`GTAOPass`), ACES tone
mapping, soft shadows, light shafts from the moon and film grain (post.ts `GRADE`), and steep ground is bare rock.

## The fun layer (added on Shota's site)

- **The look** (post.ts): a comic-book finish on "Fancy": the `INK` pass draws black ink lines where the depth jumps
  or the surface turns (reading the AO pass's depth and normals), lifts the darks into bright cartoon colour, squeezes
  the light into bands and puts halftone dots in the shadows (`COMIC`). The grade adds comic action lines at speed
  (`uRush`), an impact flash (`uFlash`) and the disco wave's colour spin (`uDisco`). Kills burst in paint with a comic
  word on a starburst (`Session.noticeKills`, `Hud.comic`); the bus has a neon underglow and light strips (neon.ts).
- **Combos** (rules.ts `COMBO`, `comboTier`): the crew's kills chain within `COMBO.window`; the director pays a tier
  and sends fx `combo`; every screen counts its own chain for the HUD.
- **Nitro** (`NITRO`): kills and yeets fill a meter on each screen; the driver burns it (Shift / L3) for more power
  and flames out the back.
- **Chaos waves** (`CHAOS`, `chaosOf`): every wave after a leg's first picks a rule from the seed, the leg and the
  wave, so all screens agree with no message: big heads (`Horde.headScale`), disco, low gravity (paintballs and
  jumps), paint storm (no ammo used, three times the pellets), turbo bus. All of them are local, so none can desync.
- Sound: a volume slider on the menu and the pause screen (audio.ts `volumeSlider`, kept in localStorage).
- Tests: `tests/boys-day-fun.test.ts`.

## Files

| File | What |
| --- | --- |
| `channel.ts` | the channel (id `boys-day`, order 35) |
| `game.ts` | the app: menu (solo / host / join), lobby, starting runs, leaving |
| `session.ts` | one run on this screen: legs, the bus (and the autopilot), walking on and off it, the pit stop, guns and grenades, the hangout, the stores, the card table, HUD, pause, the end |
| `director.ts` | the host's referee, pure: stops and legs, waves and sieges, zombies (cutting the bus off, leaping on, chasing walkers), barrels and barricades, wallets, the stores, fuel, potholes, Gordie, pickups, the autopilot switch |
| `poker.ts` | Texas Hold'em, pure: the host's referee, side pots, and the table it sends everyone |
| `rules.ts` | pure rules and every tunable: the bus, walking on it and on foot, `JOBS`, `RUN`, `UPGRADES`/`BUY`/`pitOnly`, `GUNS`, `NADE`, `HANG`, golf (`teeOff`, `ballStep`, `golfPay`) and fishing, cards (`pokerScore`, `bjTotal`), zombies, `WAVES`, `BOOM`, `PLANKS` |
| `checkpoints.ts` | the stop generator, pure: `BIOMES`, `PLACES`, `TWISTS`, `stopKind`, `checkpointOf` |
| `route.ts` | a leg's map, pure: road, the pit stop (shop, range, pond) and its sites, gate, props, obstacles, hazards, pickups; `groundAt`, `hazardAt`, `solids`, `nearby`, `autopilot` |
| `terrain.ts` | the hills, pure |
| `roster.ts` | the boys you can play as, pure: `BOYS` (looks follow their Royal Degeneracy cards), `castBoys` (your pick, or somebody nobody picked) |
| `net.ts` | the messages and `readMsg` (checks every message's shape), `takeWheel` |
| `sky.ts` | the sky that outlives the legs: shader dome (stars, aurora), sun/moon, lights, fog, weather; a `Look` per biome |
| `world.ts` / `models.ts` | three.js: a leg's ground, road and scenery (streamed a stretch at a time), the pit stop, the gate; the bus (with the bong, cooler and card table), beans, guns, the horde (sprinting, leaping, hanging on), paintballs and splats |
| `pitstop.ts` | golf on the range and fishing off the dock, played in the world |
| `trials.ts` | the trials, drawn: the lake's water (its own shader), the trestle with its rails, ties and timber legs, the train, the canyon's ramp, broken girders, drawbridge and winch |
| `fx.ts` | fireballs, smoke, dust and flying junk (barrels going up, barricades coming apart, the bus's wheels) |
| `assets.ts`, `art/` | the Blender models: `art/build.py` builds `art/boys-day.glb` (see `art/README.md`); `assets.ts` loads it and hands out geometry by name (`art('z_head')`), with the old code-built shapes as the fallback |
| `post.ts` | bloom, shadows and the grade ("Fancy") or straight to the screen ("Fast") |
| `cards.ts` | the card table's screens (blackjack, Hold'em): DOM with real buttons |
| `hud.ts`, `minigames.ts` (the slot machine), `input.ts`, `audio.ts`, `banner.ts`, `boys.css` | HUD (the wave, the autopilot), minimap and the leg title card; the slots; keyboard/mouse/pad; synthesised sound; the channel art; styles |

Tests: `tests/boys-day-trials.test.ts` (the trials: their order and shape, floaties, parts, the autopilot handing back, the train, the winch, flight distances, the wire) and `tests/boys-day.test.ts` (legs are deterministic, long and drivable; the autopilot drives whole legs without
hitting anything and parks; stops and the pit stop's layout; on-foot movement and boarding; bites and knock-outs;
waves; leaping and yeeting; barrels and barricades; wallets and both stores; guns and grenades; golf physics; blackjack,
Hold’em (its own file: side pots and 400 random hands that must balance); bus physics; the wire format).

Lights: the bus's headlight and cabin light and the sky's lights are added once at the start and live for the whole
run (`Sky` is never rebuilt; a new leg changes colours and intensities). Never add or remove a light mid-run (every
lit shader recompiles). Every gun's viewmodel is built at the start and shown in turn for the same reason. In dev,
`window.__boys` is the app and `__boys.session` the run (`__boys.session.director` on the host).

## Netcode

In the lobby everyone says who they'd like to be (`pick`); the host casts the crew when it starts the run and `start`
carries the result (`boys`, by place in the crew).

The party relay only forwards messages, so the **host's browser referees** (`Director`, and `Poker` for the card
table). The **driver's browser moves the bus** (`bus` at 15 Hz, tagged with its leg `l`; a pose from another leg is
dropped); with nobody driving the host's does (the autopilot, or rolling to a stop). Everyone sends where they are with their aim (`aim`,
8 Hz: on the bus a `Spot`, off it `l: 2` with world x/z). The host sends zombies plus effects (`z`, 10 Hz) and the
run with this leg's taken pickups (`run`, 3 Hz and on change). Players batch shots, hits, grenade hits, pickups and
swings into one `act` a tenth of a second; `do` (knocked out, toke, drink, autopilot on/off, a fall), `mini`, `bj`, `buy` and
`poker` go to the host. Hole cards are sent to their owner alone (`party.send(data, toId)`); the table
(`table`) to everyone. Hits and blackjack results are claimed by the player and sanity-checked by the director
(bounds, alive, in reach): it's co-op among friends, the checks stop a broken client, not a cheat.

## Next iterations (ideas, not built yet)

- More to do at a pit stop (horseshoes, a swim), more boss kinds; other players' golf balls in flight.
- The longboard ride: a downhill section through the Queen's campus.
- Late joining mid-run; a ready check in the lobby; touch controls.
