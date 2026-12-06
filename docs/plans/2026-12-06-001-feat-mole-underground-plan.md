---
title: Be the mole - surface run, worm hunt and deep dig - Plan
type: feat
date: 2026-12-06
artifact_contract: ce-unified-plan/v1
product_contract_source: ce-plan-bootstrap
execution: code
---

# Be the mole - surface run, worm hunt and deep dig - Plan

## Goal Capsule

- **Objective:** In the north hay field, a kid walks up to a molehill, becomes a storybook-size mole, burrows just under the grass leaving a dirt ridge, pops up leaving molehills, hunts worms with worm sense while a hawk circles if they stay up too long, plays a 90 s Worm Hunt on the shared games layer, and can dig deep into a side-view slice of the ground under them.
- **Means:** a pure mole simulation (`src/games/mole/moleSim.ts`) over a lazy hardness lookup (`digMap.ts`) with no Rapier body (KTD1, KTD2); the open world draws a ribbon ridge and instanced molehills on top of the terrain (KTD3); the deep dig is a grid model drawn as a small boxed set far below the dive spot (KTD5).
- **Authority:** Ivan's approved pitch (https://claude.ai/artifact/Vy94DLX6rb3NGeDpapezQZ) plus his answers on 2026-12-06 > this plan > code conventions (CLAUDE.md, docs/mini-games.md).
- **Stop conditions:** stop and report if becoming or leaving the mole breaks walking, driving, fast travel or the trampoline/flip-challenge e2e tests, or if the deep-dig set is visible from the surface.
- **Execution profile:** branch `mole` off main 8fa66e4, local commits only (the repo has no git remote), shipped to Ivan's Mac as a git bundle. No merge to main until Ivan says so.

---

## Product Contract

### Summary

A new playable body, the mole, lives in its own module under `src/games/mole/`. While you are the mole the human character is hidden and parked, and the mole module runs its own movement, camera, prompts and drawing. The Worm Hunt is a normal activity with a start card. The deep dig is a free-play mode entered from under the ground.

### Problem Frame

The kids asked for "mole with underground". Rapier's heightfield cannot have holes and terrain shader work waits on the WebGPU port, so real tunnels in the open world are out. The pitch splits the idea into a shallow surface run in the open world and a deep dig in its own small scene; Ivan approved it, moved it to the north field, chose a storybook-size mole and kept the hawk.

### Requirements

**Becoming the mole**

- R1. A molehill "den" at the mole spot in the north hay field shows "E · be the mole" (pad Y). Using it turns you into the mole on the spot, diving straight under.
- R2. While you are the mole, E / pad Y turns you back into yourself where the mole is (on top of the ground). Fast travel, R respawn and quitting a game also turn you back first.
- R3. The mole is storybook size: about 0.4 m nose to tail, velvet grey body, pink pointed snout, big pink spade front paws, stub pink tail, eyes hidden in fur. Paws dig when moving, snout sniffs when still.

**Surface run**

- R4. Under the ground the mole moves at 3.2 m/s (5 m/s with Shift / RT), turning smoothly toward the stick direction relative to the camera. Its body rides 0.18 m under the terrain surface.
- R5. A dirt ridge rises along the path behind the mole (about 0.45 m wide, 9 cm high, lying on the terrain), kept for the last 1.5 km of digging.
- R6. Under the ground the mole is seen as a soft see-through outline through the turf, plus dirt puffs at the snout.
- R7. Hard ground stops the mole with a bonk (shake, puff, sound, a short line saying why): gravel and paved roads, building pads, props (tanks, bins, bale rows), tree trunks, chert rocks scattered in the soil, water, ground steeper than 37 degrees (bluffs). Dirt lanes and ground under tree crowns are slow (60 %).
- R8. Space / pad A pops up out of the ground, leaving a molehill; above ground the mole scurries at 1.6 m/s and can cross gravel, but not buildings, trunks, water or bluffs. Space again dives back in, only on diggable ground (a line says so otherwise).

**Worms and the hawk**

