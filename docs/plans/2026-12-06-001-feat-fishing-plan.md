---
title: Pond fishing - cast, bite, reel, journal, derby - Plan
type: feat
date: 2026-12-06
artifact_contract: ce-unified-plan/v1
product_contract_source: ce-plan-bootstrap
execution: code
---

# Pond fishing - cast, bite, reel, journal, derby - Plan

## Goal Capsule

- **Objective:** the kids can take a rod at the house pond dock, cast a bobber into any farm pond, wait for a bite, hook it, reel it in against line tension and see what they caught (species and size) in a journal that keeps their best sizes; Amirah can do it in Helper mode where nothing can go wrong, older kids can play Normal or Pro, and a 3 minute derby gives a score to beat.
- **Means:** a pure fishing model in `src/games/fishing/` (species odds, bite timing, fight sim, session state machine) driven by the shared `src/games` layer (aim tool, floating `lure` projectile, activities, interactables, fx, sfx), with a small React view for rod, line, bobber, fish and dock.
- **Authority:** Ivan's approved pitch (https://claude.ai/artifact/LD81a7VnsriAX6a7n9mawN, "lets build it") > this plan > `docs/mini-games.md`, CLAUDE.md and existing code conventions.
- **Stop conditions:** stop and report if casting needs changes to `aim.ts`/`projectiles.ts` semantics that other games depend on, or if a walkable dock makes the player swim or fall through.
- **Execution profile:** branch `fishing` off Mac main 4b4c310, local commits only (no git remote), shipped to Ivan's Mac as a git bundle. No merge to main until Ivan says so.

---

## Product Contract

### Summary

A rod is a held tool. Charge and release to cast a floating bobber onto water. After a random wait the bobber nibbles and then dunks (a bite); hook it in time, then hold to reel while a tension bar shows how hard the fish pulls. Land it and the fish is shown with its species and length, logged in a journal with a best size per species. Helper, Normal and Pro change the hook window, fake nibbles and whether the line can snap. A derby at the house pond dock scores total inches in 3 minutes.

### Problem Frame

Fishing is on the kids' fridge list. The farm has eight carved ponds but nothing to do at them. Ivan approved a pitch that keeps fishing in the open world and grounds the fish in what is really stocked in Arkansas ponds.

### Requirements

**Rod and cast**

- R1. A rod rack on the house pond's west bank: E / pad Y takes the rod (held tool) or puts it back. The derby hands you the rod too.
- R2. With the rod: hold left click / RT to charge (power shows on the aim arc), release to cast. The bobber flies along the arc. Landing on water leaves it floating; landing on ground reels it back with a "Missed the water" message.
- R3. While the line is out the player stands still (frozen), holding the rod towards the bobber. Q / pad B reels in early (no catch).

**Bite and hook**

- R4. A bite comes after a random wait (Helper 1.5-3 s, Normal 2-6 s, Pro 3-9 s), preceded by 0 / 0-2 / 0-4 fake nibbles (small bobs). A bite dunks the bobber with a splash and a "!" callout.
- R5. Hook = Space / pad A, or a fresh left click / RT press, within the hook window (Normal 0.6 s, Pro 0.35 s; Helper hooks for you). Striking during a nibble scares the fish off (Normal and Pro; ignored in Helper). Missing the window: "It stole the bait".

**Fight**

- R6. Hold left click / RT to reel. The fish pulls in bursts that fade with its stamina. Tension rises with reeling and with the fish's pull; easing off lets the fish take line back. Tension at or over 1 for 0.8 s (Normal) or 0.45 s (Pro) snaps the line; Helper caps tension below 1 and never snaps.
- R7. The fish is landed when it reaches the bank/dock (distance under ~1 m from the rod).

**Species and catch**

