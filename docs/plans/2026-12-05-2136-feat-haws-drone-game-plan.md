---
title: Haw's Drone - Plan
type: feat
date: 2026-12-05
artifact_contract: ce-unified-plan/v1
product_contract_source: ce-plan-bootstrap
execution: code
---

# Haw's Drone - Plan

## Goal Capsule

- **Objective:** A kid standing on the north hay field can fly a small drone through ring courses over the real farm, including low runs under the creek trees and along the west bluff, and can always see the drone and the next ring while doing it.
- **Means:** a Node-runnable drone sim piloted from a pad, ring courses on the shared `course.ts`, flight corridors cleared in the tree scatter, and a see-through cutout in the tree materials between camera and drone (KTD1, KTD3, KTD4).
- **Authority:** Ivan's direction in the project thread and this Product Contract, then the pitch page (`/mnt/project-files/farm-adventure/drone/index.html`), then `docs/mini-games.md`.
- **Stop conditions:** stop and report if trees cannot be thinned along a corridor without moving creeks or bluffs (CLAUDE.md forbids that), or if the see-through cutout cannot be applied to the forest materials without breaking the WebGL build.
- **Execution profile:** one branch `drone` off main `6e3cda2`, local git only, shipped to Ivan's Mac as a git bundle. Not merged to main until Ivan says so.

---

## Product Contract

### Summary

Add Haw's Drone: a launch pad on the north hay field with four start rings (three ring time trials and a balloon-pop round), a procedural drone the player flies from the pad, and the visibility work that makes the two tree courses playable.

### Problem Frame

The kids' list asks for "Haw hee's drone: flying time trial / shooting". The pitch placed three courses on the real terrain, and two of them (Creek Tunnel, Bluff Line) fly 3 m above the ground through woods where tree cover is 60 to 100%. In the game today the woods are dense (6 m scatter grid, broadleaf crowns widened 1.4x so the canopy closes) and the third-person camera sits behind its subject. A drone flying low through those woods would be hidden by leaves and trunks most of the time. Ivan said this is the biggest thing to get right.

### Requirements

**Flying**

- R1. The player starts a drone game at the pad, the drone lifts off from the pad, and the player's character stays standing at the pad while the drone flies.
- R2. The drone has two assist levels. Easy stops and holds its height when the sticks are released. Pro keeps drifting and climbs with the throttle.
- R3. Hitting the ground, a trunk, a building or a vehicle bumps the drone and costs time on Pro. It never ends the run.
- R4. Flying into leaves slows the drone and shows it (rustle, leaf burst). Leaves are not a crash.
- R5. The drone cannot climb more than 120 m above the ground or go more than 650 m from the pad. Past the range it turns back toward the pad. The kid is told why ("Too far, heading home", "Can't go higher"), and a bump plays a thud and shows "+2 s" on Pro.

**Courses**

- R6. Three ring time trials use the pitched gates: Hay Field Hop (8 rings, then land on the pad), Creek Tunnel (12 rings, last one is the finish) and Bluff Line (16 rings, last one is the finish).
- R7. Every ring on the two tree courses has an open flight line to the next ring: no trunk or bluff rock stands within the corridor, and the ring itself is clear of the ground.
- R8. Easy and Pro runs keep separate saved bests.

**Visibility**

- R9. While piloting, any tree between the camera and the drone is see-through around the line of sight, so the drone is visible in the creek and bluff woods.
- R10. The next ring is visible through leaves and terrain, and a guide line runs from the drone to it.
- R11. The player can switch between the chase camera and an FPV camera on the drone's nose.

**Shooting**

- R12. Balloon pop: 20 balloons over the hay field, 60 seconds, the drone fires foam darts, points per balloon.

**Fit with the game**

- R13. The drone games follow `docs/mini-games.md`: start card, controls strip, R quits and leaves the player just outside the ring, results card, place marked ready on the map.

### Key Decisions

