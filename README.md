# Farm Adventure

A 3D web game set on the family farm in the Arkansas Ozarks. Phase 1 is the
environment: the real terrain, creeks and bluff lines, built from USGS survey
data, with a free-fly camera and an automatic tour.

## Run it

```bash
npm install
npm run dev
```

Open the URL Vite prints (usually http://localhost:5173).

### Playing together

Run `npm run dev -- --host` on the Mac and open the Network address it prints on the other devices on the home Wi-Fi: everyone is in the same farm, each as a different family character. Race courses and drone time trials can be raced head to head. See `docs/multiplayer.md`.

### Controls

You start as a character next to the farmhouse, looking west at the house pond.

| Keyboard / mouse | Controller (Xbox, PlayStation, Switch Pro) | Action |
| --- | --- | --- |
| Click, then move the mouse | Right stick | look around (Esc releases the mouse) |
| W A S D / arrows | Left stick (tilt a little to walk) | move, relative to the camera |
| Shift | LT or L3 | sprint (fly fast when flying) |
| Z | R3 | walk / run toggle |
| C | X | crouch |
| Space | A | jump; in water, kick up to climb out |
| Space twice quickly, or F | A twice quickly, or Y | fly on / off, like Minecraft creative |
| Space or E / Q or C (flying) | A / B (flying) | fly up / down; flying down onto the ground lands you |
| Scroll | LB / RB | camera distance |
| 1-9 | D-pad | animation tests: dance, interact, roll, pick up, kneel, sit, push, drive, fall |
| G | | debug view: skeleton, capsule and nearby colliders |
| V | Select | free camera (the phase 1 spectator fly-through) |
| T | | tour |
| R | Start | respawn |

On a phone or tablet you get a joystick, Jump and Fly buttons (plus Up/Down while flying), and you drag to look.

Share a specific view by adding `#cam=x,height,z,yawDeg,pitchDeg` to the URL (opens the free camera),
e.g. `#cam=-60,50,330,95,-12` looks at the west bluff line. Start the character somewhere else with
`#at=x,z,yawDeg`, e.g. `#at=-283,-628,90` drops you in the house pond.

### The character

- Model and animations: Quaternius's CC0 Universal Animation Library mannequin
  (`public/models/mannequin.glb`, credits in `public/models/CREDITS.md`).
- Physics: Rapier (`@react-three/rapier`). The character is a capsule moved by Rapier's kinematic
  character controller (`src/player/motor.ts`). It collides with the terrain heightfield, buildings,
  tree trunks, bluff rocks and hay bales (`src/physics/colliders.ts`).
- Bluffs: you can walk up slopes to 33°. Steeper ground (the bluff faces) blocks you, ready for the
  climbing mini game.
- Water: ponds get a bowl carved under them at load time (2-4 m deep) so you can swim
  (`src/world/water.ts`); creeks are shallow enough to wade.
- `npm run check:character` runs the controller headless against the real farm data
  (speed, jump height, swimming, barn wall, bluff, flying, forest).

### Family characters

- Pick who you play with the **Player** menu at the top, or press **P** to cycle. The choice is
  remembered; `#char=cora` in the URL picks one too.
- Each character is built by `npm run models:characters` (`scripts/build-characters.sh`), which runs
  Blender headless as a Python module with MPFB 2 (MakeHuman for Blender) to make a seamless child
  body, then adds clothes, hair, braid, headband, eyes and brows (`scripts/blender/build_character.py`).
  First run downloads about 450 MB into `.cache/` and needs Python 3.13. Free and offline after that:
  no AI or paid service. MPFB's bodies are CC0.
- Each gets a copy of the mannequin's skeleton with its own bone lengths, so every animation works on
  every character (`src/player/characters/retarget.ts` keeps the clips' rotations and scales the hips'
  movement). The physics capsule stays the same.
- Look at them side by side with `?characters` (add `&clip=Walk_Loop` or `&t=0.5` to pick a pose).
### Trampoline

Amirah's trampoline is on the porch-side lawn east of the farmhouse (`src/world/trampolines.ts`; the
spot is a placeholder until we know where the real one stands). Jump on with Space and you
bounce on your own. Press Space just before you land to go higher (up to about 5.5 m; the shadow
ring under you turns green when a press will pump), and C to stop on the next landing. Double
taps near it don't switch on flying (F still does). An invisible soft net keeps you over the mat.

Tricks (`src/games/trampoline/tricks.ts`, pure maths): press Space on the way up to flip (pull
back for a backflip). Hold Space to stay tucked and spin fast, let go to open out and slow down;
an open body stops at the next upright. Sideways on the stick (A / D) in the air twists. Q (pad B)
is a seat drop. Each landing is graded by how far from upright you are: clean, wobbly (a smaller
next bounce and arms out) or a flop (sit-down landing, small bounce). The sign west of the mat
picks who's bouncing (saved in the browser):

| Level | Pump window | Clean / wobbly | Notes |
| --- | --- | --- | --- |
| Little bouncer | 0.45 s | always clean | flips finish themselves (the old behaviour) |
| Normal (default) | 0.30 s | within 30° / 70° | |
| Pro | 0.20 s | within 18° / 60° | no pump ring |

