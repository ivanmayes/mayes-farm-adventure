---
title: Tree swing - pump, fly, kick your boot at the bale - Plan
type: feat
date: 2026-12-06
artifact_contract: ce-unified-plan/v1
product_contract_source: ce-plan-bootstrap
execution: code
---

# Tree swing - pump, fly, kick your boot at the bale - Plan

## Goal Capsule

- **Objective:** On the porch-side lawn, kids can sit on a rope swing in the big broadleaf, pump it high with good timing, and pick one of three modes from a single start ring: Free swing (no score), Swing Jump (fly as far as you can, best of 3, medals) and Shoe Kick (5 boots at a hay bale). Easy mode lets Amirah succeed; Pro rewards real timing.
- **Means:** a pure pendulum module (`src/games/swing/pendulum.ts`, KTD1) owns the swing; Player.tsx seats the character on it like a vehicle seat (KTD3) and hands the seat's velocity to the motor on release (KTD4); the three modes are activities in one tab group on the shared start card (KTD5).
- **Authority:** Ivan's approved pitch (https://claude.ai/artifact/VkLN2CBwkVktuop2iDUeY5) and his decisions in the swing thread > this plan > existing code conventions (CLAUDE.md, docs/mini-games.md).
- **Stop conditions:** stop and report if the motor change alters existing walking, jumping or trampoline numbers (`check:character`, `check:trampoline` must still pass unchanged), or if the start card change breaks the existing trampoline games' start flow.
- **Execution profile:** one branch `swing` off main 6e3cda2, local commits only (the repo has no git remote), shipped to Ivan's Mac as a git bundle. No merge to main until Ivan says so.

---

## Product Contract

### Summary

A plank swing hangs 3 m below a limb that grows north-east out of the broadleaf at (-101.0, -517.3). It swings south-east and back (bearing 130°/310°), so you launch away from the trampoline over open, gently falling lawn. One glowing ring next to the swing opens a start card with three tabs; LB / RB (← / → on a keyboard) switch tabs, X switches Easy / Pro.

### Problem Frame

The kids' list has a tree swing. The farm already has a trampoline game hub; a swing is the other backyard staple, and it is a natural timing skill (pump at the right moment, let go at the right moment) that suits both the youngest (Amirah) and the older kids if the assists are right.

### Requirements

**The swing**

- R1. A procedural limb, two ropes and a plank seat hang from the broadleaf at (-101.0, -517.3): limb out north-east (bearing 40°) about 2.5 m, seat at about (-99.4, -519.2), 0.55 m above the ground at rest, 3 m rope; the seat moves in the vertical plane along bearing 130°/310°. Neither rope nor seat passes through the trunk or the cedar at (-105.6, -512.3) at any swing angle.
- R2. Swinging follows a damped pendulum with the game's gravity (22 m/s², period about 2.3 s). Without pumping it slowly dies down.
- R3. Pump (keyboard Space, pad RT, or the stick pushed the way you are swinging) adds a push toward the bottom when pressed near the end of a swing. Timing is graded: Easy accepts any press in the outer half of the swing as good; Pro grades Perfect / Good / Early-Late in a narrow window near the turnaround. A press at the wrong time adds a little (Easy) or nothing (Pro); it never costs height on Easy.
- R4. Easy caps the swing at 75°; Pro allows up to about 95°, and above 86° the rope goes slack near the top and drops you off (you fall clear, no damage). (Built at 86° with |omega| < 0.5 rad/s rather than 80°, so Pro can still reach the 7 m Sky medal at about 85°.)
- R5. Drag feet (keyboard C, pad B) slows the swing quickly.

**Letting go and landing**

- R6. Let go (keyboard Enter, pad A) launches the character with the seat's velocity at that instant; flight uses the normal player physics (collides with ground, trees, trampoline). Horizontal speed is kept in flight (no air braking) apart from a small steer.
- R7. In the air, jump (Space / pad A) starts a somersault using the trampoline's trick model; Easy flips always land (Little bouncer rules), Pro grades the landing. A flop lands in a roll (Roll clip), never hurts.
- R8. Easy shows when to let go (the seat glows green inside the best release window, about 25-40° past the bottom on the forward swing). Pro shows no guide.