- **Foam darts are the drone's projectile.** (session-settled: user-directed — chosen over water or bubbles: Ivan answered "Shoot foam darts".) Governs R12.
- **Pad at (95, −455) and the pitched course gates.** (session-settled: user-approved — chosen over a yard pad or the machine-shed clearing: Ivan said "locations are ok for now".) Governs R1, R6.
- **Getting through the trees with good visibility is the first priority.** (session-settled: user-directed — Ivan: "Biggest thing is to make sure the drones can get through the trees with the right visibility for some of these courses.") Governs R4, R7, R9, R10.

### Scope Boundaries

- Not built: the photo hunt and drone delivery modes from the pitch, Mode 2 stick layout, a Normal assist level between Easy and Pro, battery and wind on Pro, ghost replays, per-character leaderboards, touch-screen drone buttons (the game is played with keyboard and pad). They are not needed for the courses or the visibility goal.
- Considered and not built: real tree-crown colliders. Crowns pass through by design (R4), and the scene has ~80k trees, so crown colliders would cost physics time for no gameplay gain.
- Considered and not built: thinning the whole creek and bluff woods. Corridors only (KTD3) keep the woods dense, so the creek still reads as a tunnel.

#### Deferred to Follow-Up Work

- Photo hunt, delivery, Mode 2, Normal assist, wind and battery, ghost runs, family leaderboards (pitch "Modes" and "Easy vs hard" sections).
- A drone model matched to Haw's real drone, once Ivan says which one.

### Outstanding Questions

- Who Haw is and which real drone to copy (deferred: affects the model only).

---

## Planning Contract

### Key Technical Decisions