Games around the mat: **Trick streak** (60 s; clean landings grow a multiplier to x3, repeats
score half then nothing, a wobble or flop ends the streak), **Sky stars** (bounce through ten stars
from 1 m to 5.4 m in 60 s), **Copy me** (land the called tricks in order, one more each round;
misses spell T-R-A-M-P) and the 30-second **flip challenge**. Every landing emits
`trampoline:trick`. `npm run check:trampoline` checks the bounce and tricks headless,
`npm run check:games` the games.

### Tree swing

A rope swing hangs from the big broadleaf on the porch-side lawn (`src/world/swings.ts`): the limb grows
north-east, the plank seat swings south-east, away from the trampoline. One start ring beside it
opens a card with three tabs: **Free swing** (no score), **Swing Jump** (three jumps, best one counts;
Bronze 3 m, Silver 4.5 m, Gold 6 m, Sky 7 m) and **Shoe Kick** (five boots at a hay bale stood on end:
on top 3 and the bale moves back 1 m, side 2, within 1.5 m 1). The card also has Easy / Pro (X):
Easy takes any pump in the outer half of the swing, caps at 75 degrees and lights the seat green when
it's time to let go; Pro wants pumps right at the turnaround, goes higher, and past 86 degrees the
rope goes slack and drops you.

| Keyboard | Controller | On the swing |
| --- | --- | --- |
| ← / → | LB / RB | switch tabs on the start card |
| X | X | Easy / Pro on the start card |
| Space | RT (or flick the stick) | pump, at the end of each swing |
| Enter | A | let go (Shoe Kick: kick your boot) |
| Space | A | flip in the air after letting go (hold to tuck, pull back for a back flip) |
| C | B | drag your feet to slow down |
| E | Y | get off (Free swing) |

The pendulum (`src/games/swing/pendulum.ts`) uses the game's gravity, so the swing and the flight
agree; the rider (`rider.ts`) seats the character like a vehicle seat and hands the seat's speed to
the motor's `ballistic` flight when you let go. `npm run check:swing` checks it all headless,
`tests/e2e/swing.spec.ts` in the browser.

### Cross the Creek

Hop the slippery stepping stones over the pool just upstream of the west ford (`src/games/creek/`).
Stand on the ring on the east bank and press E. Q / E (pad LB / RB) lean to keep your balance: the
curved meter at the bottom shows which way you're tipping. Space / A hops to the next stone,
Shift+Space / LT+A long-jumps past one, A / D or the left stick picks the line, C / X crouches for
grip. While you're on the stones those keys only balance and hop: no camera zoom, flying, emotes or
character switching. Falling in only costs time: you splash under, bob up spitting water, swim back to
the last big rock, haul yourself out and shake off like a wet dog (Little Splasher springs you straight
back onto the rock with a somersault). Levels: Little Splasher, Creek Walker, and Shale Master (tippy
and sinking stones, gusts, ring the bell and cross back). Crawdads on the stones (Walker and Master)
take a second off. Your best crossing on each level is saved as a see-through ghost you race next time.
The same ring has a second tab, **Crawdad Catch**: a minute hopping back and forth (S / stick back
turns round, the stick hops over to the other line) catching crawdads that keep turning up; a golden
one counts 3. With others in the shared farm, Cross the Creek is a side-by-side race: whoever
presses E at the ring in the join window gets their own lane of stones (up to 4, 3.8 m apart), one
Go and placings at the end. `npm run check:creek` plays every level and mode with bots headless;
`tests/e2e/creek.spec.ts` in the browser.

### Rocks at the big pond

Rock throwing is on the west bank of the big pond (`src/games/rocks/`, scene in `src/scene/RockPond.tsx`).
Press E at a pile to pick up five flat stones (skipping) or five big rocks (chucking). Hold right mouse /
LT to aim (the arc shows where it first meets the water), hold left mouse / RT and let go when the throw
is full, mouse wheel / LB-RB tilts the stone (about 20 degrees skips best), C / X crouches for a lower
throw. The "Rock help" sign (E) switches Easy / Normal / Pro. Three games start from one ring on the bank, as tabs
on its card: Skip it, Knock the cans and Big splash. Each run gives a mission for bonus points; Knock the
cans has a Hot hand meter (3 cans in a row = double points for 8 s). On Easy and Normal, dots on the water
show where a full throw will skip, and a stone that plunks shouts a tip (`src/games/rocks/rockJuice.ts`
holds the sounds, particles and praise). The skip board beside them keeps each player's bests in the
browser (`farm-adventure:board:rocks`), named after the character you play. `npm run check:rocks` checks
the skip physics, layout, board and games headless; `tests/e2e/rocks.spec.ts` in the browser;
`npm run dogfood:rocks` (`--assist easy|normal|pro`) plays all three as a bot, an adult and a kid through the
real aim and throw and writes scores to `dogfood-runs/`. Easy and Normal bend a throw that just misses a can onto it.

### The mole

