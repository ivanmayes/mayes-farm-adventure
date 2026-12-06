---
title: Playable Animals - Plan
type: feat
date: 2026-12-06
artifact_contract: ce-unified-plan/v1
product_contract_source: ce-plan-bootstrap
execution: code
depth: deep
---

# Playable Animals - Plan

## Goal Capsule

Let the kids turn into six animals in the open world (fox, eagle, horse, bull, bear, snake) and give five of them a short home-challenge mini game at their den.
Only CC0 models or models we make ourselves.
Ship as local branch `animals` on Ivan's Mac, unmerged.

## Product Contract

Source: the approved pitch (https://claude.ai/artifact/SBh8rqH71c3HaQeWcAzFW7) and project memory `animals.md`; Ivan's ask "Do all the animals and games. fully free models or make one".

### Requirements

- R1. A picker turns the player into any of six animals anywhere in the open world, and back to the human. Opens with B (keys) or D-pad down (pad); 1-6 or the stick picks; Y/F turns back.
- R2. Every animal shares one control scheme: move, A/Space = jump verb, Shift/LT = fast, C/X = low verb, Q/pad B = sense, E = interact.
- R3. Each animal moves in its own way: fox pounces, eagle flies and glides, horse gallops and jumps, bull charges and bucks, bear climbs steeper ground and stands, snake slithers and swims.
- R4. Each animal has a den on the real map: fox (-235,-635), snake (-205,-578), horse = north-hay herd (60,-470), bull = middle-pasture bull (130,-120), eagle nest (-262,40), bear (-120,450). Dens show on the map/places list.
- R5. Horse and bull are ridden: you mount the herd animal (E near it); the herd copy hides while ridden and is left where you dismount.
- R6. Home games, one per animal except the snake (its egg game belongs to the snake-eggs thread): fox Mouse Hunt, eagle Ridge Rings, horse Barrel Race, bull Eight-Second Rodeo, bear Honey Hunt. Starting one turns you into that animal.
- R7. No fail states: a game never kills you or sends you home; at worst it ends and shows your score.
- R8. Models are CC0 (Quaternius Fox; Horse/Bull already in repo) or made by us (bear on the CC0 Wolf rig, eagle and snake built in code).

### Key Decisions

- KD1. (session-settled: user-approved — chosen over separate scenes: the pitch was approved with open-world play) Animals play in the open world, not a new scene. Governs R1, R4, R6.
- KD2. (session-settled: user-directed — chosen over CC-BY packs: "fully free models or make one") CC0 or self-made models only. Governs R8.

## Planning Contract

### Key Technical Decisions

- KTD1. Body layer in `src/player/motor.ts`: a `BodySpec` (shape, radius, halfHeight, speeds, jump, gravity, maxSlopeDeg, canSwim, camera, optional `step` hook that owns the frame's move) and `motor.setBody(spec)` that rebuilds the collider in place and keeps pos/vel. The human is `HUMAN_BODY` with today's numbers, so existing behaviour and tests do not change. (session-settled: user-approved — chosen over a second motor per animal: the snake-eggs and mole threads agreed to plug into one layer.)
- KTD2. Animal state lives in a plain module (`src/animals/state.ts`: current id, verbs, timers) read by frames; the zustand store only gets `animal: AnimalId | null`, set on transform events, never per frame (CLAUDE.md: no setState in useFrame).
- KTD3. Rendering: `Player.tsx` hides the human model while an animal is active (like the driving short-circuit) and `src/animals/AnimalAvatar.tsx` places the animal model on the motor. Horse/bull show the human seated on top (Driving_Loop clip, pelvis snapped to a saddle point).
- KTD4. Picker key B and pad D-pad down (only when not flying or swimming, where D-pad down still descends), then digits 1-6 inside the open picker. Digits outside the picker stay emotes. (Resolves the 1-9 emote conflict in the pitch.)
- KTD5. While an animal: `seatDrop` (Q / pad B) means sense, `toggleFly` (F / pad Y) means back to human, `toggleCrouch` (C / pad X) means the low verb, `jump` the jump verb. While an animal, drop `toggleFly` from the frame whenever `doubleTap` is present (fast flapping must not turn the eagle back), and delete `toggleFly` after it turns you back so the human does not also start flying.
- KTD6. Models: the CC0 Fox.glb and Wolf.glb (Quaternius pack, GitHub mirror) are downloaded to an untracked folder; `scripts/build-animals.ts` accepts .glb input and an `--only` filter so the existing animal files are not rebuilt, and gains Fox. A new `scripts/build-bear.ts` reshapes the CC0 Wolf (per-vertex scale by dominant joint: thicker torso and legs, short tail, round ears, short snout) and recolours it brown, keeping the Wolf clips. Eagle is a code-built rigid-part model with flap/glide/dive poses; snake is a code-built tube that follows the head's trail.
- KTD7. Horse jump and bull buck are procedural (root motion + body pitch), because the in-game clips are trimmed.
- KTD8. Games use `registerActivity` per `docs/mini-games.md`, with `onStart` calling `becomeAnimal(id)` and `onEnd` turning you back into yourself (Ivan, 2026-12-06; was: leave you as the animal).

### High-Level Technical Design

Directional, not prescriptive.

```
input (InputPump) ──> Player.tsx useFrame
                        ├─ picker open? -> AnimalPicker (HUD) chooses id -> becomeAnimal(id)
                        ├─ animal active? -> motor.step(dt, inp) with body.step hook
                        │                    -> AnimalAvatar pose/clip from animalState
                        └─ human -> today's path
becomeAnimal(id) -> motor.setBody(BODIES[id]); world.setAnimal(id); claimHerd(id) for horse/bull
games/<animal>/ -> registerActivity -> onStart becomeAnimal -> onTick reads animalState/motor
```

Animal state machine (per animal): `idle -> move -> verb (pounce|flap|jump|buck|stand|coil) -> land -> idle`; eagle adds `fly <-> glide <-> dive`, snake adds `swim`.

### Scope Boundaries

- Snake egg game: snake-eggs thread.
- Mole: mole thread.
- No multiplayer, no animal sounds beyond reused sfx.

### Deferred to Follow-Up Work

- Eagle fish snatch at the big pond (needs fish visuals from the fishing thread).
- Per-kid animal unlocks.

### Risks

- Bear at 40° can climb some bluff faces that are meant to be barriers; keep bear maxSlope below the bluff rock threshold if playtests show it.

- Collider rebuild mid-air can tunnel into terrain: setBody lifts pos to the terrain height plus the new half height.
- Bear reshaping may look lumpy: acceptable cartoon look; fallback is the Wolf scaled bigger and recoloured.

## Implementation Units

### U1. Body layer
Goal: KTD1. Files: `src/player/motor.ts`, `src/player/bodies.ts` (new), test `tools/check-animals.ts` wired as `check:animals` through `tools/run-in-vite.mjs`. Bodies carry their own swim depths (the snake floats at the surface).
Approach: move CAPSULE/MOVE into `HUMAN_BODY`; `setBody` swaps collider shape and KCC slope; speeds and gravity read from the body.
Test scenarios: human body unchanged (existing check scripts pass); setBody to bear keeps position and climbs a 40° slope the human cannot; snake body is low (camera height small).

### U2. Animal state, picker, avatar, dens
Goal: R1, R2, R4, KTD2-5. Files: `src/animals/{state,bodies,AnimalAvatar,AnimalPicker}.tsx`, `src/controls/input.ts` (KeyB, pad DOWN press -> `animalPicker`), `src/player/Player.tsx`, `src/world/places.ts`, `src/world/store.ts`.
Test scenarios: B opens picker, 1 turns into fox, F turns back without starting human flight; double-tap Space as an animal does not turn back; pad D-pad down while flying descends and opens no picker; picker blocks movement while open; dens appear in PLACES; test API `render_game_to_text` reports `animal`.

### U3. Fox + Mouse Hunt
Goal: R3, R6 fox. Fox model in build-animals.ts. Pounce = jump verb (high arc, nose-down). Sense shows rustling grass rings over hidden mice. Game: catch as many mice as you can in 90 s near the den (points).
Test scenarios: pounce on a mouse spot scores a point; pounce elsewhere does not; game ends at 90 s with result card.

### U4. Horse ride + Barrel Race
Goal: R5, R6 horse, KTD7. Files: `src/animals/ride.ts`, `src/scene/Animals.tsx` (module-level herd registry with claim/release; a claimed animal is skipped in useFrame and hidden; release puts it at the dismount spot), `src/games/barrels/`. E near a herd horse mounts it (hides the herd copy). Gallop on fast, jump verb hops 1.2 m. Game: cloverleaf around three barrels then back through the gate (time, CourseRun gates).
Test scenarios: mount and dismount leave the herd horse at the dismount spot; course finishes with a time.

### U5. Bull + Eight-Second Rodeo
Goal: R5, R6 bull, KTD7. Files: `src/scene/Animals.tsx` (same claim/release), `src/games/rodeo/`. Ride the bull; charge on fast. Game: bull bucks in a bale ring; a balance meter swings and you lean with the stick; the timer counts while balanced; falling off ends the round with your seconds (no fail state, R7). Points = tenths held, 8 s = full ride bonus.
Test scenarios: holding the stick against the lean keeps balance and reaches 8 s; no input falls off before 8 s and the card shows the time.

### U6. Snake body
Goal: R3 snake. Low ball/capsule body, slithers (S-curve tube), swims on water, coil = low verb, strike = jump verb. Tell the snake-eggs thread when ready.
Test scenarios: snake moves and swims across a pond without sinking; tube follows the trail.

### U7. Eagle flight + Ridge Rings
Goal: R3 eagle, R6 eagle. Flight `step` hook: flap (jump) climbs, glide sinks slowly, fast = dive, lands on ground. Code-built eagle model. Game: ring course along the west bluff from the nest (time).
Test scenarios: flapping gains height; no input glides down and lands; course of rings finishes with a time.

### U8. Bear + Honey Hunt
Goal: R3 bear, R6 bear, KTD6. `build-bear.ts` makes `public/models/animals/Bear.glb`. Climbs to 40°, stand up on low verb. Game: sniff (sense) to find 5 hives in the south woods; time to find all.
Test scenarios: sense points toward the nearest hive; finding all five ends with a time.

### U9. Tests and docs
Goal: verification. `npm run check:animals` (headless), `tests/e2e/animals.spec.ts` (picker, each animal moves, each game starts with E twice), README section, docs/mini-games.md list.

## Verification Contract

- `npm run build` (tsc + vite) passes.
- `npm run lint` passes.
- `npm run check:character`, `npm run check:games`, `npm run check:trampoline`, `npm run check:animals` pass.
- `tests/e2e/animals.spec.ts` and `tests/e2e/games.spec.ts` pass in the cloud; full suite run once before shipping.

## Definition of Done

- All U1-U9 built; verification passes; branch `animals` committed and bundled to Ivan's Mac, not merged.

## Review

Lite doc review (one independent combined reviewer), 5 findings applied (double-tap/turn-back, D-pad picker guard, herd claim in Animals.tsx, verification scripts, model download step). No open items.
