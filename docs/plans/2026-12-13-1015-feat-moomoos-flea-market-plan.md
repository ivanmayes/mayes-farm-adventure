---
title: Moomoo's Flea Market - Plan
type: feat
date: 2026-12-13
artifact_contract: ce-unified-plan/v1
product_contract_source: ce-plan-bootstrap
execution: code
---

# Moomoo's Flea Market - Plan

## Goal Capsule

**Objective:** The kids can walk up to the workshop, press E, and play a top-down furniture sliding puzzle as their grandmother Moomoo, sliding Tetris-shaped furniture until the treasure at the back of the warehouse goes out the door, on three difficulty levels with their own score boards.

**Means:** a pure grid rules model with solver-proven rooms (KTD1, KTD2), drawn on the real workshop floor under a game-owned top-down camera (KTD4, KTD5), on the shared mini-game layer.

**Authority:** Ivan's words in the project thread, then `docs/mini-games.md`, then this plan, then the pitch page (`/mnt/project-files/farm-adventure/flea-market/page.html`, outside the repo).

**Stop conditions:** stop and report if the workshop floor cannot hold a 7 × 6 board of 1.3 m squares, if the player character cannot be hidden and frozen without breaking another game's Player.tsx branch, or if the Moomoo-aware generator (KTD2) cannot find 8 winnable rooms per level.

**Execution profile:** one PR on a feature branch off `main`; Ivan merges (and does the Mac main merge) himself. Full e2e suite is a long run and goes to Ivan's Mac; the cloud runs this game's own checks and spec plus `check:games`.

---

## Product Contract

### Summary

Add "Moomoo's Flea Market", a mini game in the workshop: a grid sliding puzzle where Moomoo pushes and pulls furniture pieces so the treasure can slide out the roll-up door.

### Problem Frame

Ivan asked for a new mini game called Moomoo's Flea Market close to the workshop: a top-down view of Moomoo and a lot of furniture that takes up Tetris-like blocks (3 straight, 2 × 2 and so on), where you rearrange it all to get something from the very back out of the warehouse. He asked for the usual fun pass, a list of models and textures, and several difficulty levels. After seeing the pitch he said the player plays as Moomoo, the kids' grandmother, so she needs a top-down look with great curly hair. The pitch page (with a playable browser demo and 24 rooms proven by a solver) was the agreed design.

### Requirements

- R1. A start ring by the workshop's west door opens the standard start card (name, blurb, goal, rules, controls, level board) and the game runs through the shared activity lifecycle.
- R2. The player plays as Moomoo, drawn so she reads from straight above: big curly hair, glasses, cardigan, arms that reach out when she grabs.
- R3. Furniture pieces are fixed polyomino shapes: crate 1 × 1, bench 2 × 1, dresser 1 × 2, couch 3 × 1, bookshelf 1 × 3, table 2 × 2, corner sofas (L and J, 3 squares), piano (T, 4 squares). Pieces slide one square at a time and never rotate.
- R4. Moomoo walks the grid. Walking into a piece pushes it one square if the squares beyond are free. Grab (toggle) latches the piece she faces: walking away pulls it, walking sideways scoots it with her. A blocked move wobbles the piece and costs nothing.
- R5. An order is won when the treasure (piece 0) slides left through the door rows and out of the room.
- R6. Three levels, easiest first, each with its own best and family board: Little (5 × 5, hint, no time pressure), Normal (6 × 6, corner sofas, 4 minutes), Pro (7 × 6, piano, 2 × 2 treasure, no hints, 4 minutes).
- R7. A run is a Market Day of three orders from the level's room pile. Each order pays 100 coins, minus 2 per move over par (never below 40), and on Normal and Pro the clock time left adds 1 coin per second at the end. Undo is free and does not count as a move.
- R8. Every shipped room is proven winnable under Moomoo's own movement rules (R4) from her start square, and its par is the fewest slides she can do it in.
- R9. Fun pass: thunk and dust per slide scaled by piece size, a bonk wobble with no penalty, a streak pitch ladder, a glowing treasure, and a SOLD moment per order; new bests use the shared celebration.
- R10. Controls fit the other games: move with WASD / arrows / left stick, grab with Space / A, undo with Z / X, hint with F / Y, restart the order with Backspace / D-pad down, quit with R / Start.

### Scope Boundaries