In the middle pasture, south over the creek, a mole peeks out of a molehill (the den at
30, -190; map place "Molehill"). E there makes you the mole (`src/games/mole/`): a storybook
mole about 35 cm long, built from shapes in `moleModel.ts` (`buildMole()`, shared with
whack-a-mole). WASD burrows just under the grass (Shift digs fast), leaving a dirt ridge; Space
pops up or digs back in, leaving molehills; Q sniffs out worms nearby; C digs deep into a
side-on slice of the ground (topsoil, red clay, chert, limestone; roots, water seeps and one
buried treasure; WASD digs, C climbs back); E turns you back into yourself. Gravel, roads,
buildings, water, trunks and bluffs stop the mole (`digMap.ts`). Stay up more than 4 s and a
hawk circles in; dig in or it swoops (no harm, it just sends you under). **Worm Hunt** (ring
beside the den): 90 s to eat as many worms as you can, golden ones count 3, the hawk takes 2.
`npm run check:mole` checks it all headless; `tests/e2e/mole.spec.ts` plays it.

**Garden Guard** (whack-a-mole, `src/games/whack/`): a garden bed in the west field, by the
county road where the west-ford track turns off (-310, -445). Moles pop out of nine mounds; E, a click or pad RT swings the mallet, and
Space then E slams the ground. Hard hats take two bonks, gold moles are 50, don't bonk the barn
cat, five in a row grows a big mallet, and a mole you miss takes a carrot. Levels: Little farmer
(no thieves, long reach), Garden guard, Mole storm. The rules are pure (`rules.ts`), the scene
is `GardenScene.tsx` and uses the mole from `mole/moleModel.ts`. `layout.bare` keeps grass and
hay out of the bed. `npm run check:whack` plays whole rounds headless (bot and kid speed);
`tests/e2e/whack.spec.ts` plays it in the browser.

**Egg Raid** (`src/games/eggs/`): be the snake at the rocks just north of the chicken coop
(`world/chickens/coop.ts`). The hens lay in the coop's three nest boxes, which you reach by hopping
onto the row of hay bales against them and slithering along the top (`shelf.ts`, also a collider).
Eleven more eggs lie in eight ground nests round the yard (under the coop, behind the wire run, and
two hidden clutches in long grass, by the west shed and by the woods): the yard alone is a second way to win. Touch an egg to swallow it (Space strikes for a longer reach),
each one is a lump that slows you 7%, five at most, and they only count once you bring them back
to the rocks, where the snake grows longer. Hide coiled (C) in the long grass or under the coop.
Blue eggs are 2, golden eggs (40 s and 95 s) are 3 and make every chicken run for 8 s, rotten
eggs make you slow. Levels: Hatchling (one hen that never pecks, the way to an egg shows), Rat
snake (two hens chase and a peck costs an egg), King of the coop (three hens and a rooster who
runs you home and takes the lot). The round's chickens are birds of the farm flock taken over with
`flock.claim('eggs')` and given back at the end; the rules (`rules.ts`, pure and seeded) move them and
`eggs.ts` writes them onto the birds. `EggScene.tsx` draws the bales, nests, rocks, grass and eggs.
`npm run check:eggs` checks the spots and the bales on the real physics and plays whole rounds
headless (bot and kid); `tests/e2e/eggs.spec.ts` plays it in the browser.
Feel (shared kit in `fx.ts`): each gulp climbs a pitch ladder with shell bits, a ring, a jaw stretch
and a lump that pops in; hens see in a cone ahead (blind behind and while pecking), so slipping past
is "Sneaky!"; being spotted stings, chasing hens shed feathers, a peck flashes red; banking chimes
once per egg up the scale; a golden egg flashes gold and tints the screen while chickens run. One
mission per round on the chip (3 eggs in one trip, or 3 banked without a peck) is worth +2.

### Mini games (src/games)