- R8. Catches: bluegill, redear sunfish, largemouth bass, channel catfish, Old Whiskers (legend), snapping turtle, old boot. Odds depend on the depth under the bobber (carved pond depth) and the hour (`src/world/time.ts`), per the pitch table (e.g. catfish deep and at night, bass at dawn/dusk, Old Whiskers only at night in deep water).
- R9. Length in inches within each species' range, weight about length^3 / k. A landed catch is shown held up by the player for ~2.5 s with "Bluegill! 7.5 in" and a "New best!" when it beats the journal.
- R10. Journal: per species count and best length, saved in the browser (`farm-adventure:fishing:journal`). Shown in a small fishing panel while the rod is held.

**Modes**

- R11. Helper / Normal / Pro chosen at a sign next to the rack (E cycles), saved (`farm-adventure:fishing:mode`), default Normal. The current mode shows on the fishing panel.

**Derby**

- R12. "Pond derby" activity on the shared layer: start ring on the house pond's west bank, start card, 3 minute points round, score = total inches of fish landed (boots and turtles score 0), best saved. Quit with R as every game; leaving 40 m cancels. Places entry `fishing` moves to the house pond and becomes `ready`.

**Feel**

- R13. Sounds from `sfx.ts`: cast whoosh, plop, nibble tick, bite splash, reel ratchet clicks while reeling, line snap, landed ding.
- R14. Visuals: procedural rod held in the right hand that bends with tension, a line from the rod tip to the bobber that sags when slack and is straight when tight, a red-and-white bobber, the hooked fish showing at the surface near the end, a small plank dock and rod rack.

### Scope Boundaries

- Deferred: fish shadows swimming around the pond, bait switching, gamepad rumble, sitting on the dock, fish journal screen with art, creek fishing, keeping a fish in a bucket, the fish running left/right with stick steering.
- Outside: terrain or water shader edits (on hold for the WebGPU port), changing pond positions, any change to the rocks game or the big pond.

### Assumptions

- Spot: the house pond's west bank, dock at about (-311..-303, -627). Ivan's pitch put the dock on the big pond, but the rocks game owns that pond's west bank and the stone band; the coordinator was told and agreed. Free fishing still works at every pond, the big pond included.
- Old Whiskers keeps its placeholder name until Ivan names a family legend fish.
- Catch and release: nothing is carried away.

---

## Planning Contract

### Key Technical Decisions