- R9. Worms live under the field. Within 4 m a worm shows as a faint pink wiggle on the soil; Q / pad B sends a worm-sense ripple that reveals every worm within 25 m for 4 s. A burrowing mole within 0.9 m eats a worm (slurp, +1; golden worms +3).
- R10. After 4 s above ground the hawk appears: a bird circling high with its shadow on the ground closing in. Diving loses it. If the shadow reaches the mole, the hawk swoops, takes up to 2 worms from the Worm Hunt score, and the mole dives (or is knocked aside if it is on hard ground). Not scary: no damage, no fail.

**Worm Hunt**

- R11. A Worm Hunt activity at a start ring beside the den: start card (goal, rules, controls), 3-2-1, 90 s, points in worms, saved best. Starting it makes you the mole if you aren't already. 16 worms spawn within 30 m of the den, 2 golden; eaten ones respawn so 12 are always out. Leave radius 60 m.
- R12. Quitting puts you (as yourself) just outside the ring like every game; finishing turns you back into yourself where the mole is.

**Deep dig**

- R13. Under the ground, C / pad X digs deep: the screen fades to a side-on slice of the ground under that spot (24 cells wide, 14 deep, 0.5 m cells): grass row, topsoil, red clay, chert gravel, limestone floor. Near a creek the slice is sand and gravel with a higher water table.
- R14. In the slice the stick, WASD or arrows dig one cell per push (held: one every 0.18 s). Chert rocks and limestone block; roots take two pushes; worms are eaten on entry; one treasure per slice (arrowhead, marble or horseshoe); a water seep spreads into dug cells next to it and a flooded mole is pushed back up. Digging up into the grass row, or E, returns to the surface run at the spot you went down. Worms eaten in the slice never count toward the Worm Hunt score (the Hunt clock keeps running while you are deep). The set's height is clamped below the lowest terrain within 20 m of the dive spot minus 30 m, and deep dig is refused where the slope is over 20 degrees.
- R15. Treasures found are remembered in the browser and named on screen ("Arrowhead: 1 of 3 kinds found").

**Place, HUD and tests**

- R16. A `mole` place in `src/world/places.ts` at (40, -440) with game status ready, map marker and fast travel.
- R17. While you are the mole the controls strip bottom left lists the mole keys (it already does this for the trampoline) and the prompt line says what you are doing ("Burrowing · 3 worms"). `world().status` gets burrowing, scurrying and deep for the F3 builder pill and tests.
- R18. Test state under `render_game_to_text().mole`; a headless `npm run check:mole`; a Playwright spec `tests/e2e/mole.spec.ts`.

### Scope Boundaries

- Deferred: stamina, Little mole / Big mole difficulty dials, Molehill Maze, compass goals, popping up under the horses/cows reaction, a Treasure Dig activity with a timer, persistence of ridges between visits, two-player modes, a shared GLB for whack-a-mole (whack-a-mole can import the procedural builder).
- Out: real holes in the terrain, terrain shader changes, a 3D tunnel camera.

---

## Planning Contract

### Key Technical Decisions

