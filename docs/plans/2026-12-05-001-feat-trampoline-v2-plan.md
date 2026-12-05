---
title: Trampoline v2 - tricks you have to land - Plan
type: feat
date: 2026-12-05
artifact_contract: ce-unified-plan/v1
product_contract_source: ce-plan-bootstrap
execution: code
---

# Trampoline v2 - tricks you have to land - Plan

## Goal Capsule

- **Objective:** On Amirah's trampoline, kids can do and land a dozen named tricks, landings can go wrong in a soft and funny way, the youngest can pick an assist level where everything lands, and there are three short games (Trick streak, Sky stars, Copy me) next to the existing Flip challenge.
- **Means:** a pure trick model in `src/games/trampoline/tricks.ts` drives the existing bounce and pivot (KTD1), with games on the shared `src/games` layer (KTD5).
- **Authority:** Ivan's approved pitch (https://claude.ai/artifact/Vv9HqJXnRfmq3xSHjNVKit) > this plan > existing code conventions (CLAUDE.md, README "Mini games").
- **Stop conditions:** stop and report if the motor change breaks the existing bounce numbers (pumped apex ~5.5 m, idle ~0.7 m) or the Flip challenge stops scoring.
- **Execution profile:** one branch `trampoline-v2` off main fab9141, local commits only (repo has no git remote), shipped to Ivan's Mac as a git bundle. No merge to main until Ivan says so.

---

## Product Contract

### Summary

Today a flip starts on a jump press going up and always completes on a fixed eased timer. v2 makes rotation a skill (hold to tuck, release to open), grades each landing, adds twists and a seat drop, adds an assist level per player, and adds three mini games. The bounce physics numbers stay as they are.

### Problem Frame

The trampoline is fun for a minute, then there is nothing to get better at: every flip lands, and the only game is "most flips in 30 s". Ivan asked to make it "even better" with real challenge while keeping it accessible for his youngest (Amirah).

### Requirements

**Tricks and landing**

- R1. On the way up (bounce speed at least 6.5 m/s), pressing jump starts a somersault; front by default, back when the stick is pulled back. While jump is held the body is tucked and spins at 12.6 rad/s; released, it opens, spins at 5 rad/s and "spots the landing": an open body stops turning when it reaches upright, so letting go early is safe as long as there is time to come round, and holding the tuck too long over-rotates.
- R2. Holding the stick sideways in the air twists the body around its long axis at 360 degrees per 0.6 s, with or without a somersault.
- R3. A seat-drop button (pad B, keyboard Q) in the air lands you sitting; you bounce back to your feet.
- R4. Each landing is graded by the body angle from upright: clean, wobbly or flop, with thresholds from the assist level. Wobbly bounces at 0.75 of the normal speed (never below the 5.5 m/s floor); flop bounces at 4 m/s and plays a soft bum/back landing.
- R5. Each landed trick is named (Seat drop, Half turn, Full turn, Front flip, Back flip, Twisty flip (Barani), Full, Double front, Double back, plus "+ N twist" combinations) and announced on screen with its grade.

**Assist levels**

- R6. Three assist levels: Little bouncer (flips auto-complete exactly like today, pump window 0.45 s, every landing clean), Normal (pump window 0.30 s, clean within 30 degrees, wobbly within 70), Pro (0.20 s, 18, 60). The choice is remembered in the browser and can be changed at a sign by the trampoline. A first-time player starts on Normal.

**Games**

- R7. Trick streak: free-running points game; each clean landed trick scores its points x height bonus x streak multiplier; the multiplier grows 0.25 per clean trick up to x3; repeating the previous trick scores half, three in a row scores nothing; a wobbly or flop resets the multiplier (Normal/Pro only).
- R8. Sky stars: ten stars hang over the mat between 1 and 5.5 m; catch all in 60 s by bouncing through them.
- R9. Copy me: the game names a sequence of tricks; land them in order; each round adds one; a miss earns a letter of T-R-A-M-P and five letters ends the game as a completed run (so the best is saved); score is rounds completed.
- R10. The existing Flip challenge keeps working (front flip 10, back flip 15); a somersault counts when it lands clean or wobbly, not as a flop.