- KTD1. **Own drone sim in `src/games/drone/sim.ts`, moved by a Rapier kinematic character controller with a 0.25 m ball.** Mirrors `src/player/motor.ts` (kinematic controller, sliding collisions against heightfield, trunks and props) and keeps the sim runnable from Node like `src/vehicles/sim.ts`. A dynamic rigid body was rejected: arcade handling on Easy needs direct velocity control, and the heightfield clamp the player motor uses is simpler. Collision group: a new `GROUP_DRONE` in `src/physics/colliders.ts` that collides with world and vehicles and not with the player. Rapier groups must match both ways, so `src/vehicles/sim.ts` adds `GROUP_DRONE` to the vehicle collider filter, and the drone controller uses `groups(GROUP_DRONE, GROUP_WORLD | GROUP_VEHICLE)`.
- KTD2. **Courses are `Course` objects for the shared `CourseRun` with `kind: 'ring'` gates.** Each gate stores x, z, height above ground (`above`) and a heading derived from the neighbouring gates. `above` is raised to at least ring radius + 0.5 m so no ring cuts the ground (R7). The landing at the end of Hay Field Hop is a game-side check after the last ring, because `course.ts` has no landing gate. Gate positions come from `/mnt/project-files/farm-adventure/drone/courses.json` (agl column), with the duplicate creek finish (128, −120) folded into (130, −125). Ring radius is 3 m on Easy and 2.5 m on Pro. Bluff Line low gates that sit on the rock face (bluff rock colliders from `bluffRocks(hm)`) move downhill off the face in `courses.ts` until no rock collider comes within 2 m of a leg or ring opening; rocks are never removed (CLAUDE.md: bluffs are fixed barriers).
- KTD3. **Flight corridors are cut in the tree scatter, the same way parked vehicles get a clear lane.** `src/games/drone/courses.ts` exports the course polylines as pure data. `scatterTrees` in `src/scene/Trees.tsx` treats a tree as `blocked` when its trunk is within the corridor half-width (largest ring radius + 1.5 m, so 4.5 m) sideways of any stretch of a course leg whose interpolated height is below 16 m above ground, including the low part of a leg that climbs above 16 m. Stretches high above the canopy keep their trees. This removes trunks from the flight line (R7) and leaves the canopy around it, so neighbouring crowns still arch over the creek. It changes `treeSpots`, so tree colliders and the forest follow automatically.
- KTD4. **See-through cutout in the tree materials while piloting.** A shared uniform block in a new `src/scene/seeThrough.ts` holds the camera point, the drone point and a radius. Forest leaf and bark materials (near and mid LODs in `src/scene/Forest.tsx`) get a fragment-shader patch through `onBeforeCompile` that discards fragments inside the capsule from the camera to 1 m short of the drone, with a dithered edge. The leaf materials already carry the wind patch from `addWind()` in `natureModels.ts` (its own `onBeforeCompile` and `customProgramCacheKey`), and they are cached and shared with understory bushes. `patchSeeThrough` wraps the existing `onBeforeCompile` (calls it, then adds the discard) and appends `-seethrough` to the existing cache key; shared bushes using the same material are cut out too. Radius 0 turns it off, so walking and driving look unchanged. Rejected: fading whole tree instances (pops, and a single crown can cover the screen) and pulling the camera in front of crowns (crowns have no colliders to ray-cast, and in a tunnel the camera would end up inside the drone). The renderer is WebGL (`src/App.tsx`); the `webgpu` branch will need the same cutout in TSL.
- KTD5. **The next ring draws on top.** `CourseView` in `src/games/Games.tsx` gets an option to render the next gate with `depthTest` off, a high render order and partial opacity, so it shows through leaves and hills (R10). The drone game draws its own guide line from the drone to the next ring centre.
- KTD6. **Piloting borrows the driving pattern.** A small `pilot` state in `src/games/drone/pilot.ts` says whether the player is flying the drone. `src/player/Player.tsx` checks it the way it checks `garage.driving`: the character stands in an idle pose at the pad, takes no movement input and does not drive the camera. While `pilot.active`, Player.tsx returns before the vehicle and interact block and handles no actions (interact, toggleFly, fire, crouch, emotes): E is the drone's climb key and must not reach the assist sign or other interactables. Drone.tsx reads those actions from `frameInput` itself, and the assist sign's label is null while a drone run is active. `src/games/drone/Drone.tsx` (mounted inside `<Physics>` next to `<Games/>`) steps the sim and owns the camera while piloting.
- KTD7. **Controls reuse the game's existing actions** rather than the pitch's pad layout. Keyboard: WASD fly, mouse turns, Space/E up, Q/C down, Shift boost, left click shoots, F switches camera. Pad: left stick flies, right stick turns, A up, B down, LT boost, RT shoots, Y switches camera. A and B already mean up and down for character flying, RT already fires tools, and F and pad Y both send `toggleFly`, which has no other meaning while piloting. Two quick taps of Space or pad A also send `toggleFly` with `doubleTap`, so the camera switches only when `doubleTap` is not in the same frame's actions. The pitch's RT/LT-for-height layout was dropped because RT is the game's fire button.
- KTD8. **Assist is a sign at the pad, like the trampoline's assist sign.** `src/games/drone/assist.ts` stores Easy or Pro in localStorage and cycles it with E. Pro runs register under activity ids with a `-pro` suffix, so the shared best-saving in `activities.ts` keeps them apart (R8).
- KTD9. **Darts are real projectiles, not instant rays.** Balloon pop launches `kind: 'dart'` projectiles (`src/games/projectiles.ts`) from the drone's nose at ~45 m/s with low gravity, so kids see each dart fly. Targets are `kind: 'balloon'` in `src/games/targets.ts`. Hitscan was rejected because an instant hit is invisible from the chase camera.

### High-Level Technical Design

Frame order while piloting:

```mermaid
flowchart TB
  A[InputPump reads frameInput] --> B[Games ticks activities, projectiles, targets]
  B --> C[Drone.tsx: sim.step with frameInput and assist]
  C --> D[CourseRun.update prev to cur, landing check]
  C --> E[Camera: chase or FPV]
  E --> F[seeThrough uniforms: camera point, drone point, radius]
  F --> G[Forest leaf and bark shaders discard inside the capsule]
  D --> H[CourseView draws next ring on top, guide line]
```

