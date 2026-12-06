---
title: Hay Bale Range - target shooting mini game - Plan
type: feat
date: 2026-12-06
artifact_contract: ce-unified-plan/v1
product_contract_source: ce-plan-bootstrap
execution: code
---

# Hay Bale Range - target shooting mini game - Plan

## Goal Capsule

- **Objective:** Kids can walk up to a county-fair target range north of the big barn, pick up a slingshot or foam blaster, and play a two-round, two-minute game against cans, bullseyes, balloons and a moving pie tin, ending with a fair ribbon. A 4-year-old can hit things on the Little helper level, and an older kid still has something to master on Grown-up.
- **Means:** one activity on the shared `src/games` layer (`registerActivity`, `registerTarget`, tools, projectiles), a pure scoring module, and a range scene with colliders. The shared layer changes only in a few small, opt-in ways (KTD4).
- **Authority:** Ivan's approved pitch (https://claude.ai/artifact/77vnayfq4imRXPy1kAah1S) plus his decisions on 5-6 Dec > this plan > `docs/mini-games.md`, CLAUDE.md and README "Mini games".
- **Stop conditions:** stop and report if a shared-layer change breaks `npm run check:games` or the trampoline/games e2e specs.
- **Execution profile:** branch `targets` off main 6e3cda2, local commits only (the repo has no git remote), shipped to Ivan's Mac as a git bundle. Merge to main only when Ivan says so.

---

## Product Contract

### Summary

A new mini game at the `targets` place: stand at the firing line, press E for the start card, and play 120 s. In round 1 (0-60 s) the targets stand still. In round 2 (60-120 s) a pie tin rides a clothesline, the balloons drift up, and wind pushes slingshot pellets sideways. Points come with streaks, trick-shot topples and a pyramid bonus. A ribbon is awarded at the end.

### Problem Frame

Target shooting is on the kids' list. The shared aim, tools and targets layer exists, but no game uses it yet. Ivan approved the pitch on 6 Dec ("Lets build this. location is fine"). He chose the slingshot plus the foam blaster, and dropped pass-the-controller because real multiplayer will come later.

### Requirements

**Range and start**

- R1. The range sits with its firing line at about (-138, -610), facing north. The lane runs 25 m to a row of round bales at about z -637, with the woods behind. The `targets` place in `places.ts` moves there, status 'ready', with a real blurb. The start ring is on the firing line.
- R2. The props: a backstop of 6-7 round bales lying in a row; a plank on two sawhorses at 10 m holding a 3-2-1 can pyramid; two bullseye boards on round bales at 13 m (left) and 20 m (right); four balloons tied to green T-posts at 17 m; two clothesline posts with a line at 12 m (the line is always there, the tin only in round 2); a wind sock; a small sign at the line that changes the helper level. Bales, the plank and the board bales block shots and the player.

**Playing**

- R3. Starting the game hands the player the slingshot. Q or pad B switches between slingshot and foam blaster. The tool is taken away when the game ends in any way.
- R4. Slingshot: hold fire to pull back (0.8 s to full) and release to shoot. A longer pull is faster and flatter (14 to 34 m/s). Foam blaster: press to fire flat darts (30 m/s, low gravity), with a short reload.
- R5. Round 1 runs 0-60 s with still targets. At 60 s "Round 2: things move!" is shouted. Then the clothesline tin slides back and forth (about 3.2 m each way), the balloons rise slowly and respawn at the bottom, and a wind (from the helper level) pushes slingshot pellets sideways. The wind sock shows its direction. The game ends at 120 s.

**Scoring**

- R6. A can is worth 10 points, the gold can 30. A bullseye scores 50 in the centre (within 0.14 m of the middle), 30 in the middle ring (within 0.32 m) and 10 on the rest of the board. A balloon is worth 20 and the clothesline tin 40.
- R7. A streak counts consecutive shots that hit something. From the 5th hit in a row, every point is doubled. A shot that ends without a hit (ground, a bale, a tree or timing out) resets the streak.
- R8. Trick shots: when a can is knocked down, any can resting on it falls too and scores as well, shown as "Trick!". When all six cans are down, +50 "Pyramid!", and a fresh pyramid with a new gold can stands up 1.5 s later.
- R9. Balloons respawn 2.5 s after popping. The bullseyes stay up and show a mark where each shot hit (last 8 per board). The tin hides for 1.2 s after a hit.
- R10. Ribbons at the end, by score: White 150, Red 300, Blue 450, Grand Champion 650 (first tuning; the same for every helper level). The status line shows the next ribbon and the points needed, and the ribbon is named on the results card.