- KTD1. **The mole has no Rapier body.** Underground it follows `sampleHeight - 0.18`; above ground it follows `sampleHeight` and the hardness lookup decides what blocks it. The storybook mole passes under fences and between fence posts like a real one. This keeps `moleSim.ts` pure and drivable from Node, and avoids rebuilding the player's collider. The human's collider is disabled while you are the mole and re-enabled with `teleport` on leaving (same pattern as climbing into a vehicle). Ties to the animals thread's planned `BodySpec.step` hook later. (session-settled: user-approved — chosen over a cutaway with real tunnels in the open world: Rapier heightfields can't have holes and terrain shader work waits on WebGPU; governs R4-R8)
- KTD2. **Hardness is a lazy point query, not a grid.** `hardnessAt(x, z)` checks paths (`layout.paths`, distance to polyline vs half width), building footprints (`footprint` x 1.3 x scale), props (`propPlacements`), trees (a 4 m spatial hash over `treeSpots(hm)`, trunk 0.5 m blocks, crown 3 m slows), water (`waterLevelAt` above ground), slope (`slopeDegrees` > 37) and seeded chert (hash of the 1.5 m cell, ~2 % on soft ground). A full 1 m grid over the 2.4 km tile would be 5.8 M cells for a few lookups a frame.
- KTD3. **Ridge = non-indexed ribbon in a ring buffer.** Each new 0.25 m step writes one segment (4 quads across a 5-point hump profile) into slot `k % 6000` of preallocated position/normal/colour buffers and marks only that range for upload. Segments never join across a pop-up, so wrapping can't draw a stray strip. Molehills are one InstancedMesh (max 120, oldest reused).
- KTD4. **See-through outline by a second draw.** The mole group is drawn normally plus, while underground, a clone with a flat transparent material and `depthFunc: GreaterDepth`, `depthWrite: false`, so it shows only where the turf hides it. Works the same on the WebGL renderer today and the WebGPU port.
- KTD5. **Deep dig drawn as a boxed set 60 m under the dive spot.** No new Canvas or scene swap: the slice is built from boxes in a group placed 60 m below the surface, inside a dark inside-out box that hides everything else, lit with unlit vertex colours so terrain shadows can't reach it. The camera sits 9 m in front, side-on. The farm keeps running (animals, time of day) but is not seen. Entering and leaving use the fast-travel fade (`useFade`), instant under `?test`. (session-settled: user-approved — chosen over a cutaway: same reason as KTD1; governs R13-R15)
- KTD6. **Player.tsx gets one early return, at the very top of its useFrame** (before the vehicle and interactable `interact` block). When `mole.active`, Player hides its model group, keeps `player.motor.pos` on the mole (so the minimap, compass, activities' leave radius and test hooks keep working), skips its own camera and prompt, and returns. Travel and reset effects call `leaveMole()` first. Everything else lives in `src/games/mole/`. `becomeMole` records the frame it ran on, and the mole view ignores `frameInput.actions` on that frame, so the E or Space that started it (den, or the Worm Hunt start card) can't also leave or pop up, like `cardFrames` in Games.tsx.
- KTD7. **Controls reuse existing actions.** Pop/dive = `jump` (Space / A); worm sense = `seatDrop` (Q / B); dig deep = `toggleCrouch` (C / X); leave = `interact` (E / Y); fast = `sprint` (Shift / RT); move/look as usual. No new key bindings, which matches the playable-animals plan's verbs. `interact` on pad Y also sends `toggleFly`; Player isn't stepping, so it does nothing.
- KTD8. **Storybook size.** Body ellipsoid 0.4 m long, 0.26 m wide; procedural three.js meshes in `moleModel.ts` exporting `buildMole()` (named parts body, snout, pawL, pawR, tail) for whack-a-mole to reuse. (session-settled: user-directed — chosen over real 15 cm size: Ivan's choice; governs R3)
- KTD9. **Mole spot (40, -440) in the hay field south of the county road**: 0.9 degree slope, under 3.3 degrees within 25 m, no tree within 30 m, 56 m from the road, about 60 m from whack-a-mole's planned bed at (70, -492). (session-settled: user-directed — chosen over the lot by the house and workshop: too many games near the house; governs R1, R16)
- KTD10. **Hawk kept, gentle.** Appears after 4 s up, closes at 7 m/s from 25 m, swoop costs at most 2 Worm Hunt points and dives you. (session-settled: user-directed — chosen over dropping the hawk: "not too scary"; governs R10)
- KTD12. **Dirt puffs are rate-limited** to one every 0.35 s, so they can't fill the 64-slot shared fx pool.
- KTD11. **Sounds** go into `src/audio/sfx.ts` as small synth functions next to the others: `dig` (soft crunch, rate-limited), `slurp`, `clink` (chert), `screech` (hawk), `popUp`.

### Sequencing

U1 model and dig map, U2 sim, U3 view and Player hook, U4 worms/hawk/Worm Hunt, U5 deep dig, U6 HUD/place/sounds, U7 tests. Each unit compiles on its own.

---

## Implementation Units

### U1. Mole model and hardness lookup

- **Goal:** `buildMole()` and `animateMole(parts, t, moving, under)`; `createDigMap(hm)` returning `hardnessAt(x, z)` → `{ level: 0 soft | 1 slow | 2 hard | 3 wall, why }`.
- **Files:** `src/games/mole/moleModel.ts`, `src/games/mole/digMap.ts`.
- **Patterns:** `Props.tsx propPlacements`, `Buildings.tsx footprint`, `world/geometry.ts distToPolyline`, `Trees.tsx treeSpots`.
- **Test scenarios:** field (40,-440) soft; county road (36,-504) hard; house (-129,-521) wall; a pond centre wall; west bluff face wall; a tree trunk wall and 2 m from it slow; barn lane slow.

### U2. Mole simulation

- **Goal:** `MoleSim` with `step(dt, input)`: burrow/scurry speeds and turn rate, bonks, pop/dive rules, trail points with run breaks, molehills, events (bonk, pop, dive, eat) for sound and fx.
- **Files:** `src/games/mole/moleSim.ts`, `src/games/mole/mole.ts` (the live state: `mole.active`, `becomeMole`, `leaveMole`, `moleMode()`).
- **Test scenarios:** stays 0.18 m under for 60 m across the field; stops at the road edge; pop leaves a molehill; dive refused on gravel.

### U3. Open-world view, camera and Player hook

- **Goal:** `<Mole hm>` mounted in App beside `<Games>`: steps the sim from `frameInput`, chase camera (2.6 m back, 1.1 m up, mouse/right stick yaw and pitch), ridge ribbon, molehills, see-through outline, dirt puffs via `fx.puff`, den molehill + interactable. Player.tsx early return and leave-on-travel/reset.
- **Files:** `src/games/mole/MoleView.tsx`, `src/games/mole/Ridge.ts`, `src/App.tsx`, `src/player/Player.tsx`.

### U4. Worms, hawk and Worm Hunt

- **Goal:** worm field (spawn on soft ground, sense, eat), hawk state and drawing, `registerWormHunt(hm)` in `src/games/catalog.ts`.
- **Files:** `src/games/mole/worms.ts`, `src/games/mole/hawk.ts`, `src/games/mole/wormHunt.ts`, `src/games/catalog.ts`, `src/games/events.ts` (mole events).

### U5. Deep dig

- **Goal:** pure grid model (`deepDig.ts`: layers by depth and by creek distance, rocks, roots, worms, treasure, seep spread, step rules) and its view (`DeepDigView.tsx`), enter/leave with fade.
- **Files:** `src/games/mole/deepDig.ts`, `src/games/mole/DeepDigView.tsx`.
- **Test scenarios:** deep-dig worms don't change the Worm Hunt score; digging down through topsoil works; chert blocks; limestone blocks; roots take two pushes; seep floods a dug neighbour; digging into the grass row exits.

### U6. Place, HUD and sounds

- **Goal:** `mole` place (ready), status labels, controls strip while the mole, sfx.
- **Files:** `src/world/places.ts`, `src/world/store.ts` (`mole` field), `src/ui/Hud.tsx`, `src/ui/ActivityPanel.tsx`, `src/audio/sfx.ts`, README controls.

### U7. Tests and docs

- **Goal:** `tools/check-mole.ts` + `npm run check:mole`; `tests/e2e/mole.spec.ts`; register `mole` game state; docs/mini-games.md example line.

---

## Verification Contract

| Check | Command | Done when |
|---|---|---|
| Types and build | `npm run build` | passes |
| Lint | `npm run lint` | no new errors |
| Mole headless | `npm run check:mole` | all ok |
| Games layer | `npm run check:games` | all ok (unchanged) |
| Mole e2e | `npx playwright test tests/e2e/mole.spec.ts` | passes |
| Neighbours | `npx playwright test tests/e2e/games.spec.ts tests/e2e/character.spec.ts tests/e2e/trampoline.spec.ts` | pass |
| Look | screenshots under `?test` of the ridge, the outline, the hawk and the deep dig | viewed before shipping |

## Definition of Done

All checks above pass, screenshots were looked at, the branch `mole` is committed and bundled to Ivan's Mac (not merged), and project memory `mole.md` records what shipped.

### Deferred / Open Questions

- Whether Ivan wants stamina and the difficulty dials next.
- Real place where moles show up on the farm (the hay field is Ivan's pick for now).