- Mouse and touch dragging of pieces is not in v1 (the game's canvas takes a click as pointer lock for mouse look).
- Hand-made Blender models of furniture, treasures and Moomoo are not in v1; v1 uses procedural meshes.
- Multiplayer co-op moving is not in v1.
- Push-only (Sokoban) rules are not built; pull keeps every room recoverable.

#### Deferred to Follow-Up Work

- Mouse / touch drag of pieces once the pointer-lock behaviour is sorted per game.
- Blender models (L sofas, piano, treasures, Moomoo with real hair colour and outfit) through the one Blender thread.
- A "Daily deal" seeded room and more generated rooms per level.
- Flea finds (collectibles under furniture) and Moomoo chatter lines.

### Success Criteria

- A kid on Little can finish all three orders without a clock running out, and a bot that plays the solver's moves earns par on every shipped room.

---

## Planning Contract

### Key Technical Decisions

- KTD1. Pure rules model in `src/games/fleamarket/rules.ts` (no three.js, no React): board, pieces, Moomoo position and facing, grab, move counter, undo stack, and a breadth-first solver whose state is the piece positions plus the region Moomoo can reach (normalised to its smallest square). A slide only counts when Moomoo can make it under R4: push from behind, pull or scoot while grabbing, and the exit only by pushing the treasure out. It returns par and the next move as a square for Moomoo to stand on plus a direction. The pitch's pieces-only solver was wrong for this game: replayed with Moomoo's rules, most of its 24 rooms could not be won (she starts boxed in) or needed far more slides than their par. Mirrors `whack/rules.ts`, so the headless check and the hint share one implementation.
- KTD2. Rooms are shipped as data in `src/games/fleamarket/levels.ts` (8 Little, 8 Normal, 8 Pro), generated by a new `tools/gen-fleamarket.ts` that adapts the pitch's random-room plus hill-climb generator (`gen3.mjs`, `gen4.mjs`, `reduce.mjs` in the project files) to KTD1's Moomoo-aware solver and Moomoo's start rule. Par bands stay Little about 6-12, Normal about 15-30, Pro about 30-60; boards may get an extra free square or one fewer piece where needed. The headless check re-proves every room's par, so a hand edit that breaks a room fails `check:fleamarket`.
- KTD3. Player-to-board choice: v1 plays as Moomoo by hiding and freezing the character while the run lasts (a `flea.active` flag checked early in `src/player/Player.tsx`, the same shape as the drone `pilot.active` branch), and drawing Moomoo as part of the board scene. (session-settled: user-directed — chosen over a cartoon cow "Moo" or the player's own character with Moomoo as shopkeeper: Ivan said "Play as moo moo. She is the kids grandmother".)
- KTD4. The board lies on the real workshop floor in the workshop's local frame (`WORKSHOP` in `src/world/bigBuildings.ts`, layout building `shop`), 1.3 m squares, door end = the roll-up door at local +z. Column 0 is next to the door, so "left" on screen is toward the door. The start ring is on the gravel outside the door at about (-84.6, -535.9). (session-settled: user-directed — chosen over other farm spots: Ivan asked for the zone close to the workshop.) Inside rather than a stall outside is the pitch's pick, carried as an assumption.
- KTD5. Camera: `FleaScene` owns the camera while `flea.active` (as `Drone.tsx` does): a top-down view tilted about 15 degrees from vertical, framing the whole board, with a small follow on Moomoo and a swing toward the door on SOLD. Player.tsx's flea branch does not write the camera.
- KTD6. Input reuses existing actions, with edge detection on `frameInput.moveX/moveY` for grid steps (one step per press, repeat after a short hold): grab = `jump`, undo = `toggleWalk` (Z) or `toggleCrouch` (pad X), hint = `toggleFly` (F, pad Y) only when the same frame has no `doubleTap` (two quick Space / A taps also send `toggleFly`), restart = `lastGate` (Backspace, pad D-pad down). The pad D-pad does not feed `moveX/moveY`, so moving is keyboard and left stick. T (tour) and View (map) are global keys, so restart avoids them.
- KTD7. One activity id `flea-market` with `difficulty` (Little, Normal, Pro), saved level in localStorage like `whack.ts`. Time limit per level is applied at start (Little has none); if the framework only reads `spec.duration` at register time, re-register per level as the drone games do.
- KTD8. Fun pass goes through the shared kit only: `juice` and `pitchLadder` from `src/games/fx.ts`, `sfx.thunk/clank/ding/tally/fanfare`, `celebrate()` from the framework for bests. No private effect copies.
- KTD9. Gameplay over a push/slide puzzle with Tetris-like blocks and three levels plus a fun pass. (session-settled: user-directed — chosen over free physics pushing and a single level: Ivan's request.)

### Assumptions

- The board sits inside the workshop with the roll-up door as the exit (not an open-air stall on the gravel).
- Moomoo's look is a placeholder until Ivan shares her real hair colour and outfit: silver curls, raspberry cardigan, glasses.
- Little has no clock; Normal and Pro get 4 minutes for the three orders. Re-check this against the regenerated rooms' par (walking adds time) and widen it if a bot at kid speed cannot finish.
- Orders are drawn without repeats from the level's pile; in `?test` mode the first three rooms are used in order.

### High-Level Technical Design

Directional sketch, not a specification:

```
rules.ts   FleaSession(room) : step(dx,dy) | toggleGrab() | undo() | restart() -> events[]
           solve(room state) -> { par, next }            (BFS, pieces only)
levels.ts  ROOMS: { little: Room[8], normal: Room[8], pro: Room[8] }
flea.ts    registerFleaMarket(hm): registerActivity({ id 'flea-market', difficulty, onStart/onTick/onEnd })
           onTick: read input edges -> session calls -> play events (sfx, juice) -> setScore/setStatus
           orders: 3 per run; order won -> next room; third won -> finishActivity()
FleaScene  board meshes in workshop frame, tween pieces, Moomoo figure, camera while flea.active
Player.tsx if (flea.active) { hide + freeze character, no camera writes, return }
```

---

## Implementation Units

### U1. Rules, solver and rooms

**Goal:** the whole puzzle as pure TypeScript with the shipped rooms.

**Requirements:** R3, R4, R5, R7, R8

**Dependencies:** none

**Files:**
- `src/games/fleamarket/rules.ts` (create)
- `src/games/fleamarket/levels.ts` (create)
- `tools/check-fleamarket.ts` (create)
- `tools/gen-fleamarket.ts` (create: room generator, writes `levels.ts`)
- `package.json` (add `check:fleamarket` and `gen:fleamarket`)

**Approach:**
1. Shapes table and `Room` type (`W`, `H`, `door: [top,bottom]`, `par`, `pieces[{ s, n, x, y }]`, piece 0 the treasure).
2. `FleaSession`: Moomoo starts on the free square nearest the door; `step` walks, pushes, pulls or scoots per R4; exit per R5; each slide counts a move and records an undo snapshot; emits events (`slide`, `bonk`, `wall`, `grab`, `release`, `sold`, `undo`).
3. `solve()` per KTD1 with a state cap, returning par and the first move (where Moomoo stands, which way she moves).
4. Coins per R7 as a pure function.
5. Generate the 24 rooms with `tools/gen-fleamarket.ts` per KTD2 and commit the output.

**Patterns to follow:** `src/games/whack/rules.ts` (pure seeded session), `tools/check-whack.ts` (headless check layout).

**Test scenarios:** (in `tools/check-fleamarket.ts`; catches rule and data regressions headless, misses rendering and input wiring)
- Walking into a free-behind crate pushes it one square and counts 1 move.
- Walking into a crate against the wall bonks: no move counted, a `bonk` event.
- Grab then walk away pulls the piece; grab then sideways scoots it; releasing stops pulling.
- Pushing the treasure left at column 0 within the door rows sells it; outside the door rows it bonks.
- Undo restores pieces, Moomoo and the move count, and doesn't count as a move.
- Every room in every level is in bounds with no overlaps and at least 3 free squares.
- For every room, the solver's par equals the shipped par, and a bot that walks Moomoo to each hinted square and makes the hinted move through `FleaSession` (real step / grab calls) sells the treasure in exactly par slides.
- Moomoo's start square is free and in every room she can make at least one slide.
- Coins: at par 100, 10 over par 80, 40 over par 40 (floor).

**Verification:** `npm run check:fleamarket` prints all ok.

### U2. Activity: Market Day, levels, input, fun pass

**Goal:** the game on the shared activity layer.

**Requirements:** R1, R6, R7, R9, R10

**Dependencies:** U1

**Files:**
- `src/games/fleamarket/flea.ts` (create)
- `src/games/catalog.ts` (register)
- `src/world/places.ts` (add `flea-market` place, kind `game`, status `ready`)
- `tools/check-fleamarket.ts` (extend)

**Approach:**
1. `flea` state object (`active`, `session`, `order`, view hints for the scene) and `FLEA_DIFFICULTY` saved in localStorage.
2. `registerActivity` with name, blurb, goal, rules, controls (R10), `place: 'flea-market'`, start ring and `leaveRadius`, `scoring: 'points'`, `units: 'coins'`.
3. `onStart`: pick 3 rooms, start order 1, `flea.active = true`. `onTick`: input edges per KTD6, session calls, events to sounds and juice (KTD8), score and status ("Order 2 of 3 · moves 7 · par 9"), mission-free. Hint on Little and Normal only.
4. Order sold: SOLD praise, sparkles at the door, fanfare, short pause, then next room; third sold adds time bonus and calls `finishActivity()`.
5. `onEnd` clears `flea.active` and the session. `resultNote` gives stars per order; `resultStats` gives orders, moves and perfect orders.
6. `fleaState()` for `registerGameState`: level, order, moves, par, Moomoo square, grab, pieces with squares, door, sold count.

**Patterns to follow:** `src/games/whack/whack.ts` (difficulty, events to juice, state for tests), `src/games/drone/droneGames.ts` (per-level registration if needed).

**Test scenarios:**
- The registered spec has three levels, easiest first, and the place is ready near the workshop door.
- Driving the activity headless (`startActivity`, `tickActivities`) with the solver's moves sells three orders and finishes with a score equal to the coin formula.
- Quitting mid-run clears `flea.active`.

**Verification:** `npm run check:fleamarket` and `npm run check:games` pass.

### U3. Scene, Moomoo and camera

**Goal:** what the kids see: the board on the workshop floor, furniture, Moomoo, the top-down camera.

**Requirements:** R2, R3, R9

**Dependencies:** U2

**Files:**
- `src/games/fleamarket/FleaScene.tsx` (create)
- `src/games/fleamarket/moomoo.ts` (create: procedural Moomoo mesh builder)
- `src/App.tsx` (mount the scene next to `GardenScene`)
- `src/player/Player.tsx` (flea branch, KTD3)

**Approach:**
1. Board group placed with the workshop's position and rotation; tape grid, door threshold stripes, wall rails.
2. One simple mesh set per shape type (rounded boxes plus details: cushions, book spines, drawers, keys), treasure with emissive glow and a swinging price tag; pieces tween to their squares with a squash on stop and a wobble on bonk.
3. Moomoo: cardigan body, head, glasses, arms that extend on grab, and a curl cluster of instanced spheres with lit tops so it reads from above.
4. Camera per KTD5 while `flea.active`; Player.tsx hides the character group, holds it still and skips its camera.
5. `registerGameState('flea', fleaState)`.

**Patterns to follow:** `src/games/whack/GardenScene.tsx`, `src/games/drone/Drone.tsx` camera ownership, the drone `pilot.active` branch in `src/player/Player.tsx`, `.claude/skills/` R3F and three.js guidance (no setState in useFrame, reuse geometries).

**Test scenarios:** Test expectation: covered by U4's browser spec (rendering has no headless seam).

**Verification:** a test-mode screenshot shows the board, the furniture and Moomoo from above inside the workshop.

### U4. Browser spec and docs

**Goal:** prove the game in the real page and document it.

**Requirements:** R1, R4, R5, R10

**Dependencies:** U3

**Files:**
- `tests/e2e/fleamarket.spec.ts` (create)
- `docs/mini-games.md` (example list line)
- `README.md` (keys line, if the README lists game keys)

**Approach:** walk into the ring with `#at=`, E opens the card naming the three levels, E starts, advance past the countdown, read `render_game_to_text().flea`, press a key that pushes a piece and see the move count and piece square change, press Z to undo, press R and land just outside the ring; screenshots of card, board and end.

**Test scenarios:**
- Card shows Little, Normal and Pro and the goal line.
- A push changes a piece's square and the moves count; Z undoes it.
- R quits and puts the player just outside the ring, `flea.active` false.

**Verification:** `npx playwright test tests/e2e/fleamarket.spec.ts` passes in the cloud.

---

## Verification Contract

- `npx tsc -b` and `npm run lint`.
- `npm run check:fleamarket` (rules, rooms, coins, activity headless).
- `npm run check:games`.
- `npx playwright test tests/e2e/fleamarket.spec.ts` (Chromium path per project memory: `PW_CHROMIUM_PATH=/opt/pw-browsers/chromium-1243/chrome-linux64/chrome` in the cloud).
- Full e2e suite and dogfood clips: on Ivan's Mac, not in this run.

## Definition of Done

- All four units landed; checks above pass.
- The PR body lists what was verified, what was not (full suite, dogfood), and the deferred items.
- No dead-end or experimental code left in the diff.
