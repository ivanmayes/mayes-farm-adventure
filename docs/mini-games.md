# Making a mini game

The checklist for every new mini game. The shared layer in `src/games` does most of the work;
this page says what it gives you and what your game must bring. The trampoline games
(`src/games/trampoline/`) are the worked example: `flipChallenge.ts` is the smallest. The rock games
(`src/games/rocks/`) show a held tool with its own controls strip outside a game, a per-player board saved
in the browser, and a stand-in controller in the e2e spec (`tests/e2e/rocks.spec.ts`) for aiming and
throwing, since headless Chrome won't lock the pointer. The Hay Bale Range (`src/games/range/`)
is the example for targets and tools: pure rules in `rules.ts`, world spots in `spots.ts`, static
colliders in `src/physics/colliders.ts`, one session object per run, and a `resultNote`.

Other examples: `src/games/drone/` is a game where you control something other than the
character (a `pilot` state the player checks, like driving, and the game owns the camera); its
Easy/Pro rules differ enough that it re-registers the same ids with the new level's rules when the
level changes. Fishing (`src/games/fishing/`) keeps a pure
model (`species.ts`, `fight.ts`, `session.ts`) ticked from `<Games/>`, with the derby as a thin activity on top. Garden Guard
(`src/games/whack/`) is the smallest timed game with three levels: a pure seeded session (`rules.ts`) the
headless check plays with a bot and a kid-speed player, and `layout.bare` to clear grass from a game's ground. Its `feel.ts` is the
pattern for game feel kept out of the rules: the activity pushes events (bonk, steal, slam), the scene turns them into
hit-stop, dirt clods, rings and floating "+10" sprites, and `playerRequests.shake` kicks the camera.
Egg Raid (`src/games/eggs/`) is the animal game with AI that hunts you: chickens are a small state
machine in the pure session (roam, alert, chase, rest, return, flee) drawn by procedural rigs, with
a warning beat before every chase, a calm-down after a peck and a short grace for everyone, so a
kid gets away. Its bot keeps a route until its goal changes (re-planning every frame made it
dither at the ramp foot) and takes the same knockback the game gives you.
The races (`src/games/race/`) use a group per course with a tab per *ride* (not per level), fetch a
vehicle to the line with `playerRequests.enter`, switch off flying and sprint for you with
`playerRequests.noFly` / `autoSprint`, and set medal times from a headless bot on the real physics
(`tools/check-race.ts`).
Cross the Creek (`src/games/creek/`) is the pattern for a game that takes over the body and the camera on foot
without physics: a pure session (`cross.ts`, balance in `balance.ts`) moves the body along scripted hops, the
character's collider is off and the motor follows it (`crosser.ts`, like the climber), Player.tsx poses it
(`balancePose.ts`) and puts the camera over the shoulder, and a DOM meter reads the session in its own loop
(`src/ui/CreekHud.tsx`). Held LB / RB (Q / E) come in as `leanL` / `leanR` on the input frame.

## Playing together

Race courses and drone time trials can be raced against others in the shared farm. To make another game multiplayer, follow the checklist in `docs/multiplayer.md`.

## What every game gets for free

You get these by calling `registerActivity` (`src/games/activities.ts`). Don't rebuild them.

- **Start ring.** A glowing ring and light beam at `start` (or the `place` marker). Walking in shows
  "E · start <name> (best …)".
- **Start card.** Pressing E opens a card before anything starts. It shows the name, blurb, how to win,
  the rules, the controls and the length, scoring and saved best. Start is E, Enter or pad A. Cancel
  is Esc, R or pad B. The player is frozen while the card is up.
- **Countdown, clock, score, best.** There's a 3-2-1 countdown, then the panel top left shows the clock,
  score and best. `setStatus()` adds a standing line under the score ("Next: Back flip").
  `shout()` and `addPoints()` show callouts.
- **Controls strip.** Bottom left while the game runs: your `controls`, then "R / Start · quit game"
  (also a clickable button).
- **Quit.** R or pad Start, or the strip's button, calls `quitActivity()`. That ends the run with
  no score and puts the player **just outside the start ring**, on the far side from where they
  were, looking at it. They are not sent to the respawn point. R does not respawn while a game
  runs or its card is open. If the player walks further than `leaveRadius` from the start, the
  game cancels and they stay where they are.
- **End.** A results card and the saved best (localStorage `farm-adventure:best:<id>@<level>`, or
  `farm-adventure:best:<id>` for a game with no levels). The sounds are tick, go, ding, fanfare and fail.

## Difficulty levels: every score board is per level (Ivan, 2026-12-06)

A game with levels (Easy / Pro, Little / Normal / Pro, helper levels...) **must** set
`difficulty: { label, levels: [{ id, name }] (easiest first), current(), set(id) }` on its spec.
Share one object between a game's modes (see `BOUNCE_DIFFICULTY` in `trampoline/assist.ts`). Then:

- Each level keeps its own best. A run is scored on the level it **started** on.
- The start card shows a score board: one row per level with its best, the level you'll play lit.
  X cycles the level, D-pad up / down (↑ ↓ on a keyboard) steps easier / harder, a click picks a row.
  It opens on the level last played, since the level is saved.
- The ring prompt, the panel while playing and the results card name the level ("Pro best 1:02",
  "New Pro best!").
- A best saved before the split moves onto the level the game is on (`adoptLegacyBest` for anything else).
- Don't register a separate id per level and don't add a `cardOption` for difficulty.
- A game's own board (the rock pond's skip board) keeps one board per level too and shows the
  level it's on (`src/games/rocks/board.ts`). A game whose difficulty is set in the world (a sign)
  can keep the sign: it changes the same setting the card does.
- e2e: `tests/e2e/games.spec.ts` "the start card keeps a best per level" is the pattern.

## Family boards and the Records room (phase 2)

Every finished run is also filed on a family board (`src/games/scoreboard.ts`): per game and level, the top 5
players by name (the character you play as, `src/games/players.ts`), one row each with their best, in
`farm-adventure:scores:<id>@<level>`. You get this for free from `registerActivity`; don't build your own
"best" board. The start card shows each level's record holder (and the top 3 of the current level), the
results card shows your place with a medal ("New farm record on Pro!"), and the Records room (K, or D-pad
right on the map) lists every game with a score. A board of your own for something the framework doesn't
score (the rock pond's free-throw skips) should key rows by `playerName()` and keep one board per level.
While a run goes, the panel shows a chase line ("12 pts to beat Cora", then "New record!" when you pass,
with `celebrate('pass')`). A finished personal best, podium place or farm record calls `celebrate()`
(`src/games/celebrate.ts`: chime, gold ring and sparkles from the juice kit, paper confetti) and may unlock
outfits, scarves or capes (`src/games/unlocks.ts`, drawn by the skins code); the results card says "Unlocked!".
Don't add your own new-best fanfare on top. `window.__games__` (`?test` only) has `addPoints` and `finishActivity` for e2e tests: see `tests/e2e/records.spec.ts`.
- Aim and throw, projectiles, targets, courses, events, effects and player clips: see the
  table in README "Mini games".
- **Playing as an animal** (`src/games/animals/` are the examples): call `becomeAnimal(id)` in
  `onStart`, use `animalGameControls(id)` as the strip (free play uses `animalControls(id)`, which adds the "be you again" and "animals" buttons), and listen for `animal:jump` / `animal:land`
  (where a pounce, flap or strike left the ground and came down). `animalState.senseT > 0` while the
  player senses (Q / pad B). Simple props (barrels, bales, hives, mice) come from `props.ts`.

## Several games on one ring

Games that play from the same spot (the tree swing's Free swing, Swing Jump and Shoe Kick) share one
ring and one card with a tab per game. Give each the same `group: { id, name, tab, order }`; the ring
and its prompt ("E · start <group name>") come from the member with the lowest `order`, the card opens
on the last tab used, and LB / RB (← / → on a keyboard, or a click) switch tabs. Other options:

- `difficulty`: the swing's Easy / Pro (see "Difficulty levels" above).
- `cardOption: { label, value, cycle }`: a non-difficulty setting row on the card that X changes.
- `scoreless: true`: no clock, score or best (Free swing). End it with `cancelActivity()`.
- `decimals: 1`: a points score with a decimal (Swing Jump's metres).

`src/games/swing/` is the worked example.

## What each new game must supply

1. **A file** `src/games/<game>/<game>.ts` exporting `register<Game>(hm)`. Add one line for it in
   `src/games/catalog.ts`.
2. **A spot** in `src/world/places.ts` (map marker, fast travel), and a `start` ring. Put the
   ring on flat, dry ground with room around it: the quit spot is `radius + 1.2` m from the ring's
   centre, on any side. `leaveRadius` sets how far the player can go before the game cancels.
3. **Start card text.** Write it for kids reading quickly, with short sentences and no jargon.
   - `name`, and a one-line `blurb` (also shown on the results card)
   - `goal`: how to win, one line ("Touch all ten stars before the 60 seconds run out.")
   - `rules`: 2 to 4 short lines covering what scores, what costs you, and how it ends
   - `scoring` ('points' or 'time'), `units`, and `duration`. These make up the card's bottom line.
4. **Controls.** `controls: GameControl[]` lists the game's own keys as `{ key, pad, label }`, for
   example `{ key: 'Space', pad: 'A', label: 'flip' }`. Leave out quit, because it's added
   for you. Keep labels to two or three words. Share a list between games that play the same
   way (see `trampoline/controls.ts`).
5. **Clean up** in `onEnd`. It runs on every ending: finished, out of time, failed, cancelled
   or quit. Unhook events and clear meshes there.
6. **Tests.**
   - Headless: add cases to `tools/check-games.ts` (or the game's own `check:<game>` script)
     that drive it with `startActivity` and `tickActivities`.
   - Browser: add an e2e test in `tests/e2e/`. Walk into the ring with `#at=`, press E to open the
     card, press E again to start, advance past the countdown, then check `render_game_to_text().games`.
     Before opening a new `#at=` on the same page, go to `about:blank` first, because a hash change
     alone doesn't reload.
7. **Docs.** Add the game's keys to README if they're new, and a line to this page's example list
   if it shows a pattern others should copy.

## Before you call it done

- [ ] E at the ring opens the card. Cancel starts nothing; Start counts down.
- [ ] The controls strip shows the game's keys and quit, with pad names when a controller is in use.
- [ ] R mid-game quits and leaves you just outside the ring, not at the respawn point.
- [ ] Walking out past `leaveRadius` cancels it.
- [ ] A finished run shows the results card and saves a best. A quit saves nothing.
- [ ] `npx tsc -b`, `npm run lint`, `npm run check:games` and the game's e2e spec pass.
- [ ] Play it once in the browser with test mode screenshots of the card, the strip and the end.
- [ ] Dogfood it (below): a bot run, an adult run and a kid run, each with a clip.

## Dogfooding: Claude plays it like a person

A test proves the game works. Dogfooding asks whether it's fun and fair for the people who'll
play it. `npm run dogfood` has Claude play each game start to finish on the stepped `?test` clock,
pressing real keys, and records what happened:

```bash
npm run dogfood -- --game sky-stars --as kid --clip      # one game, one player, with a clip
npm run dogfood -- --as bot,adult,kid --seeds 5          # every game, five runs each, for hit rates
```

It writes `dogfood-runs/<time>/` with `summary.md` (score, clean / tried tricks, wobbles, flops,
top speed per run), and per run `log.txt` (every press and why, every landing), `run.json` and
`clip.mp4` (30 fps, 960 wide, real speed, under 20 MB for a minute, with a panel bottom right showing the keys held and what Claude
was going for). Run it on the Mac: Chrome uses the real GPU, so a 60 s game takes 2 to 3 minutes
with a clip. The cloud has only software rendering, where it works but crawls.

**Players** (`tests/dogfood/kit.ts`). `bot` has perfect timing and shows what the game allows.
`adult` and `kid` show what a person will manage: they see the game late (`lagMs`), take a
moment to act on anything new (`reactMs`), press with shaky timing (`jitterMs`) and sometimes
fumble a press (`missRate`). The policy only gets what a player could see: position, speed, the
HUD text, the targets. Runs repeat exactly for a seed.

**What the kit needs from a game.** This is the access Claude needs to play well:

1. The stepped clock (`?test`, `advanceTime`). Anything timed against the player (double taps,
   callouts, self-closing cards) must use `gameNow()` / `gameTimeout()` from `src/debug/clock.ts`,
   not `performance.now()` or `setTimeout`, or it runs on real time while the game is stepped.
2. Keys, through the real input layer (`page.keyboard`), never by calling game functions.
3. Everything the player can see on screen, in `render_game_to_text()`. The shared HUD (status line,
   callout, clock, countdown, card) and start rings are already in `games.hud` and `games.starts`.
   A game with its own things to look at adds them with `registerGameState`, as Sky stars does
   for its stars (`skyStars`). Give positions and whether each is done, not the answer.
4. A policy in `tests/dogfood/<game>.ts` that plays it from that state through a `Session`
   (`press`, `move`, `seen`), and a case in `tools/dogfood.ts`. `trampoline.ts` is the example.

A long game (a few minutes of flying or driving) crawls in the cloud's software renderer, one game
second per minute or worse. Then also fly the same pilot headless against the game's own sim, as
`tools/dogfood-drone.ts` does for the drone (`npm run dogfood:drone`): same players, every course
and seed in under a minute, and keep the browser policy for clips on the Mac.

**Play checklist.** Run bot, adult and kid, watch the clips, read the summary, and answer:

- [ ] Can the bot win? If not, the game is broken or impossible, not hard.
- [ ] Does the kid finish, score, and land something in the first 20 seconds?
- [ ] Is the gap between bot, adult and kid what you meant? A kid at near zero means the timing
      windows are too tight for them; a kid near the bot means there's no skill to learn.
- [ ] Any unplanned results (tricks the policy didn't try, flops it didn't expect)? Those are
      controls doing two jobs, and a person will hit them too.
- [ ] Does the clip read? Callouts on screen long enough, the HUD clear, the camera keeping the
      action in view.
- [ ] Write what you found in the game's PR, with the summary table and a clip.