Piloting state:

```mermaid
stateDiagram-v2
  [*] --> OnFoot
  OnFoot --> Card: E at a drone start ring
  Card --> OnFoot: Esc / R / pad B
  Card --> Countdown: E / Enter / pad A
  Countdown --> Flying: Go (drone on pad, character frozen)
  Flying --> Results: last ring or landing (time trial), clock ends (balloons)
  Flying --> OnFoot: R quits (drone back on pad, player outside ring)
  Results --> OnFoot
```

### Output Structure

```text
src/games/drone/
  sim.ts         flight model and collisions (no React)
  courses.ts     the three courses and their corridors (pure data)
  pilot.ts       who is flying, the live sim
  assist.ts      Easy / Pro sign at the pad
  droneGames.ts  registers the three time trials and balloon pop
  Drone.tsx      drone and pad models, camera, guide line, see-through, sounds
src/scene/seeThrough.ts   shared cutout uniforms and the shader patch
tools/check-drone.ts      headless checks
tests/e2e/drone.spec.ts   browser test
```

### Assumptions

- Ring centres use the pitch's heights above ground; the actual crown heights near each low ring are checked by the headless corridor test and adjusted in `courses.ts` if a gate sits inside a crown base.
- Easy is the default assist.
- The drone is a procedural grey quad until Ivan names Haw's real drone.

### Risks

- Removing trees along corridors changes `treeSpots`. The fixed screenshot views (`tests/e2e/views.spec.ts`) are far south of the corridors, but the west-bluff view looks toward the bluff. Inspect any diff before accepting it, per CLAUDE.md.
- The see-through patch depends on the nature model materials' shader chunks in three 0.187. If a chunk name differs, the patch must hook a different chunk.
- Some e2e tests run close to their timeouts (memory notes on `living.spec`); the drone test should keep its flight short.

---

## Implementation Units

### U1. Drone flight sim

- **Goal:** a drone that flies with Easy and Pro handling and bumps off the world.
- **Requirements:** R2, R3, R5.
- **Dependencies:** none.
- **Files:** `src/games/drone/sim.ts`, `src/physics/colliders.ts` (add `GROUP_DRONE`), `src/vehicles/sim.ts` (vehicle filter includes `GROUP_DRONE`), `tools/check-drone.ts`, `package.json` (`check:drone` script).
- **Approach:**
  1. `DroneSim` holds position, velocity, yaw, visual pitch and roll, and a bump timer. `step(dt, controls)` takes move, turn, vertical, boost and the assist.
  2. Easy: target velocity from the sticks (10 m/s, 15 boosted, 4 m/s vertical), eased in, zero when released. Pro: sticks set tilt up to ~35°, acceleration from tilt, light drag, throttle sets climb rate, 22 m/s cap.
  3. Move with the kinematic controller. A hard contact (impact over ~4 m/s) starts a 0.6 s bump and reports it, so the game can add the Pro penalty.
  4. Clamp to 120 m above ground and 650 m from the pad. Past the range, steer back toward the pad. The sim reports `ceiling`, `homing` and `bump` flags so the game can show feedback.
  5. Easy descent slows to at most 1.5 m/s within 3 m of the ground, so a held Down lands under the 2 m/s landing limit and under bump speed.
- **Patterns to follow:** `src/player/motor.ts` (controller setup, collision filter, tile clamp), `src/vehicles/sim.ts` and `tools/check-vehicles.ts` (Node-runnable sim and its checks).
- **Test scenarios** (in `tools/check-drone.ts`, real terrain and colliders; catches handling and collision regressions, not visuals):
  - Easy, full forward for 2 s then release: speed falls under 0.5 m/s within 1.5 s and height changes by under 0.3 m.
  - Pro, same input: still moving over 3 m/s 1 s after release.
  - Easy, hold up for 3 s from the pad: rises ~12 m.
  - Fly into the ground at speed: the drone stays above ground and reports one bump.
  - Fly at a known trunk collider at 8 m/s: the drone stops short of the trunk centre and reports a bump.
  - Climb for 60 s: height above ground never passes 120 m.
  - Fly away from the pad for 70 s: distance never passes ~660 m.
  - Easy, hold Down from 5 m: touches down under 2 m/s with no bump.
  - Fly at a parked vehicle: the drone bumps off it.
