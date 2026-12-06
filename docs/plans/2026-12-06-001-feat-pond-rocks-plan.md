---
title: Pond rocks - skip and chuck rocks at the big pond - Plan
type: feat
date: 2026-12-06
artifact_contract: ce-unified-plan/v1
product_contract_source: ce-plan-bootstrap
execution: code
---

# Pond rocks - skip and chuck rocks at the big pond - Plan

## Goal Capsule

- **Objective:** At the big pond in the south pasture, a kid can pick up rocks, see a guide arc while aiming, skip flat stones across the water or heave big rocks for splashes, play three short games (Skip it, Knock the cans, Big splash), and find their best results on a skip board under their character's name after reloading the page.
- **Means:** a pure skip model and board store in `src/games/rocks/` on top of the shared `src/games` layer (KTD1, KTD4), drawn by one scene component `src/scene/RockPond.tsx` (KTD6).
- **Authority:** Ivan's messages in the project thread (big pond; skipping and chucking; targets; guide arc; mouse/keyboard or controller; board saved locally; name from the player avatar) > the pitch (https://claude.ai/artifact/7ge9uvaCPQJRzAZeXMmZAo) > this plan > repo conventions (CLAUDE.md, docs/mini-games.md, README "Mini games").
- **Stop conditions:** stop and report if the existing `npm run check:games` stone cases (plain skip rule) or the trampoline/games e2e specs break, or if the pond edge has no dry flat spot for a start ring.
- **Execution profile:** one branch `rocks` off main 8fa66e4, local commits only (no git remote), shipped to Ivan's Mac as a git bundle. No merge to main until Ivan says so.

---

## Product Contract

### Summary

Rock throwing moves from a creek placeholder to the big pond (`big-pond`, centre (369, 505), water 40 x 24 m, long axis east-west). The player throws along the long axis. Flat stones skip with a model that rewards tilt near 20 degrees, a shallow entry and a well-timed release; big rocks are chucked overhand for splashes. Targets stand on the dam and float on the water. A skip board keeps each character's bests in the browser.

### Problem Frame

Ivan said the creek is too small in game for skipping and suggested a larger pond. The kids both skip and chuck. They need something to aim at and help aiming, and want their results kept and named.

### Requirements

**Spot and rocks**

- R1. Place `rocks` moves to the big pond's west bank (start ring near (343, 505), ground 0.5-1.5 m above the water), facing east along the long axis; map marker, fast travel and blurb updated, `game.status` 'ready', PLACEHOLDER comment removed.
- R2. A rock pile by the start: E / pad Y at the pile gives a hand of rocks (5 per pickup) and plays `PickUp_Table`. The held rock kind (flat skimmer or big rock) is chosen by the game; Free throw alternates nothing and gives skimmers, Big splash gives big rocks.

**Throwing, skipping, guide arc**

- R3. Aim with right mouse / LT; the guide arc shows while aiming on Easy and Normal, and for skimmers it also marks where the stone first touches the water. Pro hides the arc.
- R4. Hold left mouse / RT to charge, release to throw. Releasing within 0.25 s after the charge fills is a perfect release (full spin); later releases lose spin; early releases throw softer with medium spin.
- R5. While aiming a skimmer, mouse wheel / LB-RB tilt the stone between 0 and 45 degrees (shown in the status line); camera zoom is suppressed while aiming. Easy locks tilt at 20 degrees.
- R6. Skimmers use the skip model: a skip happens when horizontal speed is above about 2.2 m/s, the entry angle is under the assist's window (Easy 45, Normal 32, Pro 25 degrees), and tilt quality times spin is enough; each skip keeps most of the forward speed and loses spin; low spin makes the tilt wobble. A good Normal throw at full power gets roughly 12-25 skips and can reach the far dam.
- R7. Crouching (C / pad X) lowers the release height, which makes the entry shallower.
- R8. Big rocks are heavy (lower speed, overhand clip), never skip, and make a splash sized by rock size and speed.

**Targets and games**

- R9. Targets: cans on posts along the north edge, cans on a log at the far (east) end, three floating rings on the water in front of the start, and a splash buoy about 10 m out. Hit cans fall and stand back up between rounds.
- R10. Skip it: 5 throws, score = total skips, callout with each skip count; a stone reaching the far dam scores a +5 bonus. Medal shout at the end: bronze 30, silver 60, gold 90.
- R11. Knock the cans: 60 s, 10 points per can, 20 if the stone skipped before hitting it; all cans down ends the round early with a time bonus.
- R12. Big splash: 5 big rocks, points by splash size and closeness to the buoy; no way to fail.
- R13. Each game has a start card (goal, rules, controls), the controls strip and quit per docs/mini-games.md.