**Modes, one ring, tabbed card**

- R9. One start ring beside the swing (about (-97.5, -521.5), radius 1.4 m) opens the start card for the swing. The card has a tab per mode (Free swing, Swing Jump, Shoe Kick); LB / RB on a pad, ← / → on a keyboard, or clicking a tab switches tabs. The card remembers the last tab used. Start (E / Enter / pad A) and Cancel (Esc / R / pad B) work as on every other card.
- R10. The card shows a "Who's swinging: Easy / Pro" row; X (keyboard or pad) toggles it; the choice is remembered in the browser. First-time default: Easy.
- R11. Free swing: you are put on the seat; no clock, no score, no countdown. Get off with E / pad Y (ends the run). Letting go flies you off and ends the run once you land.
- R12. Swing Jump: seated, 3-2-1, then 3 jumps; each jump's distance is measured horizontally along the launch line from the seat's rest point to where you first touch down; your score is your best jump (one decimal, metres); medals at 3 / 4.5 / 6 / 7 m (Bronze, Silver, Gold, Sky) are called out on landing; after each landing you are put back on the seat at rest after about 1.5 s; the run finishes after the 3rd landing and saves the best. Painted metre lines (1-8 m), medal flags and a best-jump flag show on the lawn while it runs. A slack-rope fall counts as that jump.
- R13. Shoe Kick: seated, 3-2-1, then 5 boots. Let go / A kicks a boot instead of letting go; the boot leaves the foot with the seat's velocity plus a small kick. A round hay bale stands on end (radius 0.75 m, 1.2 m tall) on the launch line 5 m out, with a mown circle around it. A boot that lands on top scores 3 and stays there, and the bale then moves 1 m further out (up to 7 m) for the next boot; a boot that hits the side scores 2; a boot that lands within 1.5 m of the bale scores 1; otherwise 0. The run finishes when the 5th boot comes to rest and saves the best score.
- R14. Quitting (R / pad Start / the strip button) ends any mode and puts you beside the ring, as for every game. Walking away cancels (leaveRadius about 25 m, so a long jump does not cancel).

**Feedback and place**

- R15. While seated the camera looks at the swing side-on from the north-east, far enough to see the seat's whole arc and the landing area; the player can orbit it. After letting go it follows the flight.
- R16. Sound: a rope creak whose pitch and loudness follow the swing speed, a whoosh at release, a thunk on landing and boot hits, and the shared countdown / ding / fanfare.
- R17. The swing's place in `src/world/places.ts` becomes 'ready' with a real blurb, marker at the seat and arrive spot near the ring.

### Scope Boundaries

- Deferred: rider (first-person) camera, stand-up swinging, per-kid automatic Easy once family characters land, a tire-swing variant, moving the trampoline's four rings onto one tabbed card, a boot that lands upright bonus.
- Not changed: the trampoline games and their rings, vehicles, the start-card flow of games without a tab group.

### Assumptions

- No real swing information from Ivan yet (type, rope length): a plank seat on a 3 m rope is built; both are constants.
- The tree scan used the cloud copy of main 6e3cda2 with `trees.bin` loaded; the swing tree is CommonTree_5 at scale 1.67. Limb height is derived from the seat's ground height + 0.55 + 3, which puts it inside the crown (the kit crown has no single limb, so a procedural limb is drawn into it).
- Easy is the first-time default because the youngest is the likeliest first swinger (the trampoline defaults to Normal; the swing has only two levels).

---

## Planning Contract

### Key Technical Decisions