**Staying on and feedback**

- R11. While bouncing you cannot drift off the mat (soft invisible wall); stopping (C / pad X) then walking still gets you off.
- R12. The mat dips where you land, not only at the centre; a shadow ring on the mat turns green inside the pump window (Little/Normal).

### Scope Boundaries

- Deferred: double bounce with a second (NPC) bouncer and triples in normal play; a modelled safety net; per-kid profiles beyond one stored assist level; a dedicated side-on "judge camera" (the existing bounce camera stays).
- Outside: any change to `BOUNCE` numbers, terrain, the trampoline's position or size.

### Assumptions

- The real trampoline's net is unknown, so the wall is invisible (pitch question 1).
- Size stays 14 ft (radius 2.15 m) at (-111, -525) (pitch question 2).
- Flops reset streaks for Normal and Pro, never for Little bouncer (question 3).
- All three games ship; Trick streak is the reference game (question 4).
- Names are backyard names with the gym name in brackets (question 5); Copy me's word is TRAMP (question 6).

---

## Planning Contract

### Key Technical Decisions

- KTD1. **Trick state is a pure module, not physics.** `tricks.ts` owns somersault angle, twist, seat drop, grading, naming and scoring as plain functions and a small `TrickAir` state object stepped by `stepTrick(state, dt, input, level)`. Player.tsx feeds it input and reads the angle for the pivot; Node checks exercise it without Rapier. (session-settled: user-approved — chosen over keeping today's eased, always-completing flip timer: Ivan approved the pitch's hold-to-tuck skill with "let's implement".)
- KTD2. **The motor stays the authority on bounce speed; Player tells it how the next landing will go.** The motor gains `pumpWindow` (replacing the `BOUNCE.window` constant at the call site, default 0.3 so existing checks hold) and `landing: { scale: number; speed: number | null }` that Player sets each frame from the current trick grade before `motor.step`. At a mat landing the motor uses `speed` if set (flop 4 m/s), else `max(min, bounceOff(...) * scale)`. This keeps the one-frame landing inside the motor where `grounded` is computed.
- KTD3. **Soft wall in the motor.** While `bouncing`, clamp horizontal distance from the trampoline centre to `radius - 0.15` and zero the outward velocity component. Applied after the move, only while bouncing, so walking up, stopping with C and walking off are unchanged.
- KTD4. **Little bouncer reuses today's flip timing.** In Little bouncer, `stepTrick` drives the angle with the current eased duration formula (`clamp(2*vy/22*0.75, 0.42, 0.9)`), so today's feel and the existing e2e test hold.
- KTD5. **Games on `src/games`.** Each game is `registerActivity` in `src/games/trampoline/*.ts` plus a line in `catalog.ts`, listening to a new typed event `trampoline:trick` { id, name, grade, height, points, flips, dir }. `trampoline:flip` is still emitted for every somersault that lands clean or wobbly, so Flip challenge (R10) keeps scoring. (session-settled: user-approved — chosen over bespoke score/timer code: the shared layer is the project's base for every mini game.)
- KTD6. **Sky stars are proximity pickups, not `course.ts` rings.** Course rings are crossed horizontally by direction of travel; a bounce crosses them vertically. Stars are points over the mat collected when the hips pass within 0.45 m, drawn by a small component in the trampoline scene.
- KTD7. **Assist sign is an interactable.** `registerInteractable` beside the mat (house side) cycles Little/Normal/Pro with E / pad Y; stored in localStorage key `farm-adventure:trampoline:assist`. No new UI panel.
- KTD8. **Poses are procedural on the existing rig.** `src/player/bouncePose.ts`, modelled on `flyPose.ts`'s limb-aim approach, blends tuck, open (straight), seat and wobble targets after the mixer; the somersault and twist are the existing pivot group's rotation (`rotation.set(flip, twist, 0, 'XYZ')`). Replaces `CrouchIdle` as the tuck.
- KTD9. **Input:** new action `seatDrop` (keyboard Q keydown, pad B press). Tuck-held reads the existing `inp.up` (Space / pad A held). Twist reads `moveX` while bouncing in the air, and the sideways component of the walk wish is suppressed then so twisting does not drift.

### Sequencing

U1 (tricks maths) -> U2 (motor) -> U3 (input + Player wiring) -> U4 (poses) -> U5 (mat feedback) -> U6 (games) -> U7 (tests, docs).

### Risks

- Changing the landing in the motor can shift bounce heights. Mitigation: defaults reproduce today; `npm run check:trampoline` asserts the old numbers.
- Pivot rotation order with both flip and twist can look wrong. Mitigation: verify visually in the browser at fixed advanced time.
- Without spotting, the release window would be ~140 ms (angle error grows 7.6 rad/s with release timing); spotting (R1) makes early release safe so only over-holding fails. Tune by playing before treating the numbers as final. Little bouncer covers the youngest.

---

## Implementation Units

### U1. Trick model (`src/games/trampoline/tricks.ts`)

- **Goal:** pure trick maths for R1-R7.
- **Requirements:** R1, R2, R3, R4, R5, R6, R7.
- **Files:** create `src/games/trampoline/tricks.ts`; test via `tools/check-trampoline.ts`.
- **Approach:** export `ASSIST` table, `TrickAir` state (`dir`, `spin`, `twist`, `seat`, `started`, `autoDur`, `level`), `startFlip`, `stepTrick`, `gradeLanding(state, level)` returning `{ grade, flips, halfTwists, errDeg }`, `trickName`, `TRICK_POINTS`, and a `Streak` helper (`score(name, grade, height)` with repeat penalty and multiplier). Angles in radians; spin sign = dir.
- **Test scenarios:** Normal, 1.0 s air time (11 m/s), press at takeoff, tuck 0.3 s then release: spots and lands clean at one rotation; tuck held from takeoff to landing on a 1.0 s bounce is ~2.0 turns, a clean Double; on a 0.8 s bounce it is ~1.6 turns, a flop; more than 2.5 turns (full tuck near the 1.41 s cap) is a flop because naming caps at doubles; release too early on a 0.6 s bounce cannot come round and lands wobbly or flop; Little bouncer always grades clean and completes one rotation; twist-only for 0.3 s names "Half turn"; back + full twist names "Full"; streak multiplier goes 1, 1.25, 1.5 and a repeated trick scores half, third repeat zero; wobbly resets the multiplier in Normal but not in Little.
- **Verification:** `npm run check:trampoline` passes the new trick checks.

### U2. Motor: pump window, landing outcome, soft wall

- **Goal:** R4, R6 (pump window), R11.
- **Requirements:** R4, R6, R11.
- **Files:** modify `src/player/motor.ts`, `src/world/trampolines.ts` (export a helper for the speed rule).
- **Approach:** per KTD2 and KTD3. Keep `BOUNCE` unchanged; add `pumpWindow = BOUNCE.window` and `landing = { scale: 1, speed: null }` fields. After a bounce, reset `landing` to defaults.
- **Test scenarios:** idle ~0.7 m and pumped ~5.5 m unchanged; with `landing.speed = 4` the next apex is about 0.36 m; with `scale 0.75` the apex drops; holding the wish outward while bouncing keeps you within the radius; stop with C then walking off works.
- **Verification:** `npm run check:trampoline`.

### U3. Input and Player wiring

- **Goal:** drive tricks from input, grade landings, emit events, HUD text, test state.
- **Requirements:** R1-R6, R10.
- **Files:** modify `src/controls/input.ts`, `src/player/Player.tsx`, `src/games/events.ts`, `src/ui/Hud.tsx` (controls list); create `src/games/trampoline/assist.ts` (stored level + sign interactable).
- **Approach:** replace the flipDir/flipT block with a `TrickAir` from U1. Before `motor.step`, set `motor.pumpWindow` from the level and `motor.landing` from `gradeLanding` of the current air state. On a new bounce (trampolineFx.count changes): grade, name, emit `trampoline:trick` and, per landed somersault, `trampoline:flip`; show the last trick name and grade in the bouncing prompt pill for about 1.5 s after each landing (held by a timer in Player state); games announce their own points through `addPoints` callouts. Seat drop sets `seat` when airborne and no somersault is running. Expose `trampoline.{ level, trick, grade, spin, twist, seat }` in `registerGameState('player')`.
- **Test scenarios:** covered by U7 e2e.
- **Verification:** `npm run build`.

### U4. Bounce poses

- **Goal:** readable tuck, open, seat and wobble.
- **Requirements:** R1-R4.
- **Files:** create `src/player/bouncePose.ts`; modify `src/player/Player.tsx`.
- **Approach:** per KTD8. Inputs: `{ weight, tuck, seat, wobble }` 0..1; blend after `mixer.update`, before rendering, after flyPose. Body clip while bouncing in the air stays `Jump_Loop`; flop plays `Sitting_Idle_Loop`/`Hit_Knockback` briefly via existing one-shot handling.
- **Verification:** screenshots in the browser at fixed advanced time (U7).

### U5. Mat feedback and stars drawing

- **Goal:** R12.
- **Requirements:** R12.
- **Files:** modify `src/scene/Trampoline.tsx`, `src/world/trampolines.ts` (`trampolineFx.x/z` landing offset), `src/player/motor.ts` (sets the offset at the bounce).
- **Approach:** dip shaped around the landing offset; a ring mesh under the player while bouncing, coloured green when time-to-land is inside the pump window (hidden in Pro).
- **Verification:** browser screenshot.

### U6. Games

- **Goal:** R7, R8, R9, R10.
- **Requirements:** R7-R10.
- **Files:** create `src/games/trampoline/trickStreak.ts`, `skyStars.ts`, `copyMe.ts`; modify `src/games/catalog.ts`, `src/world/places.ts` (blurb), `src/scene/Trampoline.tsx` (draws the star list from `skyStars.ts` as small spinning gold meshes).
- **Approach:** activities with start rings around the mat (not overlapping the Flip challenge ring at x+5, z+3.5). Trick streak: duration 60 s, points. Sky stars: duration 60 s, ten stars, `finishActivity` when all caught; score = stars. Copy me: no duration; sequence of trick names from a kid-friendly pool scaled by assist level; at five letters `shout('T-R-A-M-P!')` then `finishActivity()` with score = rounds completed.
- **Test scenarios:** headless: start each activity with `startActivity`, emit synthetic `trampoline:trick` events, tick, and check scores/letters/finish.
- **Verification:** `npm run check:games`, `npm run check:trampoline`.

### U7. Tests and docs

- **Goal:** prove it.
- **Files:** modify `tools/check-trampoline.ts`, `tests/e2e/trampoline.spec.ts`, `README.md`.
- **Test scenarios (e2e):** Little bouncer (seeded through localStorage in an init script): the existing mash test still bounces, flips, stays on the mat and stops with C. Normal: hold Space through a short bounce leads to a flop grade; a timed hold-and-release produces a clean Front flip and a `trampoline:trick` with points. Seat drop via Q is named. Assist sign cycles the level.
- **Verification:** `npm run build`, `npm run check:trampoline`, `npm run check:games`, `npx playwright test tests/e2e/trampoline.spec.ts tests/e2e/games.spec.ts`.

---

## Deferred / Open Questions

- Release-window feel in Normal and Pro needs play-testing (review residual risk).

---

## Verification Contract

| Gate | Command |
| --- | --- |
| Types + build | `npm run build` |
| Lint | `npm run lint` |
| Bounce + tricks headless | `npm run check:trampoline` |
| Games headless | `npm run check:games` |
| Browser | `npx playwright test tests/e2e/trampoline.spec.ts tests/e2e/games.spec.ts` |

## Definition of Done

- All gates above pass in the cloud container.
- Existing bounce numbers unchanged (check-trampoline).
- Flip challenge still scores.
- No dead code left from the old eased flip block.
- Commit on branch `trampoline-v2`, bundled into project files for Ivan's Mac; main untouched.