- **Verification:** `npm run check:drone` passes these cases.

### U2. Courses and flight corridors

- **Goal:** the three courses as data, with clear lines through the woods.
- **Requirements:** R6, R7.
- **Dependencies:** none (U1 not needed).
- **Files:** `src/games/drone/courses.ts`, `src/scene/Trees.tsx`, `tools/check-drone.ts`.
- **Approach:**
  1. `courses.ts` lists gates per course (KTD2) and computes headings and corridor legs. No imports beyond types and the heightmap sampler, so `Trees.tsx` can import it without pulling in games code.
  2. `scatterTrees` adds the corridor test to `blocked()` (KTD3), next to the parked-vehicle lanes.
  3. Raise any ring whose centre is under radius + 0.5 m above ground. Move any Bluff Line gate that fails the rock check downhill (KTD2).
- **Patterns to follow:** the `PARKED` lane in `src/scene/Trees.tsx`.
- **Test scenarios:**
  - For Creek Tunnel and Bluff Line, no tree spot lies within the corridor half-width (KTD3) of any leg stretch below 16 m.
  - No bluff rock collider (colliders.ts 0.7 box scale) comes within 2 m of any Bluff Line leg or ring opening.
  - Every gate centre on every course is at least 20 m inside the 650 m range.
  - Every ring centre is at least radius + 0.4 m above the ground under it.
  - An autopilot that flies straight from gate centre to gate centre through the Easy sim passes every ring on all three courses (CourseRun reaches `finish`), with no bump on the tree courses.
  - The total tree count drops by less than 2% (the corridors are narrow).
- **Verification:** `npm run check:drone` passes, and `npm run check:games` and `npm run check:vehicles -- park` still pass.

### U3. Piloting, drone model, camera

- **Goal:** the player can take the drone up from the pad and see it fly.
- **Requirements:** R1, R11.
- **Dependencies:** U1.
- **Files:** `src/games/drone/pilot.ts`, `src/games/drone/Drone.tsx`, `src/player/Player.tsx`, `src/App.tsx` (mount `Drone` inside `<Physics>`), `src/debug/testHooks.tsx` usage via `registerGameState('drone', …)`.
- **Approach:**
  1. `pilot.ts`: `startPiloting(sim)`, `stopPiloting()`, `pilot.active`.
  2. `Player.tsx`: when piloting, freeze the character, play an idle pose facing the drone and skip the third-person camera (KTD6).
  3. `Drone.tsx`: procedural drone (grey body, four arms, see-through spinning prop discs, red front and green back lights, nose camera) and an orange pad mat. Steps the sim from `frameInput` per KTD7. Chase camera 5 m behind and 1.6 m above, eased, kept above ground. `toggleFly` (without `doubleTap`) switches to FPV on the nose. Feedback: range turn-back shows the shout "Too far, heading home", the ceiling shows "Can't go higher", a bump plays a thud and a red flash, and on Pro shows "+2 s".
  4. State for tests: piloting, position, height above ground, speed, assist, camera mode, bumps, in-leaves.
- **Patterns to follow:** `src/vehicles/Vehicles.tsx` (chase camera while driving), driving branch in `src/player/Player.tsx`.
- **Test scenarios:** covered in U7's browser test (take off, camera follows, FPV toggle).
- **Verification:** in `?test` mode, starting a drone game lifts the drone off the pad and the camera follows it while the character stays at the pad.

### U4. Visibility through the trees