- KTD1. **The swing is a pure pendulum module.** `src/games/swing/pendulum.ts` holds `SwingState { theta, omega }`, `stepSwing(state, dt, { drag })`, `pumpSwing(state, level) -> 'perfect' | 'good' | 'early' | 'weak'`, `amplitude(state)`, the Easy cap, Pro slack check and the release window. Plain numbers, no three.js, so `check:swing` runs it in Node. Gravity is `GRAVITY` from `src/world/trampolines.ts` (22), so flight and swing agree and jump distance depends only on rope length and height. (session-settled: user-approved — chosen over a physics-engine joint or a real 9.81 swing: Ivan approved the pitch's pendulum with game gravity.)
- KTD2. **Swing geometry is data.** `src/world/swings.ts` (like `trampolines.ts`) holds the one swing: trunk, seat rest point, bearing 130°, rope 3 m, seat height 0.55 m, plus helpers: `pivotOf(hm, s)`, `seatAt(hm, s, theta)` and `seatVelocity(s, state)` in world coordinates, `alongLaunch(s, x, z)` (signed metres from the rest point along the launch line), `balePoint(s, d)`, `ringOf(s)`. Used by the scene, Player, the games and the check. (session-settled: user-directed — chosen over launching toward the trampoline (NW): Ivan said swing the opposite way of the trampoline, where there is room.)
- KTD3. **Seated is owned by the swing, like a vehicle seat.** `src/games/swing/rider.ts` keeps `swingRider { seated, state, level, releaseAt }` plus `seat()`, `release()`, `unseat()`. When seated, Player.tsx takes a branch modelled on the driving branch: collider off, model hips pinned to the seat with `Sitting_Idle_Loop` and a procedural pump pose (legs out / lean back on the forward swing, tuck on the back swing) in a new `src/player/swingPose.ts` modelled on `bouncePose.ts`; `motor.pos` follows the seat. Pump / release / drag input is read there and sent to the rider. (session-settled: user-approved — chosen over a new scene or a physics-joint rig: the pitch's open-world, vehicle-seat approach was approved.)
- KTD4. **Release hands velocity to the motor; flight is ballistic.** `release()` turns the collider back on, teleports the motor to the seat (feet at seat height) and sets `motor.vel` to the seat velocity. The motor gets a `ballistic` flag: while set and not grounded, horizontal velocity is not damped toward the stick target (air control 3/s would otherwise lose ~80% of the speed in a 0.6 s flight); the stick adds at most a small steer. Cleared on landing, swimming, flying or teleport. Default false, so nothing else changes.
- KTD5. **Tab groups on the start card.** `ActivitySpec` gains optional `group?: { id: string; tab: string; order: number }`, `scoreless?: boolean`, `decimals?: number` and `cardOption?: { label: string; value: () => string; cycle: () => void }`. Activities with the same group share one ring and one interactable (the registry registers the interactable once per group, from the member with the lowest order, and `StartRings` draws one ring per group); E opens the group's last-used tab (localStorage `farm-adventure:tab:<group>`); `cycleBriefing(dir)` moves between members; the card shows the tabs with LB/RB hints when the open spec has a group, and the option row when it has `cardOption`. New input actions `tabPrev` / `tabNext` (pad LB / RB presses, keyboard ArrowLeft / ArrowRight keydown) and the existing `driveMode` action (X on keyboard and pad) are read in Games.tsx only while a card is open. Activities without a group behave exactly as today. (session-settled: user-directed — chosen over one ring per mode like the trampoline: Ivan asked for "one zone to start with a tabbed dialog to LB/RB to tab through each mode".)
- KTD6. **Three activities, one module each.** `src/games/swing/freeSwing.ts`, `swingJump.ts`, `shoeKick.ts`, each `registerActivity` with `group: { id: 'swing', ... }` and `place: 'swing'`, plus `registerSwing(hm)` in `src/games/swing/swing.ts` that registers all three; one line in `catalog.ts`. `onStart` seats the rider; `onEnd` unseats and cleans up. Swing Jump keeps per-jump state in `run.data`, listens for landings through a new typed event `swing:landed { distance, grade }` emitted by Player, and calls `setScore(best)` / `finishActivity()`. Free swing is `scoreless`, `countdown: 0`, no duration; it ends with `cancelActivity()` on get-off or after landing. (session-settled: user-directed — chosen over leaving Shoe Kick out or a different target: Ivan said "sure shoe kick, lets do a hay bale".)
- KTD7. **Boots are projectiles; the bale is a real collider.** Add `'boot'` to `ProjectileKind` (radius 0.1). Shoe Kick launches boots with `gravity: GRAVITY`, `bounce: 0.15`, and scores from projectile events: `solid` on the bale's collider handle (top if the hit point is within 0.1 m of the bale top, else side), `ground` (distance to the bale edge). A boot on top is stopped there. The bale collider (Rapier cylinder, fixed) is created by the Swing scene component when Shoe Kick starts and moved when the bale moves, removed at the end; the player collides with it too.
- KTD8. **Scene component.** `src/games/swing/Swing.tsx`, mounted inside `<Physics>` next to `<Games/>`, draws the limb, ropes (tubes from the limb to the seat ends, following theta), seat (glows green in the Easy release window), the boot on the rider's foot (Shoe Kick), metre lines / medal flags / best flag (Swing Jump only), the bale with mown circle and stuck boots (Shoe Kick only). It reads `swingRider` each frame; no React state in `useFrame`.
- KTD9. **Camera while seated.** Player's camera block gets a seated case: target = midpoint of the seat's arc at 1.4 m height, camera 7 m out along the limb direction (NE side), pitch about -0.12; right stick / mouse orbits around it (the existing camYaw). After release, the normal follow camera with distance at least 6 m until landing.
- KTD10. **Sound.** `sfx.creak(speed)` (short filtered noise grain, pitch with speed; called at most every 0.35 s near the turnarounds) added to `src/audio/sfx.ts`; release uses `whoosh`, landings and boot hits `thunk`, medals `ding`, new best `fanfare` (already via the activity end).

### Sequencing

U1 (geometry + pendulum) -> U2 (motor ballistic) -> U3 (start card tab groups + input actions) -> U4 (rider + Player seated branch + pose + camera) -> U5 (Swing scene) -> U6 (three activities, boots, bale, sound) -> U7 (places, tests, docs).

### Risks

- The seat arc vs the kit crown: the procedural limb sits inside the crown, which is fine, but the camera can end up inside leaves. Mitigation: side camera at 7 m out on the open NE side, below the crown; verify by screenshot.
- Swing Jump distances depend on release timing and the gently falling ground; medal numbers come from flat-ground maths (best ~6 m at 75°, ~7.1 m at 85°). Mitigation: check:swing measures a scripted release on the real terrain; adjust medal distances only if the measured best at full Easy height falls outside 5-7 m, and record it.
- Pad A is both "let go" (seated) and "flip" (in the air) and "Start" (card). They are in different states, so no conflict, but the release press must not also start a flip that frame. Mitigation: the release frame consumes the jump action.
- Arrow keys are also movement keys; they switch tabs only while a card is open, when the player is frozen.

---

## Implementation Units

### U1. Swing geometry and pendulum (`src/world/swings.ts`, `src/games/swing/pendulum.ts`)

- **Goal:** the swing's place and motion as pure maths (R1-R5, R8).
- **Requirements:** R1, R2, R3, R4, R5, R8.
- **Files:** create `src/world/swings.ts`, `src/games/swing/pendulum.ts`; tests in `tools/check-swing.ts`.
- **Approach:** constants in one `SWING_TUNING` object (damping 0.06/s, pump kick Easy 0.55-1.05 rad/s scaled by timing, Easy window outer 50% of amplitude, Pro window outer 18%, Easy cap 75°, Pro hard limit 95°, slack above 80° with |omega| < 0.4 rad/s, drag-feet damping 1.2/s, release window 25-40° past bottom while moving forward). A press from rest gives a small start push so the first pump does something.
- **Test scenarios:** from rest, Perfect-timed pumps reach 60° within 12 swings and Easy mashing (a press every 0.2 s) reaches at least 30° but never beyond 75°; with no pumping, 70° decays below 30° within 30 s; drag feet stops a 60° swing within 4 s; on Pro a press in the middle of a swing adds nothing; a seat at any theta in ±95° stays > 1.0 m from the trunk centre and > 2.5 m from the cedar; seatAt(theta=0) is 0.55 m above the ground at the rest point; the release window is reported only while moving forward and 25-40° past bottom.
- **Verification:** `npm run check:swing` passes the pendulum and geometry checks.

### U2. Motor: ballistic flight

- **Goal:** a released rider keeps their speed (R6).
- **Requirements:** R6.
- **Files:** modify `src/player/motor.ts`; covered by `tools/check-swing.ts`, regression by `check:character` and `check:trampoline`.
- **Approach:** `ballistic = false` field; in `step`, when ballistic and not grounded, horizontal velocity changes only by a steer of up to 1.5 m/s toward the wish direction; cleared when grounded, swimming, flying, or in `teleport()`.
- **Test scenarios:** released at 37° from 75° on the real swing, the motor lands 5.5-7 m along the launch line with no stick input; with ballistic false (normal jump), the existing air-control numbers are unchanged (existing checks pass); ballistic clears on the first grounded frame.
- **Verification:** `npm run check:swing`, `npm run check:character`, `npm run check:trampoline`.

### U3. Start card tab groups and input actions

- **Goal:** one ring, tabbed card, Easy/Pro row (R9, R10).
- **Requirements:** R9, R10, R14.
- **Files:** modify `src/games/activities.ts`, `src/ui/ActivityPanel.tsx`, `src/ui/hud/games.css`, `src/games/Games.tsx`, `src/controls/input.ts`; tests in `tools/check-games.ts` and `tests/e2e/swing.spec.ts`.
- **Approach:** per KTD5. `formatValue` honours `decimals`. The panel hides score and best for `scoreless`. `bestLabel` on the ring prompt names the group ("start Tree swing"). Remember last tab in localStorage. The card's tabs are buttons (click works); the active tab is `aria-selected`. Option row: "Who's swinging: Easy" with an X keycap.
- **Test scenarios:** three activities in one group register one interactable and one ring; E opens the last-used tab (first time: lowest order); cycleBriefing(+1) from the last tab wraps to the first; confirm starts the shown tab's activity; an activity without a group still opens its own card (existing check-games cases pass); `formatValue({ scoring: 'points', units: 'm', decimals: 1 }, 5.27)` is "5.3 m"; cardOption.cycle is called on X while the card is open and not otherwise.
- **Verification:** `npm run check:games`; e2e card test in U7.

### U4. Rider, Player seated branch, pose and camera

- **Goal:** sitting, pumping, letting go, flipping and landing feel right (R3-R8, R15).
- **Requirements:** R3, R4, R5, R6, R7, R8, R15.
- **Files:** create `src/games/swing/rider.ts`, `src/player/swingPose.ts`; modify `src/player/Player.tsx`, `src/games/events.ts` (`swing:landed`), `src/controls/input.ts` (actions `swingPump` on Space keydown and pad RT press, `swingRelease` on Enter keydown and pad A press).
- **Approach:** per KTD3, KTD4, KTD9. Stick pump: crossing |moveY| > 0.6 in the direction of travel counts as a pump press. In flight after release, the trampoline trick model runs (`newAir`, `startFlip`, `stepTrick`, `gradeLanding`) with level little (Easy) or pro (Pro); on the first grounded frame Player emits `swing:landed { distance: alongLaunch(...), grade }`, plays Jump_Land or Roll on a flop, and sets a re-seat timer when the run asks for it. Slack rope: rider releases with the seat velocity scaled by 0.3 and a "Slack rope!" shout. `registerGameState('player')` gains `swing: { seated, theta, amplitudeDeg, level, inFlight, lastDistance }`.
- **Test scenarios:** (headless) seat -> pump perfectly 10 times -> amplitude > 55°; release in window -> lands 4.5-7 m; (browser, U7) E on card seats the player, status shows seated, Enter launches, landing reports a distance.
- **Verification:** `npm run check:swing`; `tests/e2e/swing.spec.ts`.

### U5. Swing scene (`src/games/swing/Swing.tsx`)

- **Goal:** the swing and its game props are visible and match the maths (R1, R8, R12, R13).
- **Requirements:** R1, R8, R12, R13.
- **Files:** create `src/games/swing/Swing.tsx`; mount it in the scene next to `<Games/>` (`src/App.tsx` or wherever Games is mounted).
- **Approach:** per KTD8. Bark-brown limb (tapered cylinder from trunk at pivot height to 0.6 m past the rope tie), two 2 cm rope tubes rebuilt as straight lines each frame (cheap: two thin cylinders oriented to the seat ends), plank 0.45 x 0.2 x 0.04 m. Metre lines are thin white quads on the ground following the terrain; medal flags small poles with coloured flags; bale: cylinder with hay texture colour #d9b25a and twine rings, mown circle a slightly lighter ground disc. Colliders only for the bale (KTD7).
- **Test scenarios:** visual, by screenshot in U7: seat at rest under the limb; Swing Jump shows lines and flags; Shoe Kick shows the bale at 5 m.
- **Verification:** screenshots from the e2e spec at fixed advanced time.

### U6. The three activities, boots and sound

- **Goal:** the modes play as specified (R11-R14, R16).
- **Requirements:** R11, R12, R13, R14, R16.
- **Files:** create `src/games/swing/swing.ts`, `freeSwing.ts`, `swingJump.ts`, `shoeKick.ts`, `controls.ts`; modify `src/games/catalog.ts`, `src/games/projectiles.ts` (boot kind), `src/audio/sfx.ts` (creak).
- **Approach:** per KTD6 and KTD7. Controls lists: pump (Space / RT), let go or kick (Enter / A), flip (Space / A, Swing Jump only), slow down (C / B), get off (E / Y, Free swing only). Swing Jump `leaveRadius: 25`, Shoe Kick `leaveRadius: 25`, Free swing `leaveRadius: 25`. Status line: "Jump 2 of 3 · best 5.4 m" / "Boot 3 of 5". Medal callouts "Gold! 6.2 m". Shoe Kick boot projectile from the rider's foot position (seat position + 0.35 m forward along launch, -0.2 m), velocity = seat velocity * 1.15 + 1.2 m/s up.
- **Test scenarios:** Swing Jump: three scripted releases -> run finishes with score = best distance, best saved, a fourth release is impossible; a quit mid-run saves nothing and unseats; Shoe Kick: a boot fired at a scripted release that lands on the bale scores 3 and the bale moves to 6 m; a boot landing 1 m short of the bale edge scores 1; after 5 resolved boots the run finishes and saves; Free swing: get off ends the run with no result card.
- **Verification:** `npm run check:swing`, `npm run check:games`.

### U7. Place, tests, docs

- **Goal:** ship-ready (R17).
- **Requirements:** R17, and the docs/mini-games.md checklist.
- **Files:** modify `src/world/places.ts`, `package.json` (`check:swing`), `README.md` (swing keys), `docs/mini-games.md` (tab groups and `scoreless` / `decimals` / `cardOption`); create `tools/check-swing.ts`, `tests/e2e/swing.spec.ts`.
- **Approach:** e2e: open at the ring, E opens the card showing the last tab, → switches tab, X toggles Easy/Pro, Esc cancels; Swing Jump: start, advance past countdown, press Space at turnaround times (read theta from `render_game_to_text().player.swing`), Enter in the window, advance until landed, check `lastDistance > 2`; screenshots of the card, seated side view, a jump in flight, Shoe Kick bale; R quits beside the ring.
- **Test scenarios:** as listed; all existing e2e specs still pass.
- **Verification:** full gates below.

---

## Deferred / Open Questions

- Deferred (from scope): rider camera, stand-up swinging, per-kid Easy, tire swing, trampoline one-ring card.
- Open, non-blocking: whether the farm has a real swing (type, rope length) - constants make it a one-line change.

## Verification Contract

| Gate | Command |
| --- | --- |
| Types + build | `npm run build` |
| Lint | `npm run lint` |
| Swing headless | `npm run check:swing` |
| Games headless | `npm run check:games` |
| Regression headless | `npm run check:character`, `npm run check:trampoline` |
| Browser | `npx playwright test tests/e2e/swing.spec.ts tests/e2e/games.spec.ts tests/e2e/trampoline.spec.ts` |

## Definition of Done

- All gates above pass in the cloud container.
- Existing walking, jumping and trampoline numbers unchanged.
- Trampoline games still open their own cards (no group) and score.
- Screenshots of the card, the seated view, a jump and the bale reviewed.
- Commits on branch `swing`, bundled into project files for Ivan's Mac; main untouched.