Shared pieces every mini game builds on. Walk into a game's glowing start ring and press E: a card
shows how to win, the rules and the controls (E / Enter to start, Esc / R to cancel). Then a 3-2-1
countdown, a panel with the clock, score and your best (saved in the browser, one per difficulty
level: the card's score board shows each level's best, X or D-pad up/down changes level; each level keeps a family top 5 by name, and K opens the Records room
with every game's boards), a controls strip
bottom left, and a result card at the end. R (pad Start) quits a game and leaves you just outside
its start ring. **Making a new game: follow [docs/mini-games.md](docs/mini-games.md).**

| Module | What it gives a game |
| --- | --- |
| `activities.ts` | `registerActivity({ id, name, blurb, goal, rules, controls, place, start, scoring: 'time' \| 'points', duration, onStart, onTick, onEnd, resultNote })`, `addPoints`, `shout`, `setStatus`, `finishActivity`, `failActivity`, `quitActivity`, best scores per level via `difficulty` (required for any game with levels). Several games on one ring: `group` (tabs on the card), plus `cardOption` (an X setting row), `scoreless`, `decimals` |
| `interact.ts` | `registerInteractable({ id, x, z, radius, label, use })`: anything E can use when no vehicle is near |
| `aim.ts`, `tools.ts` | hold right mouse / LT to aim (over-the-shoulder camera, arc preview), click / RT to fire, hold to charge. Tools: `stones()`, `slingshot()`, `blaster()`; `arcLength` trims the arc preview |
| `projectiles.ts` | `launch()` stones, pellets, darts, balls, lures; gravity, bounces, stone skipping on ponds and creeks, splashes; `hitscan()` |
| `targets.ts` | `registerTarget()` cans, bullseyes, balloons, moles, bottles; hit tests (`hitPad` widens them for helpers), knock-down and reset |
| `course.ts` | gates and rings in order, laps, for races and drone runs (`showCourse()` draws them) |
| `events.ts` | typed events: `trampoline:flip`, `trampoline:trick`, `swing:landed`, `target:hit`, `projectile:water`, `course:gate`, `fishing:catch`, `activity:start/end` |
| `playerApi.ts` | `playClip('OverhandThrow')`, `freezePlayer()`, the right hand's position (`hand`) and a one-frame `face` heading |
| `fx.ts`, `src/audio/sfx.ts` | splashes, puffs, pops; tick, go, ding, fanfare, fail, whoosh, splash, plip, clank, pop, reel, snap, nibble sounds |

A new game is a file under `src/games/<game>/` that calls `registerActivity` (and targets, tools or
a course), plus one line in `catalog.ts`, and its spot in `src/world/places.ts`. The mannequin has
throw, climb, carry, farm-work and aim clips for it (`npm run models:mannequin` rebuilds it from the
two Quaternius animation libraries). `npm run check:games` checks the layer headless;
`tests/e2e/games.spec.ts` checks it in the browser.

### Animals (src/animals)

Press **B** (pad: d-pad down) for the animal picker and be a **fox, eagle, horse, bull, bear or
snake**; **F** (pad Y) turns you back. Every animal shares the same buttons: Space / A is its jump
(pounce, flap, leap, buck, strike), Shift / LT goes fast (dash, dive, gallop, charge), C / X is its
low move (stalk, slow glide, stand up, coil), Q / pad B senses (listen, sniff). The strip bottom left
names them; in free play its "be you again" (or "get off") and "animals" entries are also buttons to
click or tap. Walk up to any herd animal (a horse, the donkey, any cow or bull) and press E to ride it;
it stands still while you walk up. Cows ride like the bull, the donkey like a horse. E again climbs
down beside it and leaves it there (`FREE_RIDE` in src/animals/state.ts). Each den's game turns you into its animal and back into yourself when it ends;
while it runs you stay the animal (R quits).

| Animal | Moves | Den and game |
| --- | --- | --- |
| Fox | fast, low, pounce carries forward | Fox den, woods SW of the big barn: **Mouse hunt** (90 s, pounce on rustling grass) |
| Eagle | flap to climb, glide, dive, lands by itself | Eagle nest on the west bluff: **Ridge rings** (8 rings down to the creek bend) |
| Horse | gallops at 14 m/s, jumps | The west-field horses: **Barrel race** (loop three barrels, back over the line) |
| Bull | charge, buck | Bull ring of bales, middle pasture: **Eight-second rodeo** (lean to stay on) |
| Bear | climbs slopes up to 40° (not the bluff rock), stands up | Bear den, south woods: **Honey hunt** (sniff out five hives) |
| Snake | slithers, swims at the surface, coils | Snake rocks by the chicken coop: **Egg Raid** (2.5 min, steal eggs, bank them at the rocks) |

Bodies are `BodySpec`s in `src/animals/animals.ts`; `motor.setBody()` swaps the collider and the
movement numbers in place (the human is `HUMAN_BODY`). Models: Fox from the Quaternius Ultimate
Animated Animal Pack (CC0); the bear is that pack's Wolf bulked up and recoloured by
`npm run models:animals -- --src <pack folder> --only Fox,Bear`; the eagle and the snake are built in
code (`eagleModel.ts`, `snakeModel.ts`). Horse and bull are the herd models. `npm run check:animals`
checks bodies and plays each game through headless; `tests/e2e/animals.spec.ts` in the browser.

### Fishing

The rod rack, a mode sign and a plank dock are on the house pond's west bank (`src/world/fishingSpot.ts`;
fast travel: Fishing). E at the rack takes a rod (E again puts it back); E at the sign switches
**Helper** (hooks for you, the line never snaps), **Normal** and **Pro** (short hook window, fake
nibbles, the line snaps fast). You can fish any farm pond, not creeks.

| Keys | Pad | What |
| --- | --- | --- |
| hold left click, let go | hold RT, let go | cast (right mouse / LT shows the arc) |
| Space or click | A or RT | hook it when the bobber dunks |
| hold left click | hold RT | reel; let go when the tension bar is in the striped notch |
| Q | B | reel in early |

What bites depends on the depth under the bobber and the hour (`[` `]` or `#time=` change it):
bluegill shallow by day, bass at dawn and dusk, catfish deep at night, and Old Whiskers only at night
in the deepest water. The journal (best size per fish) is kept in the browser. The **Pond derby**
start ring at the dock scores the inches you land in 3 minutes (boots and turtles score 0); a fish on the line at the buzzer holds the clock until you land or lose it.
Code: `src/games/fishing/` (`species.ts` odds, `fight.ts` tension, `session.ts` the line, `fishing.ts`
the rod and HUD state, `derby.ts`, `FishingView.tsx`); `src/ui/FishingPanel.tsx`.
`npm run check:fishing` plays it headless; `tests/e2e/fishing.spec.ts` in the browser
(`window.__fishing.castAt/forceBite/holdReel` in `?test`, since headless has no pointer lock).