- KTD1. **Pure model, no React.** `species.ts` (data, `rollCatch(depth, hour, rng)`), `fight.ts` (`newFight(species, len, mode)`, `stepFight(f, dt, reel)` returning tension/distance/landed/snapped) and `session.ts` (the line state machine: idle, cast, floating, nibble, bite, fight, landed, done) are plain TypeScript with an injectable RNG, so `tools/check-fishing.ts` drives them headless. (session-settled: user-approved: chosen over a physics/verlet line; the pitch's sketch is this same 1D tension model and it is testable.)
- KTD2. **Casting uses the shared aim tool and a floating lure.** The rod is a `Tool` (`chargeTime` 0.8, `speed` 14, `minSpeed` 5, `arc`, `clip.fire: 'OverhandThrow'`) whose `fire` launches `kind: 'lure', floats: true, life: 9999`. The projectile's `water` event starts the floating state only when the point is inside one of `getWater().ponds` (creeks are wade-only and out of scope: they reel back with "Cast into a pond"); the session then records the point and calls `removeProjectile(p)`, so from there the session alone owns the bobber position. `ground`/`rest` reels it back with "Missed the water". While the line is out the tool's `ammo` is 0 so aim.ts does not fire again; reel/hook read `frameInput` directly. (session-settled: user-approved: chosen over new buttons: RT/left click is already the tool fire input.)
- KTD3. **Standing still while fishing.** While the line is out the session calls `freezePlayer(0.2)` every frame. Player then ignores movement and jump, but `frameInput.actions` still carries `jump`, `fire` and `seatDrop`, which the session reads for hook and reel-in. Because Games ticks before Player, the fishing tick also deletes `toggleFly` and `doubleTap` from `frameInput.actions` while the line is out (same trick as the trampoline), so a double Space never takes off.
- KTD4. **Depth from the carved terrain.** Depth under the bobber = `waterLevelAt(x,z) - sampleHeight(hm,x,z)` (ponds are carved by `prepareWater` before anything reads them). Species prefer a depth (bluegill 0.7 m ... catfish 2.8 m, Old Whiskers 3.1 m) with a Gaussian weight, times a time-of-day weight from `useTime.getState().hour` bucketed dawn/day/dusk/night.
- KTD5. **One module-level fishing state, ticked from `<Games/>`.** `fishing.ts` exports `fishing` (session, mode, journal, `hm`) and `tickFishing(dt)`, called in Games.tsx's existing frame hook after `tickActivities`. The derby activity reads `activityRun` and adds points from a `fishing:catch` game event (new typed entry in `events.ts`).
- KTD6. **Hand position without touching the mixer.** Player.tsx publishes the right hand bone's world position and the facing yaw into `playerRequests` (`hand`, `facing`) each frame (two lines). The rod mesh is placed there and aimed, not parented to the bone (avoids character scale and retarget differences between skins).
- KTD7. **Walkable dock as a fixed Rapier cuboid.** `FishingView` mounts `<RigidBody type="fixed">` + `CuboidCollider` for the deck (inside `<Physics>`, which Games.tsx already is). Deck top 0.35 m above water so the motor's `waterDepth` is 0 and the player never swims on it.
- KTD8. **HUD:** The panel sits top left under the shared `.minigame` panel (stacked, same width); while the derby runs it shows only the prompt and tension bar, the journal list only in free fishing while idle. The tension bar has a marked danger notch (0.85 to 1) and shakes inside it, so colour is never the only cue. Outcome lines live in the panel, not the activity Callout: catches stay 2.5 s ("Bluegill! 7.5 in · New best!"), misses 1.5 s ("Missed the water", "It stole the bait", "It got scared", "The line snapped"), each with its sound; the bite "!" is a world-space marker over the bobber. The prompt names the key for the current step (idle: "Hold RT to cast"; floating: "Wait for the dunk, then A"; fight: "Hold RT to reel, let go in the notch"; Q/B reel in). The mode sign's prompt shows the mode ("Mode: Normal · E to change") and a change plays a tick and a toast. Original: a `FishingPanel` in `src/ui/` (rendered from `ActivityPanel`) shows while the rod is held: mode, state prompt ("Hold to cast", "Watch the bobber", "Reel! Ease off when red"), a tension bar, and the journal list. It reads a small zustand store `useFishingHud` updated at most ~10 Hz. Controls strip: the rod's keys via a shared `FISHING_CONTROLS` list (derby spec `controls`, and shown by the strip while the rod is held and no game runs). Free fishing = rod held with no activity running.

### Sequencing

U1 (model) -> U2 (session + rod tool + state) -> U3 (spot, rack, sign, derby, places) -> U4 (view: dock, rod, line, bobber, fish) -> U5 (HUD panel + sounds) -> U6 (tests, docs).

### Risks

- Freezing the player while fishing also blocks jump: intended, documented in controls.
- The dock appears in the farmstead screenshot view if visible from there; check `views.spec` and accept only after looking.
- The lure projectile is removed when it lands, so the shared Projectiles sphere never lingers next to the bobber.
- The hour only changes with [ ] or `#time=` (no pad control), so night fish need the keyboard or a URL. Documented in README and shown as "Bites best: Night" on the journal rows; a pad way to change time is an open question for Ivan.
- Tuning: reel speed vs pulls needs play; the headless check fixes the envelope (every species landable in Normal with a sane reel strategy, Helper never snaps).

---

## Implementation Units

### U1. Species, odds and fight (`src/games/fishing/species.ts`, `fight.ts`)

- **Goal:** R4 timing tables, R6, R8, R9.
- **Requirements:** R4, R6, R8, R9, R11.
- **Files:** create `src/games/fishing/species.ts`, `src/games/fishing/fight.ts`, `tools/check-fishing.ts`; modify `package.json` (`check:fishing`).
- **Approach:** `SPECIES` array (id, name, len range in, k, colour, pref depth, time weights, pull, stamina, scores). `MODES` table (wait range, nibbles, hook window, snap time, tension cap, early-strike rule). `timeBucket(hour)`. `rollCatch(depth, hour, rng)`. `newFight`, `stepFight(f, dt, reeling)`: bursts every 0.6-1.8 s scaled by remaining stamina; tension eases toward `reeling ? 0.32 + pull*0.95 : pull*0.4`; distance shrinks while reeling under 1, grows with pull when not; snap after `snapTime` at tension >= 1.
- **Test scenarios:** at 0.5 m depth at noon bluegill is most likely and catfish rare; at 3 m at night catfish dominates and Old Whiskers appears (~1 in 30); Old Whiskers never by day; Helper: holding reel the whole time never snaps and lands every species; Normal: a pulse strategy (reel while tension < 0.85) lands bluegill, bass and catfish within 60 s; Normal: holding reel continuously on a catfish snaps; Pro snaps sooner than Normal.
- **Verification:** `npm run check:fishing`.

### U2. Session state machine and rod tool (`session.ts`, `rod.ts`, `fishing.ts`)

- **Goal:** R1-R7, R9, R10 logic.
- **Requirements:** R2-R7, R9, R10, R13.
- **Files:** create `src/games/fishing/session.ts`, `src/games/fishing/rod.ts`, `src/games/fishing/fishing.ts`, `src/games/fishing/journal.ts`; modify `src/games/events.ts` (`fishing:catch`), `src/games/Games.tsx` (tick + game state), `src/games/playerApi.ts` (`hand`, `facing`), `src/player/Player.tsx` (publish them).
- **Approach:** per KTD1-KTD5. Session input each tick: `{ hookPressed, reelHeld, reelInPressed }` from `frameInput` (jump/fire, fireHeld, seatDrop). Landing: emit `fishing:catch` { species, length, weight, newBest }, `playClip('PickUp_Table')`, journal update. `registerGameState('fishing', ...)` exposes state, species, tension, distance, mode, journal counts. Test hook `forceBite()` for e2e.
- **Test scenarios:** headless: cast onto the house pond from the dock lands floating; a cast into the main creek reels back; double Space while the line is out keeps the player grounded (e2e); cast at the ground returns 'missed'; with a seeded RNG a bite arrives inside the mode's wait range; hook in window starts a fight; strike during a nibble in Normal ends 'spooked'; no strike: 'stolen' after the window; Helper auto-hooks; landing logs the journal and a second smaller catch keeps the best; reel-in early returns to idle and gives the tool back.
- **Verification:** `npm run check:fishing`.

### U3. Spot, rack, mode sign and derby

- **Goal:** R1, R11, R12.
- **Requirements:** R1, R11, R12.
- **Files:** create `src/games/fishing/derby.ts`, `src/world/fishingSpot.ts` (dock, rack, sign, ring coordinates); modify `src/games/catalog.ts`, `src/world/places.ts` (`fishing` at the house pond, `ready`, blurb), README "Mini games".
- **Approach:** interactables via `registerInteractable` (rack: take/put back; sign: cycle mode). Derby: `registerActivity({ id: 'fishing-derby', place: 'fishing', start: ring on the bank, scoring: 'points', units: 'in', duration: 180, leaveRadius: 40, controls: FISHING_CONTROLS })`; onStart equips the rod (remember if it was already held) and listens for `fishing:catch`; onEnd unhooks, resets the line (a fish still on the line when the clock runs out is lost; the panel says "Time's up"), and takes the rod back only if the derby gave it.
- **Test scenarios:** headless: rack interactable toggles the tool; sign cycles Normal -> Pro -> Helper and saves; derby start equips, a synthetic catch adds rounded inches, boot adds 0, quit leaves no best; finishing saves the best.
- **Verification:** `npm run check:fishing`, `npm run check:games`.

### U4. Fishing view (`src/games/fishing/FishingView.tsx`)

- **Goal:** R14.
- **Requirements:** R14.
- **Files:** create `src/games/fishing/FishingView.tsx`, `src/games/fishing/fishMesh.ts`; modify `src/games/Games.tsx` (mount).
- **Approach:** dock deck + 4 posts + collider (KTD7); rack (two posts, rail, rod) and sign; rod = 5 tapered cylinder segments bent by tension, at `playerRequests.hand`, pointing forward-up when idle and towards the bobber when the line is out; line = `THREE.Line` with 16 points on a sagging quadratic from tip to bobber; bobber = red/white half spheres following session position with bob/dunk offsets; hooked fish: species mesh under the bobber, visible in the last 4 m; landed fish: mesh held at the hand for 2.5 s. Fish mesh: ellipsoid body + tail fin + eye, scaled per species, whiskers for catfish, shell for turtle, boot shape for boot.
- **Verification:** browser screenshots at fixed advanced time in `?test` (card, casting, fight, catch).

### U5. Fishing panel and sounds

- **Goal:** R10, R11, R13 visible.
- **Requirements:** R10, R11, R13.
- **Files:** create `src/ui/FishingPanel.tsx`; modify `src/ui/ActivityPanel.tsx` (render it; strip shows `FISHING_CONTROLS` while the rod is held and no game runs), `src/ui/hud/games.css`, `src/audio/sfx.ts` (`reel`, `snap`, `nibble`).
- **Approach:** KTD8. Tension bar green/amber/red. Journal rows: name or ??? with the best length.
- **Verification:** browser screenshot.

### U6. Tests and docs

- **Goal:** prove it, document keys.
- **Files:** extend `tools/check-fishing.ts`; create `tests/e2e/fishing.spec.ts`; modify README (keys, mini game list), `docs/mini-games.md` (example list line).
- **Test scenarios (e2e):** `#at=` beside the rack, E takes the rod; a test hook `castAt(x,z)` (fire needs pointer lock, which headless Chromium lacks) puts the bobber on the pond (state floating); `window.__fishing.forceBite()` (test hook) then Space hooks; hold fire until landed; journal count 1 and the catch event fired. Derby: E card, E start, countdown, score > 0 after a forced catch; R quits.
- **Verification:** `npm run build`, `npm run lint`, `npm run check:fishing`, `npm run check:games`, `npx playwright test tests/e2e/fishing.spec.ts tests/e2e/games.spec.ts`.

---

## Deferred / Open Questions

- Which pond the kids really fish, and whether the neighbour's south pond belongs in the game (asked in the pitch).
- Real family legend fish name.
- Tension and reel speeds need play-testing by the kids.
- Night fishing on a controller: no pad control for the hour today.
- Derby ending mid-fight loses the fish; Ivan may prefer a grace period.
- Hooked fish far out: only the bobber pulling under and the bent rod show it until the last 4 m.

---

## Verification Contract

| Gate | Command |
| --- | --- |
| Types + build | `npm run build` |
| Lint | `npm run lint` |
| Fishing headless | `npm run check:fishing` |
| Games headless | `npm run check:games` |
| Browser | `npx playwright test tests/e2e/fishing.spec.ts tests/e2e/games.spec.ts` |

## Definition of Done

- All gates above pass in the cloud container.
- Existing games and the trampoline checks still pass.
- Fishing place is `ready` at the house pond with a real blurb; PLACEHOLDER comment removed.
- Commit on branch `fishing`, bundled into project files for Ivan's Mac; main untouched.