**Helper levels**

- R11. Three levels, chosen at the sign by the line (E / pad Y) and remembered in the browser: Little (whole aim arc on both tools, near-miss pad 0.35 m, no wind), Big kid (the default: half the arc, pad 0.15 m, light wind up to 0.6 m/s²), Grown-up (a few arc dots, no pad, gusty wind up to 1.4 m/s²). Levels never change the points.

### Scope Boundaries

- Deferred: two players at once (Ivan plans real multiplayer later, so game state goes in a per-session object, not loose module globals); aim slow-down over targets on the controller (needs camera input changes); pull set by trigger depth (input is digital today, so hold time sets the pull); per-level best scores; a GOALS entry (only GOALS[0] is tracked today); a modelled slingshot or blaster in the hand (the existing Pistol_Aim/Pistol_Shoot clips stand in).
- Outside: pass-the-controller turns and the family chalkboard (Ivan dropped them), animals or people as targets, a separate scene.

### Assumptions

- Ribbon thresholds and points are first tuning, to be adjusted after Ivan plays.
- The range spot is taken from the pitch. Ivan said "location is fine" without walking it in game, so the screenshots check it.
- The lane is assumed clear of colliders. The aerial shows scattered trees past about 25 m, which act as a natural backstop.

---

## Planning Contract

### Key Technical Decisions