### Haw's drone

A launch pad on the north hay field (95, -455) with four start rings around it: Hay Field Hop
(north), Creek Tunnel (south), Bluff Line (west) and Balloon Pop (east). The sign at the pad's
north-east corner switches Easy and Pro (separate bests). Starting a game hands you the drone; the
character waits at the ring.

| Keyboard | Controller | Drone |
| --- | --- | --- |
| W A S D | Left stick | fly forward, back, sideways |
| Mouse | Right stick | turn, look up and down |
| Space / E | A | up |
| Q / C | B | down |
| Shift | LT | boost |
| F | Y | chase camera / nose camera |
| Click | RT | shoot foam darts (Balloon Pop) |

Easy stops and hovers when you let go and lands softly; Pro drifts and climbs on the throttle, and
each bump adds 2 s. Leaves slow the drone, trunks, rocks, buildings and vehicles bump it, and it
turns home past 650 m or stops at 120 m up. Flying through the woods, the trees between the camera
and the drone turn see-through (`src/scene/seeThrough.ts`), the next ring shows through everything
with a line to it, and the low legs of Creek Tunnel and Bluff Line have trunk-free corridors
(`inFlightCorridor` in `src/games/drone/courses.ts`, used by `Trees.tsx`). `npm run check:drone`
flies every course with an autopilot headless; `tests/e2e/drone.spec.ts` checks it in the browser.
`npm run dogfood:drone` (`tools/dogfood-drone.ts`) flies every course as a bot, an adult and a kid
headless, with keyboard-and-mouse limits, lag and shaky timing (`--assist pro`, `--seeds 5`), and
writes a summary to `dogfood-runs/`. `npm run dogfood -- --game drone-hay` plays it in the browser
with real keys and a clip (`tests/dogfood/drone.ts`; use the Mac, the cloud renderer crawls).

### Race time trials

Four courses traced on the 0.4 m aerial, each with one start ring: **Hay Field Dash** (305 m lap of
the hay field, ring at (-88, -383)), **Creek Splash** (656 m down the valley track, through the real
ford at (-122, -299) and back, ring at (-78, -397)), **Dirt Rally** (two laps of a 659 m dirt loop in
the big south pasture with kicker ramps, washboard, rollers, a bale wall and an old cattle gate, ring
at (143, 341)) and **Farm Tour** (2.1 km from the house to the south tip, ring at (-134, -533)). The
card has a tab per ride (On foot, ATV, Pickup, Tractor; LB / RB) and Easy / Normal / Hard (X, D-pad),
and every course x ride x level keeps its own best, medal and ghost. Starting fetches the ride to the
line and puts you in it.

| Keyboard | Controller | Race |
| --- | --- | --- |
| W / S, A / D | RT / LT, left stick | gas / brake, steer (on foot: run, always sprinting) |
| Backspace | D-pad down | back to the last gate (free on Easy, +3 s on Normal, not on Hard) |
| R | Start | quit |

Gates are wide on Easy and tight on Hard. On Easy in a vehicle the gas is on by itself (steady, hold it to go faster) and a hand on the wheel steers toward the line. The ride vanishes back to where it was after the race. Dad's time (`DADS_TIME` in `medals.ts`, a placeholder until set) is the one to beat after gold. No flying and no fast travel during a race. Medals come from
`npm run check:race`, whose bot races every course on every ride with the real vehicle and character
physics (gold = bot x 1.12, silver x 1.2, bronze x 1.45). Code: `src/games/race/` (`courses.ts` lines
and gates, `props.ts` rally pieces and colliders, `race.ts` the activities, `medals.ts`, `ghost.ts`,
`RaceView.tsx`); `tests/e2e/race.spec.ts` in the browser.

**Hay Bale Range** (`src/games/range/`, north of the big barn): two 60 s rounds with the slingshot
(hold to pull, let go to shoot) or the foam blaster (click). Q (pad B) switches
tool at the line. Aiming (right mouse / LT) looks through a scope: 1.8x zoom, a crosshair and a line
for each distance (10 / 15 / 20 / 25 m) drawn where the shot really is at that distance; put the
line for the target's distance on it (`src/games/ScopeView.tsx`, any tool can have a `scope`). E at the
Helper sign cycles Little kid (rangefinder lights the right line) / Big kid (rangefinder) / Grown-up
(judge the distance yourself); easier levels also get wider hit zones and less wind. A bullseye board scores once every 3 s (grey veil while it
rests), the blaster holds 6 darts then reloads for 1.5 s, and ribbons are White 300 / Red 800 /
Blue 1500 / Grand Champion 2500. `npm run check:range`, `tests/e2e/range.spec.ts`,
`npm run dogfood:range [-- --as kid --level little --tool blaster]` (headless players, summary in `dogfood-runs/`).

### Vehicles

Three vehicles to drive: a four-wheeler in the yard by the house, and an old farm truck and a
tractor (with a hay spear) by the barn. Walk up to one and press E (controller: Y) to get in or out.

