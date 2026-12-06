# Making a mini game

The checklist for every new mini game. The shared layer in `src/games` does most of the work;
this page says what it gives you and what your game must bring. The trampoline games
(`src/games/trampoline/`) are the worked example: `flipChallenge.ts` is the smallest.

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
- **End.** A results card and the saved best (localStorage `farm-adventure:best:<id>`). The
  sounds are tick, go, ding, fanfare and fail.
- Aim and throw, projectiles, targets, courses, events, effects and player clips: see the
  table in README "Mini games".

## Several games on one ring

Games that play from the same spot (the tree swing's Free swing, Swing Jump and Shoe Kick) share one
ring and one card with a tab per game. Give each the same `group: { id, name, tab, order }`; the ring
and its prompt ("E · start <group name>") come from the member with the lowest `order`, the card opens
on the last tab used, and LB / RB (← / → on a keyboard, or a click) switch tabs. Other options:

- `cardOption: { label, value, cycle }`: a setting row on the card that X changes (the swing's Easy / Pro).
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