**Assist and board**

- R14. Assist level Easy / Normal / Pro, remembered in the browser, changeable at a sign by the start like the trampoline's assist sign. First-time default: Normal.
- R15. The skip board stores, per character name (the current avatar's `name` from `src/player/characters`), best single-throw skips, best Skip it total, best cans and best splash, with dates, in localStorage `farm-adventure:board:rocks`. It survives reloads, ignores corrupt data, and is drawn on a plank sign by the start (top 6 names by best throw).
- R16. Free throwing outside a game: at the pile you can still pick up rocks and throw; single-throw bests from free throws count on the board.

### Scope Boundaries

- Deferred: Ring rally as its own scored game (rings are targets in Skip it only as a bonus +3 each), bobbing can, slow-motion follow camera, a sidearm clip from outside our libraries, lucky flat rocks, touch controls, hand-entered player names.
- Outside: moving or reshaping ponds, Terrain shader edits, audio assets (sounds come from `sfx.ts` synths).

### Assumptions

- The heightmap around the big pond predates the pond: on the north and east sides the ground sits 0.2-1.8 m below the water level, while the west and south banks sit 0.5-2 m above it. Rocks takes the west bank as pitched; the fishing pitch's dock (also west bank, (350, 505)) fits better on the dry south bank (~(365, 518)). Flagged to the coordinator, not changed here.
- Character names are what `CHARACTERS` lists today (Explorer, Cora, Roland, Kid A-D); renaming kids later renames board rows going forward, old rows keep the old name.

---

## Planning Contract

### Key Technical Decisions

- KTD1. **Opt-in skip model in projectiles.ts.** `LaunchOptions` gains `skipper?: { tilt: number; spin: number; window: number; shape: number }`. With it, `step()` uses `skipModel()` from `src/games/rocks/skip.ts` (pure function: input entry state, output skip/sink and new velocity/spin/tilt). Without it the current rule (>6 m/s, <20 deg, x0.8) runs unchanged, so other games and existing checks keep their numbers.
- KTD2. **Release timing in aim.ts.** `Shot` gains `overHold` (seconds the button stayed down after the charge filled). Tools ignore it unless they care. Rocks maps it to spin.
- KTD3. **Tilt input.** `InputFrame.zoom` already carries wheel and LB/RB. While `aimState.aiming` and the held tool has `tilt: true`, CameraRig skips its zoom and the rocks game reads `zoom` as tilt change. No new input keys.
- KTD4. **Board store** `src/games/rocks/board.ts`: pure TS, versioned JSON `{ v: 1, rows: { [name]: { bestThrow, bestTotal, bestCans, bestSplash, at } } }`, try/catch on storage, a `boardVersion` counter for the sign to redraw. Name from `characterById(useWorld.getState().character).name`.
- KTD5. **Games on the shared layer**: three `registerActivity` specs plus a free-throw pile and an assist sign as interactables, one `controls.ts` shared list, the same pattern as `src/games/trampoline/`.
- KTD6. **Drawing**: `src/scene/RockPond.tsx` draws posts, log, rock pile, buoy, rings, assist sign and the board plank (CanvasTexture redrawn on `boardVersion`). Cans use the shared `can` targets; rings and buoy are `custom` targets drawn here. Big rocks are drawn by `<Projectiles/>` scaled by radius (stone kind with larger radius).
- KTD7. **Clips**: skimmer fire `Melee_Hook` (level arm swing, best available sidearm in the 42 clips), big rock fire `OverhandThrow`, aim `Pistol_Aim_Neutral`, pickup `PickUp_Table`.

### Sequencing

U1 skip model (pure, testable) -> U2 projectile/aim/input hooks -> U3 board + assist -> U4 place, pile, tool -> U5 games -> U6 scene -> U7 tests and docs.

### Risks

- Tuning: skip counts depend on speed and entry; the headless check pins the target ranges so tuning stays honest.
- The east dam may be sloped or wet in the heightmap after pond carving; U4 finds the spot with `sampleHeight` vs `waterLevelAt` and records it.

---

## Implementation Units

### U1. Skip model (`src/games/rocks/skip.ts`)

- **Goal:** pure skip/sink decision and post-skip state.
- **Requirements:** R6, R7, R8
- **Files:** `src/games/rocks/skip.ts`
- **Approach:** `skipModel({ vh, vy, tilt, spin, window, shape, rand })` returns `{ skip, vyOut, keep, spinOut, tiltOut }` per the pitch simulator: quality `q = exp(-((tilt-20)/14)^2) * shape`; skip when `shape > 0 && vh > 2.2 && entry < window && q > 0.15 && spin > 1.5`; `vyOut = max(-vy*0.5*q, 0.11*vh*q*min(1, spin/6))`, `keep = 0.86 + 0.08*q`, spin x0.9, tilt wobble +/-6 when spin < 4 (seeded). `spinFromRelease(overHold, power)` maps R4.
- **Test scenarios:** 20 deg / 12 m/s / full spin skips 8+ times in a loop sim; round stone (shape 0.55) 0-2; shape 0 never; steep entry sinks on first touch; low spin ends sooner than high spin.
- **Verification:** `npm run check:rocks` cases pass.

### U2. Projectile, aim and input hooks

- **Goal:** let rocks use the model, release timing and tilt without changing other tools.
- **Requirements:** R3, R4, R5
- **Files:** `src/games/projectiles.ts`, `src/games/aim.ts`, `src/controls/CameraRig.tsx`, `src/games/Games.tsx` (first-skip marker on the arc)
- **Approach:** KTD1-3. `predictPath` unchanged; the rocks tool computes the first water touch from the path and stores it in `aimState.marker` (optional field) which `AimArc` draws as a ring. Tool gets optional `tilt?: boolean`.
- **Test scenarios:** existing check-games stone cases still pass; a skipper projectile with Easy params skips more than the plain rule at the same launch.
- **Verification:** `npm run check:games`, `npx tsc -b`.

### U3. Board and assist (`src/games/rocks/board.ts`, `src/games/rocks/assist.ts`)

- **Goal:** persisted per-name bests and per-browser assist level.
- **Requirements:** R14, R15
- **Approach:** KTD4; `recordThrow(skips)`, `recordGame(kind, value)`, `topRows(n)`; corrupt JSON -> empty board. Assist sign cycles Easy/Normal/Pro with E / pad Y, stored in `farm-adventure:rocks-assist`.
- **Test scenarios:** record, reload (re-import with same storage) and read back; corrupt value ignored; two names kept apart; only better values replace.

### U4. Spot, pile and tool (`src/games/rocks/rocks.ts`, `src/world/places.ts`)

- **Goal:** the place, rock pile, rocks tool and free throwing.
- **Requirements:** R1, R2, R16
- **Approach:** start ring on the west bank (~(343, 505)), checked dry; arrive facing east (yawDeg 270, since 0 = north and 90 = west). Tool factory `rocksTool(kind, assist)` wraps `launch` with `skipper` for skimmers, radius 0.06 skimmer / 0.16 big rock, speeds 8-17 / 5-10 m/s, ammo from the pile. Free-throw `projectile:water` skip counts feed `recordThrow`.
- **Verification:** headless: pile gives ammo; a free throw east-to-west records a best throw.

### U5. Games (`src/games/rocks/skipIt.ts`, `cans.ts`, `splash.ts`, `controls.ts`, catalog line)

- **Goal:** three games with start cards.
- **Requirements:** R9-R13
- **Approach:** per KTD5; targets registered on start and removed in `onEnd`; Skip it counts throws via projectile events and ends after the 5th stone settles; medals via `shout()`.
- **Test scenarios:** Skip it total equals sum of skips; can round ends early when all cans fall; splash scores more near the buoy.

### U6. Scene (`src/scene/RockPond.tsx`, mounted next to Trampoline in App/Games)

- **Goal:** posts, log, pile, buoy, rings, assist sign, board plank.
- **Requirements:** R9, R15
- **Approach:** KTD6; positions from a shared `src/games/rocks/layout.ts` so logic and drawing agree.

### U7. Tests and docs

- **Files:** `tools/check-rocks.ts` + `check:rocks` script, `tests/e2e/rocks.spec.ts`, README "Mini games" keys, docs/mini-games.md example line.
- **e2e:** open at the start ring, E twice, advance past countdown, throw with the mouse, check `render_game_to_text().games` and `rocks` state; reload and see the board row persists.

---

## Deferred / Open Questions

- Deferred: Ring rally as a game, slow-motion camera, better sidearm clip. Not blocking.

---

## Verification Contract

| Gate | Command |
|---|---|
| Types | `npx tsc -b` |
| Lint | `npm run lint` |
| Headless | `npm run check:rocks`, `npm run check:games`, `npm run check:trampoline` |
| Browser | `npx playwright test tests/e2e/rocks.spec.ts tests/e2e/games.spec.ts` (cloud: Playwright browser path symlink per character.md) |
| Look | test-mode screenshots of the card, the arc with marker, a skip run and the board |

---

## Definition of Done

- All requirements met or explicitly deferred above; docs/mini-games.md "Before you call it done" checklist ticked.
- Gates above pass; existing games keep their numbers.
- No abandoned experiment code left in the diff.
- Branch `rocks` committed locally and bundled to project files for the Mac.