| Keyboard | Controller | Driving |
| --- | --- | --- |
| W / S | RT / LT | gas / brake, then reverse once stopped |
| A / D | Left stick | steer |
| Space | A | handbrake |
| X | X | 2WD / 4WD (truck; front-wheel assist on the tractor; the four-wheeler is always 4WD) |
| Z | R3 | low / high range (tractor) |
| L | B | headlights |
| N | L3 | horn |
| R | Start | recover: flip it back onto its wheels, or tow it back to the last good spot |
| Mouse, scroll | Right stick, LB / RB | look around, camera distance |

How they behave (`src/vehicles/`, tuning in `specs.ts`):

- Physics: each is a Rapier rigid body on Rapier's ray-cast vehicle controller (suspension, tyre
  grip, engine and brakes per wheel), with its own mass, centre of mass, power curve and top speed:
  the four-wheeler is quick and light (~43 mph), the truck heavy and fast (~65 mph), the tractor slow
  with lots of pull (~23 mph, ~8 mph in low range).
- Ground: gravel roads grip best, then the dirt lane, grass, mud on wet creek and pond banks, and
  water. Grip falls off on steep ground, so 4WD climbs to about 30° and nothing gets up a bluff face,
  even at full speed.
- Getting stuck: the HUD says why (spinning, mud, too steep, high-centred, flooded, rolled over) and
  what to try: 4WD, low range, rocking back and forth, or R to recover. Water deeper than the
  vehicle can wade (0.45 m four-wheeler, 0.75 m truck, 1.05 m tractor) drowns the engine.
- Feel: each engine has its own voice and pretend gearbox (`drivetrain.ts`, `vehicleAudio.ts`:
  buzzy four-wheeler, V8 pickup, clattery diesel tractor), shown as a gear and rev counter on the
  dash; tyres crunch on gravel and squelch in mud. Wheels throw dust, mud, grass and spray and press
  tracks into soft ground that fade after 90 s; diesels puff black smoke when you floor them
  (`VehicleEffects.tsx`). The view widens with speed and shakes on rough ground; a controller rumbles.
- Big moments (`feel.ts`, using the juice kit in `src/games/fx.ts`): landings thud with a dust ring
  (bigger for hard ones), airtime over 0.6 s gets called out ("Big air 1.4 s!"), powerslides throw
  arcs of dirt and get named, hitting water fast throws up a splash and drops on the screen, and
  crashing into something throws debris and ducks the sound.
- `npm run check:vehicles` runs them headless against the real farm data (parking, top speed,
  braking, reverse, steering, the west bluff, the house pond, a rollover and recovery).

## Tests

```bash
npm run test:e2e          # behaviour tests + screenshots of fixed views
npm run test:e2e:update   # accept new screenshots after an intended change
```

The tests run a production build in headless Chromium with software WebGL, so
no graphics card is needed. The first run on a new machine needs
`npx playwright install chromium`. Opening the game with `?test` in the URL
pauses the render loop and exposes `window.render_game_to_text()` and
`window.advanceTime(ms)`. See CLAUDE.md for how to use them.

## Stack

- Vite + React + TypeScript
- three.js through React Three Fiber, with helpers from drei
- zustand for game state
- Rapier physics through `@react-three/rapier`, with our own character controller
  (ecctrl was the plan; a hand-rolled controller made swimming, flying and the bluff
  slope limit simpler to control)

## Where the world comes from

All real-world data lives in `data/` and is turned into game files by scripts.
Re-run them whenever the source data changes.

| Step | Command | Input | Output |
| --- | --- | --- | --- |
| Terrain | `npm run terrain:dem -- --in data/usgs-3dep-dem.tif --size 2400 --samples 1201 --center-lonlat=-93.645745,36.071185` | USGS 3DEP elevation GeoTIFF (2 m, NAD83 / UTM 15N) | `public/terrain/meta.json`, `heights.bin` |
| Property line | `npm run boundary -- --in data/farm-boundary.kml` | Google Earth KML export | `src/world/farm-boundary.json` |
| Creeks | `npm run creeks` | the heightmap | `src/world/creeks.json` |
| Aerial photo (optional) | `npm run aerial -- --in data/usgs-aerial-z16-….jpg` | stitched USGS imagery tiles | `public/terrain/aerial.jpg`, `trees.bin`, `ground.bin` |
| Animals | `npm run models:animals -- --src "<Ultimate Animated Animals>/glTF"` | Quaternius Ultimate Animated Animal Pack (glTF) | `public/models/animals/*.glb` |
| Nature models | `npm run models:env -- --src "<Stylized Nature MegaKit>/glTF"` | Quaternius Stylized Nature MegaKit (glTF) | `public/models/env/nature.glb` |

- **Creeks** are traced by simulating where rain runs off the real elevation
  (flow accumulation). Bigger catchment means a wider channel. Channels over
  about 0.9 km² of catchment get visible water.
- **Bluffs** are any terrain steeper than 28°. They're drawn as limestone with
  bedding bands, given outcrop slabs and talus boulders, and kept clear of
  trees. They're the natural barriers, and later the climbing routes.
- **Forest and pasture**: trees follow the real canopy in `trees.bin`, made from
  the USGS aerial photo (`npm run aerial`). The photo itself isn't draped on the
  ground (stylized look; `DRAPE_AERIAL` in Terrain.tsx turns it on). Creek-side
  trees inside the farm are partly white-barked sycamores; dry south- and
  west-facing ridge shoulders are cedar glades.