- **Goal:** the drone and the next ring stay visible in the creek and bluff woods.
- **Requirements:** R4, R9, R10.
- **Dependencies:** U3.
- **Files:** `src/scene/seeThrough.ts`, `src/scene/Forest.tsx`, `src/games/Games.tsx` (`CourseView` on-top option), `src/games/drone/Drone.tsx`, `src/games/drone/sim.ts` (in-leaves query), `src/audio/sfx.ts` (rustle, prop hum if missing).
- **Approach:**
  1. `seeThrough.ts` exports the uniform object and a `patchSeeThrough(material)` helper (KTD4). Forest applies it to the near and mid leaf and bark materials once.
  2. `Drone.tsx` sets the capsule each frame while piloting (radius ~1.6 m chase, 0 in FPV) and resets it to 0 when piloting stops.
  3. Next ring on top plus guide line (KTD5).
  4. In-leaves: the sim asks a crown index built from `placeTrees` (crown centre and radius per tree near the courses) whether the drone is inside a crown; inside slows it to 45% and fires a rustle and a leaf puff once per entry.
- **Patterns to follow:** the far-impostor `ShaderMaterial` in `src/scene/Forest.tsx` for shader conventions.
- **Test scenarios:**
  - Headless: the crown index reports in-leaves for a point inside a known crown and not 10 m above it.
  - Browser (U7): with the drone placed mid Creek Tunnel, a screenshot from the chase camera shows the drone (state reports the cutout radius over 0), and the next ring is drawn.
- **Verification:** screenshots in the creek and bluff woods show the drone and the next ring.

### U5. Ring time trials, assist sign, the place

- **Goal:** the three time trials are playable from the pad.
- **Requirements:** R6, R8, R13.
- **Dependencies:** U2, U3, U4.
- **Files:** `src/games/drone/droneGames.ts`, `src/games/drone/assist.ts`, `src/games/catalog.ts`, `src/world/places.ts`, `tools/check-drone.ts`.
- **Approach:**
  1. Pad layout: the pad mat (2.5 m radius) at (95, −455); the four start rings (radius 1.6 m) at fixed offsets 6 m from the pad centre (north, east, south, west) and the assist sign 6 m north-east, so no two interactable radii overlap and quitting (radius + 1.2 m, far side) never lands on the pad. Register three `scoring: 'time'` activities, each with its start ring at its offset, start card text for kids, controls list per KTD7, `onStart` puts the drone on the pad and starts piloting, `onTick` feeds `CourseRun` and shouts "Ring 3/8", `onEnd` stops piloting and clears the course.
  2. Hay Field Hop finishes on landing within 2.5 m of the pad centre at under 2 m/s after the last ring. After ring 8 the guide line points at the pad and the status line reads "Land on the pad"; landing outside the circle shouts "Lift off and land on the orange pad".
  3. Pro bumps add 2 s to the clock through the run's state (the shared clock is elapsed time; the penalty is added to the final value via a time offset the game owns).
  4. Assist sign at the pad (KTD8). Pro re-registers the activities under `-pro` ids.
  5. `places.ts`: move `drone` to (95, −455), status ready, real blurb. Add a goal "Fly the Hay Field Hop".
- **Patterns to follow:** `src/games/trampoline/skyStars.ts`, `src/games/trampoline/assist.ts`.
- **Test scenarios:**
  - Headless: start `drone-hay`, run the autopilot, the run finishes with a time and a saved best. A Pro run saves under `drone-hay-pro` and leaves the Easy best unchanged.
  - Headless: Hay Field Hop does not finish when the drone passes the last ring but never lands.
  - Headless: quitting mid-run stops piloting and puts the drone back on the pad.
  - Headless: no two interactable radii at the pad overlap.
- **Verification:** `npm run check:drone` passes, and the map shows the drone place as ready at the pad.

> Note on 3: if `activities.ts` cannot take a penalty without a change, add an optional `penalty` seconds field on `Run` that `end()` adds for `'time'` scoring. That is a one-line shared change and stays inside this branch.

### U6. Balloon pop with foam darts