- KTD1. **One activity, two rounds by elapsed time.** `registerActivity({ id: 'hay-bale-range', place: 'targets', scoring: 'points', duration: 120, units: 'points', leaveRadius: 14 })`. The round is derived from `run.elapsed` in `onTick`. This keeps one best score, one start card and one results card. (session-settled: user-approved, from the pitch's two 60 s rounds that Ivan accepted; rejected: two separate activities.)
- KTD2. **Pure rules module.** `src/games/range/rules.ts` holds the layout offsets, the point table, `ringPoints(dist)`, `Streak` (hit/miss, multiplier), `ribbonFor(score)`, `nextRibbon(score)`, `HELPERS` and the pyramid support graph (which can rests on which). There is no three.js or React, so the Node check tests it directly. State lives in a `RangeSession` object made per run (not module globals), which keeps the design open to multiplayer later. (session-settled: user-directed, "multiplayer later"; rejected: global singleton state.)
- KTD3. **Targets via `registerTarget`, game-drawn where the shared mesh doesn't fit.** Cans and balloons use the built-in kinds (colour honoured, see KTD4). The bullseyes are `kind: 'bullseye'` spheres of radius 0.55 at the board centre. On hit, the game reads the hit point's distance from the centre in the board plane for ring points, adds a mark, then calls `resetTarget` so the board stays up. The tin is `kind: 'custom'` and drawn by the range scene. Moving targets just update `t.x`/`t.y` each tick; the shared `<Targets/>` already copies positions every frame.
- KTD4. **Small, opt-in shared-layer additions** (defaults keep today's behaviour):
  - `Target.hitPad?: number`: extra hit radius used by `segmentHitsTarget` only. This is the near-miss pull without changing how targets look.
  - `Tool.arcLength?: number` (0..1): `updateAim` trims the predicted path to that fraction (at least 3 points).
  - `targetMesh` uses `t.colour` for cans as it already does for balloons (the gold can).
  - `Result`/`ActivityHud.result` gains an optional `note`. The game sets it through a new `setResultNote(text)`, called in `onEnd` before the card renders, or the spec gets an optional `resultNote(run)`. The results card shows it under the value (the ribbon).
- KTD5. **The slingshot charges in the range.** The range uses `{ ...slingshot(onEvent), minSpeed: 14, speed: 34, chargeTime: 0.8, arc: true, arcLength }` and `{ ...blaster(onEvent), arc: level === 'little', arcLength }`. The shared tools stay as they are.
- KTD6. **Streak bookkeeping per projectile.** Each tool's `onEvent` sees a projectile's events. The first `target` event counts as a hit. A `ground`, `solid`, `rest` or `gone` with no earlier hit counts as one miss (a `Set` of resolved projectile ids stops double-counting bounces).
- KTD7. **Wind is applied by the game.** In `onTick` during round 2, `vel.x += wind * dt` for live projectiles of kind 'pellet' (east/west across a north-facing lane). The aim arc doesn't include wind, which is the challenge.
- KTD8. **Range scene inside `<Physics>`.** `src/games/range/RangeScene.tsx` draws the props from `rules.ts` offsets with ground heights from `sampleHeight`, adds fixed Rapier colliders (`RigidBody type="fixed"` with cuboid/cylinder colliders) for bales, plank and sawhorses so projectile ray casts and the player stop on them, and draws the tin, the clothesline and the wind sock. It is mounted in `App.tsx` beside `<Games/>`. The bales reuse the look of `Props.tsx` (white-wrapped there, plain hay here: a new simple cylinder in hay gold).
- KTD9. **Tool switch reuses the `seatDrop` action** (Q / pad B), read through `frameInput.actions` while the range runs, as the trampoline does. No new input action. Pad B also toggles lights; that's harmless on foot.
- KTD10. **The helper sign is an interactable** like `trampoline/assist.ts`, stored at `farm-adventure:range:helper`. It is hidden while the game runs.

### Sequencing

U1 (rules) -> U2 (shared additions) -> U3 (activity + session) -> U4 (scene) -> U5 (place, docs) -> U6 (tests).

### Risks

- The pellet radius (0.015 m) against small cans makes hits hard. Mitigation: range cans are radius 0.09, height 0.24 (paint-can size), and Big kid gets a 0.15 m pad.
- The bullseye as a sphere also catches shots that pass just in front of or behind the board. That's acceptable (slightly generous), since ring points use the in-plane distance.
- Colliders for range props are added at mount. If the player spawns inside one, nothing breaks (a fixed body), and nothing sits on the start ring.
- `run.elapsed` jumps at most one frame (dt capped at 1/20), so the round switch is exact enough.

---

## Implementation Units

### U1. Rules (`src/games/range/rules.ts`)

- **Goal:** the pure maths for R2 layout offsets and R6-R11.
- **Requirements:** R6, R7, R8, R10, R11.
- **Files:** create `src/games/range/rules.ts`; tested by `tools/check-range.ts`.
- **Approach:** export `RANGE = { x: -138, z: -610 }` (firing line; lane runs to -z); `LAYOUT` offsets (pyramid at dz -10, boards at (-2.3,-13) and (2.6,-20), balloons x -1.2..1.2 at -17, line at -12, bales at -27); `POINTS`; `ringPoints(d, r)`; `class Streak { hit(); miss(); multiplier }`; `RIBBONS`, `ribbonFor`, `nextRibbon`; `HELPERS: Record<'little'|'big'|'grown', { name, pad, arcLength, wind }>`; `PYRAMID` (6 cans: row, offset x, and `restsOn: index[]`) and `fallsWith(downIndex, up[])`, which returns the cans that lose support (transitively).
- **Test scenarios:** `ringPoints(0.1)`=50, `(0.2)`=30, `(0.5)`=10, `(0.7)` on a 0.55 board with a 0.15 pad gives 10; streak gives x1 for hits 1-4 and x2 from the 5th, and a miss resets; `ribbonFor(149)` none, `(150)` White, `(650)` Grand Champion; `nextRibbon(320)` is Blue with 130 needed; knocking the bottom middle can (index 1) drops both middle-row cans and the top; knocking a bottom corner drops only what rests on it, and with it the top.
- **Verification:** `npm run check:range` rules section passes.

### U2. Shared-layer additions

- **Goal:** KTD4.
- **Requirements:** R6 (gold can colour), R10 (ribbon note), R11 (pad, arc length).
- **Files:** modify `src/games/targets.ts`, `src/games/aim.ts`, `src/games/Games.tsx`, `src/games/activities.ts`, `src/ui/ActivityPanel.tsx` (results card note), `tools/check-games.ts` (cases).
- **Approach:** as in KTD4, with every field optional and defaulting to current behaviour.
- **Test scenarios:** a segment passing 0.1 m outside a can misses with no pad and hits with `hitPad 0.15`; with `arcLength 0.5` the aim path is about half as long as without, and never under 3 points; a result note set by the game appears in `useActivityHud.getState().result.note`; all existing `check:games` cases still pass.
- **Verification:** `npm run check:games`.

### U3. The activity (`src/games/range/range.ts`) and catalog line

- **Goal:** R3-R11 behaviour.
- **Requirements:** R3, R4, R5, R6, R7, R8, R9, R10, R11.
- **Files:** create `src/games/range/range.ts` (exports `registerHayBaleRange(hm)`, `rangeState()`), `src/games/range/helper.ts` (sign + stored level), `src/games/range/controls.ts`; modify `src/games/catalog.ts`.
- **Approach:** `onStart` makes a `RangeSession`, registers the targets (ids `range:can:i`, `range:board:L/R`, `range:balloon:i`, `range:tin`) with heights from `sampleHeight` at the layout spots, applies `hitPad` from the helper, and equips the slingshot. `onTick` checks for tool switching (`seatDrop`), round 2 (shout, tin, balloons, wind), balloon/pyramid/tin timers, wind on pellets, and the status line (streak and next ribbon). `onEnd` unregisters the targets, `equipTool(null)` and sets the ribbon note. Hits come through the tool `onEvent` (KTD6) and the target `onHit` callbacks; points go through `addPoints(n * multiplier, label)`. Register `registerGameState('range', rangeState)` from the scene for tests. Start card text: name "Hay Bale Range", blurb "Knock cans, pop balloons, hit the bullseye. Win a ribbon.", goal "Score as many points as you can in two minutes.", rules (cans, bullseye, streak x2, round 2 moves). Controls: hold/release fire, aim, switch tool, helper sign note.
- **Test scenarios:** (headless) start, countdown, slingshot equipped; launching a pellet from the firing line at the bottom middle can knocks it and topples three more (40 points, with streak); a pellet into the ground resets the streak; after 60 s the tin is up and moving and wind is non-zero on Big kid; Little gives zero wind; at 120 s the run finishes completed, the tool is unequipped, all `range:` targets are gone and the result note names a ribbon; quitting mid-run removes the targets and the tool.
- **Verification:** `npm run check:range`.

### U4. Range scene (`src/games/range/RangeScene.tsx`)

- **Goal:** R2 visuals and colliders, R5 tin/line/wind sock, the helper sign.
- **Requirements:** R2, R5, R11.
- **Files:** create `src/games/range/RangeScene.tsx`; modify `src/App.tsx` (mount inside `<Physics>`).
- **Approach:** a static group built once (bales as hay cylinders with an end-face ring texture or darker cap, plank and sawhorses as boxes, T-posts in the fence green `#2f5b3b` with white tips, clothesline posts, a wind sock cone on a pole, the sign as a box on a post, bullseye bales). Fixed colliders for bales and plank. `useFrame` updates the tin mesh from its target, the wind sock yaw and length from the session wind, and the bullseye hit marks (small dark discs, up to 8 per board).
- **Test scenarios:** covered by the e2e screenshot of the range at a fixed time, and by the headless check that a pellet fired level into the backstop stops at the bales (a `solid` event near z -637).
- **Verification:** `npm run build`; e2e screenshot looked at.

### U5. Place, docs

- **Goal:** R1 and the docs checklist.
- **Requirements:** R1.
- **Files:** modify `src/world/places.ts` (`targets`: at [-138, -610], arrive [-138, -604, 0], status 'ready', blurb, PLACEHOLDER comment removed), `README.md` (range keys in Mini games), `docs/mini-games.md` (example list line: a tool game with per-projectile streaks).
- **Verification:** HUD map lists Target range as ready (e2e or a manual look).

### U6. Tests

- **Goal:** prove the game per `docs/mini-games.md`.
- **Files:** create `tools/check-range.ts` and an npm script `check:range` (pattern: `tools/check-games.ts`); create `tests/e2e/range.spec.ts` (pattern: `tests/e2e/games.spec.ts`).
- **Test scenarios (e2e):** open at the firing line facing north; the prompt says "start Hay Bale Range"; E opens the card, E starts; after the countdown `render_game_to_text().games.tool` is 'slingshot' and `range` state shows round 1 with 6 cans up; Q switches to the blaster; clicking fires and `games.shots` rises; a screenshot of the range in play is taken; R quits, the tool is gone, and you stand outside the ring.
- **Verification:** `npx tsc -b`, `npm run lint`, `npm run check:games`, `npm run check:range`, `npx playwright test tests/e2e/range.spec.ts tests/e2e/games.spec.ts tests/e2e/trampoline.spec.ts`.

## Verification Summary

Headless rules and physics checks first (`check:range`, `check:games`), then the range and games e2e specs, then screenshots of the start card, the range mid-round and the results card, looked at before shipping.

## Document review

`ce-doc-review` was skipped in this pipeline run to save time. The plan was self-reviewed against the pitch, `docs/mini-games.md` and the shared layer's code.