- **Ground colour**: `ground.bin` (also from `npm run aerial`) holds the photo's
  open-ground colour, smoothed and filled in under trees, plus where the photo
  shows bare ground. Pastures take the photo's field-to-field variation and move
  halfway to its olive and straw hue (`PHOTO_HUE` in terrainColors.ts). Bare
  ground near buildings becomes gravel yard; elsewhere it is bare soil.
- **Cattle trails and mud** (`src/world/groundMarks.ts`): trails are least-cost
  walks from tanks, the feed bin and pond drinking spots out to gates, other
  water and grazing spots. They follow the contour, avoid woods, pass fences only
  at gates and merge where they meet. Mud rings the tanks, feed bin, gates, pond
  drinking spots and creek fords. Both are a 1 m texture over the property.
- **Buildings, roads and ponds** are placed by hand in `src/world/layout.ts`,
  traced from a 0.4 m mosaic of satellite tiles (project files,
  `farm-adventure/aerial-hi/`), accurate to a few metres. Each building gets a
  levelled pad at load (`src/world/pads.ts`).
- **Roads** are part of the ground (`src/world/roads.ts`): at load the terrain
  is levelled across each road, then a 1 m distance texture tells the terrain
  shader where to paint gravel, worn lanes and wheel ruts, with ragged edges.
  Junctions blend because each texel keeps the nearest road of each kind. The building models are
  placeholders until we model the real ones from photos.
- **Fences**: T-posts and barbed wire on the property line and the cross fences,
  with H-braced corners, pipe gates where tracks cross and cattle guards where
  the gravel road does (`src/world/fences.ts`).
- **Creeks**: concrete low-water crossings where roads ford running water,
  stepping stones, gravel bars on the inside of bends, cattails round the ponds
  (`src/world/creekFeatures.ts`).
- **Woods floor**: mossy logs, stumps, shelf fungus, mushrooms, rock piles,
  old dry-stone walls just outside the property line, wildflower drifts in the
  pastures and vines on bluff faces (`src/scene/WoodsFloor.tsx`).

## Art

Stylized, with real ground. Most assets are CC0; some wildlife models are CC BY or CC BY-NC
(fine for this private family game; see `public/models/CREDITS.md`).