- **Goal:** the shooting game from the kids' list.
- **Requirements:** R12.
- **Dependencies:** U3, U5.
- **Files:** `src/games/drone/droneGames.ts`, `src/games/drone/Drone.tsx` (dart launcher, crosshair), `src/games/Games.tsx` (projectile ignore returns the drone collider while piloting), `tools/check-drone.ts`.
- **Approach:**
  1. A `scoring: 'points'`, 60 s activity. `onStart` registers 20 balloons at fixed spots over the open hay field (2 to 8 m up, on thin posts), `onEnd` removes them.
  2. Fire (left click / RT) launches a dart per KTD9 every 0.25 s from the nose along the drone's heading with the camera's pitch (Pro tilt ignored); the crosshair is drawn where that line is 25 m out. The projectile ignore callback in `Games.tsx` returns the drone's collider while piloting, so darts do not hit the drone itself. A hit pops the balloon (`fx.pop`) and adds 10 points.
  3. On Easy, aim snaps toward a balloon within 6° of straight ahead.
- **Patterns to follow:** `src/games/tools.ts` `blaster()`, `tools/check-games.ts` can-hit case.
- **Test scenarios:**
  - Headless (drone sim and its collider in the world): a dart launched from the nose at a balloon 20 m ahead pops it and scores 10, also with the drone Pro-tilted.
  - Headless: a dart fired 30° away from every balloon scores nothing.
  - Headless: the round ends at 60 s with the score as the result, and all balloons are removed after it ends.
- **Verification:** `npm run check:drone` passes.

### U7. Browser test, screenshots, docs

- **Goal:** prove it runs in the real game and document the keys.
- **Requirements:** R1, R9, R10, R11, R13.
- **Dependencies:** U5, U6.
- **Files:** `tests/e2e/drone.spec.ts`, `README.md`, `docs/mini-games.md`.
- **Approach:**
  1. A test hook (game state plus a `#drone=` style placement used only in `?test`) puts the drone at a gate of a course, so screenshots in the woods don't need a long flight.
  2. README: drone keys. `docs/mini-games.md`: one line pointing at the drone as the example of a piloted game.
- **Test scenarios** (Playwright; catches the wiring between input, player, camera and HUD that the headless checks miss):
  - At the pad, E opens the Hay Field Hop card; E starts; after the countdown, holding Space lifts the drone over 2 m while the character stays within 1 m of where it stood.
  - Holding W after take-off moves the drone toward ring 1; F switches to FPV and back.
  - R mid-run ends the game, the drone is back on the pad and the player stands just outside the ring.
  - With the drone placed at Creek Tunnel ring 4 and at Bluff Line ring 7, screenshots from the chase camera are saved for review, and state shows piloting with a non-zero cutout radius.
- **Verification:** `tests/e2e/drone.spec.ts` passes in the cloud; screenshots attached to the review.

---

## Verification Contract

| Gate | Command | Proves |
|---|---|---|
| Types and build | `npm run build` | type check plus a production build |
| Lint | `npm run lint` | oxlint clean |
| Drone headless | `npm run check:drone` | U1, U2, U4 (crown index), U5, U6 scenarios |
| Shared games | `npm run check:games` | the shared layer still works after the `CourseView` and any `activities.ts` change |
| Vehicles lanes | `npm run check:vehicles -- park` | corridor changes did not touch parked-vehicle lanes |
| Browser | `npx playwright test tests/e2e/drone.spec.ts tests/e2e/games.spec.ts tests/e2e/views.spec.ts` | U7, plus the views a tree change could alter |

Cloud Playwright needs the browser-path workaround in project memory (`character.md`). Linux baselines come from the cloud; the Mac makes its own darwin ones.

## Definition of Done

- Every R in the Product Contract is met, and each unit's verification holds.
- All gates in the Verification Contract pass, or a view diff was inspected and accepted with the reason recorded.
- Screenshots of the drone in the creek woods and along the bluff, the start card and the results card are saved for Ivan.
- No dead experiments remain in the diff.
- The `drone` branch is bundled to the Mac and not merged.