- **Trees and rocks**: [Quaternius Stylized Nature MegaKit](https://quaternius.com).
  `npm run models:env` merges the models we use into one `nature.glb` with
  shrunk WebP textures and a reduced `_LOD1` copy of each. `src/scene/Forest.tsx`
  draws trees near the camera as full models, the next ring as `_LOD1`, and
  everything further as one camera-facing card per tree, painted from the model
  at load time. Open the game with `?gallery` to look at every model and its `_LOD1`.
- **Animals**: [Quaternius Ultimate Animated Animal Pack](https://quaternius.com/packs/ultimateanimatedanimals.html).
  `npm run models:animals` joins each animal into one mesh (one draw call) and keeps
  the grazing, walking and idle clips. Herds and their pastures are in `src/scene/Animals.tsx`.
- **Farm props** (stock tanks, feed bin, wrapped bales, mailbox) are modelled in code in `src/scene/Props.tsx`.
- **Game props modelled in Blender** (`scripts/blender/props/`, our own models, no downloads): the
  fishing catches (`fish.py` -> `public/models/props/fish.glb`: bluegill, redear, bass, catfish,
  Old Whiskers, snapping turtle, old boot; one root per species id, 1 unit long, nose +z) and Haw's
  drone (`drone.py` -> `drone.glb`: `body`, `prop_0..3`, `nav_0..3`, `stripe`, `strobe`, nose -z), and the
  fishing gear (`gear.py` -> `gear.glb`: `rod_seg_0..4` chained on bending joints, `bobber`, `plank_0..2`,
  `beam`, `post`, `rack`, `sign` + `sign_board` tinted by mode; wood is a tiling grain texture).
  `npm run models:props [fish|drone|gear]` rebuilds them headless (Python 3.13 + `pip install bpy==5.3.0`)
  and writes a Cycles preview sheet. The same scripts run inside a desktop Blender (the Blender MCP):
  `runpy.run_path(<script>)` with `PROPS_OUT` set builds into a scene of its own and leaves the open
  file alone. `lib.py` builds in glTF axes through `P()`; colours are vertex colours, fish skins are
  textures painted texel by texel from the same colour functions. The game falls back to the old
  code-built fish if `fish.glb` is missing.
- **Time of day**: the clock runs by itself (`src/world/sky.ts`): a game day takes 24 real minutes
  by default (pause menu, Settings, Sky: stopped, 10 min, 24 min or 1 hour) and nights go by 3x faster.
  `[` and `]` move it half an hour; `#time=18.5` in the URL sets it. The sun follows the season
  (a December sun is up about 7:10 to 5:00 and low; a July sun 6:05 to 8:25 and nearly overhead).
  Dawn brings mist to the creek bottoms, dusk brings fireflies; clear nights have stars and a moon.
- **Weather**: clear, cloudy, rain, storm (lightning, thunder, strong wind), fog, and snow in winter.
  It changes every few minutes with odds for the season, or stays as picked in Settings; `U` steps
  to the next one and holds it. Rain wets the ground (mud and ruts darken, puddles with rain rings
  in the tracks) and it dries after; snow settles on flat ground and melts when it stops.
  `#weather=rain`, `#wet=1`, `#snowcover=1` set them from the URL.
  The sky is one dome (`SkyDome.tsx`: clouds, stars, moon) and rain/snow are one instanced draw each
  (`Precipitation.tsx`). Read the light you see with `sky()`, not `lightingAt()`: it adds the weather.
- **Mini games and the sky**: during a run the clock stops, the weather holds (rain eases, fog thins,
  no lightning) and night lifts to a bright moonlight, so targets stay easy to see.
- **Seasons**: `Y` cycles spring, summer, fall and winter; `#season=fall` sets it. Spring has fresh
  green leaves with redbud and dogwood in bloom; fall tints the crowns and drops leaves; winter draws
  the hardwoods as bare trees (cedars stay green) and browns the grass. Settings can move the season
  on every 2 game days.
- **?test runs**: the clock stays still and the sky clear unless the URL says otherwise (`#clock=on`).
- **Sound**: made in the browser with Web Audio, no files: creek water near running creeks,
  birdsong by day, crickets on summer and fall nights, wind, rain and thunder. Starts on the first click; `M` mutes.
- **Performance**: `` ` `` (backquote) or `?perf` shows fps, draw calls and triangles per frame.
  Rough budget on a recent Mac: under ~4.5M triangles and ~500 draw calls.
- **Ground**: scanned textures from [ambientCG](https://ambientcg.com)
  (Grass004, Ground078 leaf litter, Rock063 limestone, Gravel023 creek gravel),
  in `public/textures/`. The terrain shader blends them by slope, tree cover and
  creek distance, and the per-vertex colours keep deciding the overall hue.

Coordinates: x = east, z = south, y = up, in meters. The origin is the
centre of the terrain tile. Its real-world position is in `public/terrain/meta.json`.

## Wildlife

Wild animals live on the farm by habitat and time of day, in `src/wildlife/`. They have no physics
bodies: they walk on the heightmap. They never attack and can't be hit; a stone landing near them
only startles them.

- `habitat.ts` bakes an 8 m grid at load (woods, edge, open, yard, creek side, pond shore, bluff, water)
  with distance fields and a "towards the woods" flow field that fleeing animals follow.
- `species.ts` is the table: habitat score, day/night pattern, seasons, group sizes, how far off they
  notice you, calls, and which models they may use (first one present wins).
  Deer, elk (rare), squirrels, songbirds, crows, turkey vultures, hawks, bald eagles (rare, winter),
  herons, bullfrogs, opossums, skunks, coyotes, barred owls, bats, red foxes, black bears (rare).
  Rabbits and raccoons have rows but no model yet, so they are skipped.
- `spawner.ts`: residents (deer, elk, vultures, hawks, herons, coyotes, eagle, bear) are seeded once
  with a bed and feeding spots; small critters come and go in a ring 40 to 140 m around you.
  Rare species roll once per day.
- `brain.ts`: each animal fills a "noticed" meter when you are close (sprinting fills it fast, crouching
  `C` slowly, a vehicle fastest). Half full: it looks up and calls. Full: it runs for the woods, a
  squirrel climbs, an opossum plays dead, a frog plops into the water, birds fly off.
- `Wildlife.tsx` draws up to 24 animated animals within 75 m and the rest as one frozen pose per model
  (instanced) out to 650 m. Small birds and bats are drawn in code with flapping wings.

URL options: `#wildlife=elk,bear` puts those rare animals out today. `?critters&verb=walk` shows
every wildlife model with one clip. `?test` exposes `wildlife` in the game state.

Models: `npm run models:wildlife -- --quaternius <folder with Fox.gltf, Wolf.gltf> --downloads <folder>`
builds `public/models/wildlife/*.glb` and `manifest.json`. The downloads folder holds files named by
model id (`elk.glb`, `squirrel.glb`, `rabbit.glb` ...); the script keeps the clips the game needs and
records each model's author and page in the manifest.

To add a species: add a row to `SPECIES`, drop its model in the downloads folder under a new id (add the
id to `DOWNLOAD_IDS`, and clip names to `OVERRIDES` if the automatic verb match misses), rebuild and check
it in `?critters`. `npm run check:wildlife` checks habitat, seeding, behaviour and timing headless;
`tests/e2e/wildlife.spec.ts` checks it in the browser.

## Layout

```
data/                 source survey data (DEM, KML, aerial)
scripts/              data → game converters (run with tsx)
public/terrain/       generated heightmap (+ aerial when available)
public/models/env/    nature.glb (generated by npm run models:env)
public/textures/      scanned ground textures
src/terrain/          heightmap format, loading, sampling
src/world/            layout, geo math, procedural textures, state
src/scene/            terrain, forest, bluffs, water, paths, fields, buildings, sky
src/dev/              ?gallery model viewer
src/controls/         input (keyboard, mouse, gamepad, touch), free camera + tour
src/player/           character: movement motor, model + animations, debug view
src/physics/          static colliders built from the world data
tools/                headless checks
src/ui/               HUD
```
