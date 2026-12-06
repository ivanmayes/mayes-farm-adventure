---
title: Ozark wildlife on the farm - Plan
type: feat
date: 2026-12-06
artifact_contract: ce-unified-plan/v1
product_contract_source: ce-plan-bootstrap
execution: code
---

# Ozark wildlife on the farm - Plan

## Goal Capsule

- **Objective:** Exploring the farm, kids meet wild Ozark animals that live where they really would (deer at the woods edge at dawn, squirrels in the oaks, frogs at the ponds after dark, a rare elk herd or bear), that notice you and run or hide, and that they can sneak up on by crouching, with no drop in frame rate they can feel.
- **Means:** a habitat grid baked at load drives seeding of resident herds and an ambient ring of critters (KTD2, KTD4); one shared brain with a noticed meter (KTD6); kinematic movement on the height field with skinned-near / instanced-far drawing (KTD3, KTD5).
- **Authority:** Ivan's approved pitch (https://claude.ai/artifact/AdYsDjVYiY1hD7QeZkfxxQ, source `/mnt/project-files/farm-adventure/wildlife/pitch/index.html`) > this plan > CLAUDE.md and existing code conventions.
- **Stop conditions:** stop and report if the habitat bake takes over 150 ms at load or the wildlife tick stays over 1 ms on the cloud headless check after tuning caps, if moving the deer breaks livestock in `src/scene/Animals.tsx`, or if no model at all can be built.
- **Execution profile:** one branch `wildlife` off main 0b343d1, local commits only (the repo has no git remote), shipped to Ivan's Mac as a git bundle. No merge to main until Ivan says so.

---

## Product Contract

### Summary

Add a wildlife system in `src/wildlife/` that seeds and runs about 20 Ozark species from data, using models from free sources. Species whose models are not built yet are skipped. The 5 deer in `Animals.tsx` move into it.

### Problem Frame

The farm has livestock and 5 deer that graze and bolt, but nothing else lives in the woods, fields, creeks or ponds, and nothing changes between dawn, day and night. Ivan asked for rabbits, squirrels, deer, rare elk, birds and any other Arkansas Ozark animals with models, seeded by habitat with real behaviour, and approved the pitch.

### Key Decisions

- **Build pitch steps 1 to 4; the Critter Journal is out.** (session-settled: user-directed — chosen over building the journal now or only step 1: Ivan said "ok lets build the animals" after reviewing the pitch, where the journal was optional.) Governs R1, R9.
- **Wildlife never attacks and can't be hit by the slingshot or blaster; a stone only startles it.** (session-settled: user-approved — chosen over hunting: pitch default for a kids' game, Ivan proceeded to build.) Governs R7.
- **Free models only; licences don't matter for this local game.** (session-settled: user-directed — chosen over paid packs or generators: Ivan's standing rule.) Governs R10.
- **Wild turkey, armadillo and box turtle are left out** because no free animated model was found. Governs R1.

### Requirements

- R1. Species seeded where models exist: white-tailed deer, elk (rare), cottontail rabbit, gray/fox squirrel, songbirds (cardinal, blue jay, bluebird, robin by tint), crow, turkey vulture, red-tailed hawk, bald eagle (winter, rare), great blue heron, frog, raccoon, opossum, skunk, coyote, barred owl, bats, red fox, black bear (rare).
- R2. Placement follows habitat from the game's own data (tree cover, slope, creeks, ponds, buildings, fields); no animal stands in water (except heron wading and frogs at the bank), on a bluff face, on a building pad, or outside its species' habitat.
- R3. Residents (deer, elk, coyote, bear, vultures, heron, hawk, eagle) live in the same places on every visit for the same seed.
- R4. Small critters appear around the player out of view and disappear when far away, and a given spot gives the same critter when revisited.
- R5. Activity follows the hour (dawn/dusk, day, night) and the season from `src/world/time.ts`; inactive residents rest at bed spots, inactive ambient species don't spawn.
- R6. Elk, bear and bald eagle appear only on rolled days (elk 15/35/30% in summer/fall/winter, bear 17% summer and fall, eagle 50% winter); the roll repeats when the clock passes dawn; `#wildlife=elk|bear|eagle` forces one.
- R7. Each animal notices threats (player by stance, vehicles, stones landing near it) through a noticed meter, goes alert past half, then flees toward cover or does its species move (squirrel up a trunk, rabbit freeze then bolt, opossum plays dead, birds flush to a perch, frog plops, elk trots then stares, bear ambles off). Crouching lets you get much closer than walking; vehicles scare from far away.
- R8. Each species makes its call (snort, caw, hoot, chatter, croak, yip, bugle in fall, frog chorus) through synthesized sound, silent in `?test`.
- R9. Wildlife state is visible to tests through `render_game_to_text()`.
- R10. Models come from free sources and are built by `npm run models:wildlife` with credits in `public/models/CREDITS.md`.

### Success Criteria

- With a full model set, walking from the farmstead to the south ponds at dawn shows deer, rabbits, birds and squirrels within a few minutes; at 10 PM, frogs, raccoons, bats and owls instead.
- Wildlife adds under 1.5 ms per frame of CPU on Ivan's Mac (measured with `npm run perf` once shipped); cloud headless check budget is under 1 ms for the logic tick.

### Scope Boundaries

- Deferred: Critter Journal, fish jumping in ponds (fishing thread), interaction with playable animals (branch "animals" not on main; a threat registry hook is provided), wild turkey, armadillo, box turtle, a self-running clock.
- Not touched: livestock behaviour and models in `Animals.tsx` (another branch edits it; only the deer leave).

### Outstanding Questions

Deferred to implementation:
- Exact clip names per downloaded model; mapped in the species table when each model is built.
- Final counts and caps after the first perf measurement on the Mac.

### Sources

- Pitch page and prototype: `/mnt/project-files/farm-adventure/wildlife/pitch/index.html`, `/mnt/project-files/farm-adventure/wildlife/scripts/bake.py`, `seed.py` (machine-local, best effort; this plan governs any disagreement).
- Existing patterns: `src/scene/Animals.tsx` on main (skinned clones, `inRange`, deer flee; a `bakePose` instanced-far version exists only on the unmerged farm-herd-grass-entrance branch), `scripts/build-animals.ts` (Quaternius colour bake and join), `src/audio/sfx.ts` (synth one-shots), `tools/check-games.ts` (headless data load), `tests/e2e/living.spec.ts`.

---

## Planning Contract

### Key Technical Decisions

- KTD1. **Pure logic in `src/wildlife/`, React only in `Wildlife.tsx`.** `habitat.ts`, `species.ts`, `spawner.ts`, `brain.ts` import no React or three scene objects (three math only), so `tools/check-wildlife.ts` can run them in Node like the other checks.
- KTD2. **Habitat bake on an 8 m grid at load** (300 × 300 over the 2400 m tile): class per cell (water, bluff, woods, edge, open, yard, creek side, pond shore) plus distance fields (to woods, to open, to creek, to pond, to buildings) as typed arrays. Inputs: `hm.heights` via `slopeDegrees`, `hm.treeCover`, `getWater()` ponds and creeks (bake runs after `prepareWater`), `layout.buildings`, building pads, `layout.fields`, farm boundary. Distance fields use a two-pass chamfer transform; species scores combine them as in `seed.py`.
- KTD3. **No physics bodies or colliders on wildlife; kinematic on the height field.** (session-settled: user-approved — chosen over Rapier bodies per animal: Rapier was about 60% of frame time.) Ground height from `sampleHeight`, avoidance from the habitat grid.
- KTD4. **Two populations.** Residents are seeded once from `mulberry32(seed)` into home ranges with a bed cell (woods) and feed cells; ambient critters are spawned per 32 m spawn tile in a ring 40 to 140 m from the player, keyed by a tile hash so a tile always gives the same critters, and despawned past 170 m. Ambient spawns prefer tiles outside the camera's view.
- KTD5. **Rendering: global cap of 24 skinned animals, nearest first within 75 m; everyone else within 650 m drawn as one frozen-pose `InstancedMesh` per model.** `src/wildlife/pose.ts` is new: it bakes one skinned frame per model into static geometry for the far `InstancedMesh` (main's `Animals.tsx` has no far path; it draws every animal skinned up to 650 m). Written independently so `Animals.tsx` changes stay minimal. Flying birds, bats and soaring vultures use the far instanced path with a whole-body bob, bank and wing-pose swap instead of skinning.
- KTD6. **One brain, data-tuned.** States: rest, forage, wander, travel, alert, flee, hide, plus `special` per species (climb, perch, soar, wade, playDead, freeze). The noticed meter fills at `rate × stanceFactor × (cover ? 0.5 : 1)` while a threat is inside the species' notice radius × stance factor, and drains at a fixed rate; ≥ 0.5 alert, ≥ 1 flee. Stance factors: sprint 1.6, walk/jog 1.0, crouch 0.45, driving 2.2, swimming 0.8. Flee direction is the habitat grid's distance-to-woods descent blended with "away from threat".
- KTD7. **Models are optional at runtime.** `scripts/build-wildlife.ts` writes `public/models/wildlife/<id>.glb` and `manifest.json` (ids present, scale, clip map). `Wildlife.tsx` loads only what the manifest lists; species with no model are not seeded. No 404s, no crash.
- KTD8. **Variants by tint and scale, not extra files.** Songbird species, crow, hawk, eagle, opossum and the black bear reuse one base model with a material colour/vertex recolour and a scale, set in the species table.
- KTD9. **Threats come from a small registry.** Built-ins: the player (`player.motor.pos`, status from `world()`), the driven vehicle (`garage.driving`), and live stones (`liveProjectiles()`). `registerThreat()` is exported for the playable animals branch later.
- KTD10. **Rare days.** Rolls use `mulberry32(seed + dayKey)`, where dayKey is the local calendar date at load plus the number of dawns (hour crossing 7.0) since; the resident seed stays fixed. `#wildlife=` forces; tests use the force.
- KTD11. **Calls via new `sfx` functions** (snort, caw, hoot, chatter, croak, yip, bugle, peep), throttled per species, distance-attenuated by gain only.

### High-Level Technical Design

```
App.tsx (after prepareWater) -> <Wildlife hm>
  Wildlife.tsx
    load manifest -> useGLTF(models present)
    useMemo: bakeHabitat(hm)  [habitat.ts]
             createPopulation(habitat, species, seed) [spawner.ts]
    useFrame:
      threats = collectThreats()             [threats.ts]
      spawner.update(playerPos, camera, hour, season)   // ambient ring, rare day roll
      for agent: brain.step(agent, dt or 0.5 s when far, habitat, threats)   [brain.ts]
      lod.assign(agents, camera)  -> skinned pool (≤24) | instanced far | hidden
      calls.maybe(agent)                      [calls.ts -> sfx]
    registerGameState('wildlife', ...)
```

### Assumptions

- Sketchfab models arrive after Ivan's approval; until then only deer (existing Deer/Stag), fox (Quaternius Fox) and coyote (Quaternius Wolf tinted) can be built. The code and tests must pass with that set.
- `living.spec.ts` deer test moves to `wildlife.spec.ts`; the livestock test stays.

### Sequencing

U1 → U2 → U3 → U4 (independent of U1-U3) → U5 → U6 → U7 → U8.

---

## Implementation Units

### U1. Habitat bake and species table

- **Goal:** pure habitat grid and the species data table.
- **Requirements:** R1, R2, R5, R6.
- **Dependencies:** none.
- **Files:** `src/wildlife/habitat.ts`, `src/wildlife/species.ts`, `tools/check-wildlife.ts` (new), `package.json` (`check:wildlife`).
- **Approach:** port `bake.py` classification and distance fields (KTD2). `tools/check-wildlife.ts` loads `public/terrain/trees.bin` into `hm.treeCover` (bytes / 255, as `loadHeightmap` does) and runs `treeSpots`, `bluffRocks`, `prepareWater`, `levelBuildingPads` in `App.tsx` order before `bakeHabitat`; species rows carry habitat score function, groups, group size, spread, pattern (crep/day/night/dusk), seasons, rare chances, notice radius, flee distance, speeds, special move, model id, tint, scale, length, clip map, call. Activity curves as in the pitch script.
- **Test scenarios:** classes cover the farm with water at every pond centre; a bluff cell at the west bluff (-262, 40) area is `bluff`; each species' score has at least one positive cell inside the farm; bake under 150 ms.
- **Verification:** `npm run check:wildlife` passes the habitat section.

### U2. Spawner: residents, ambient ring, rare days

- **Goal:** deterministic population with home ranges, ambient tiles and day rolls.
- **Requirements:** R2, R3, R4, R5, R6.
- **Dependencies:** U1.
- **Files:** `src/wildlife/spawner.ts`, `tools/check-wildlife.ts`.
- **Approach:** KTD4 and KTD10; residents get bed + 3 feed cells; ambient tiles weighted by species score × activity; caps per species and an overall ambient cap of 40.
- **Test scenarios:** same seed gives identical resident positions; no agent in water/bluff/pad/outside habitat (heron/frog exceptions); moving the player 400 m away despawns ambient and returning restores the same critters per tile; at hour 12 no frogs/raccoons spawn, at 22 no squirrels; forced `elk` spawns the herd in open fields.
- **Verification:** check script section passes.

### U3. Brain, threats and movement

- **Goal:** state machine, noticed meter, steering, special moves.
- **Requirements:** R7, KTD6, KTD9.
- **Dependencies:** U1, U2.
- **Files:** `src/wildlife/brain.ts`, `src/wildlife/threats.ts`, `tools/check-wildlife.ts`.
- **Approach:** per-agent state, heading, speed, target, meter; schedule-driven travel bed↔feed for residents; herd leader following; flee along distance-to-woods descent; squirrels pick the nearest broadleaf tree from a tree list that `Wildlife.tsx` and `check-wildlife.ts` compute once with `placeTrees(treeSpots(hm))` and pass into `createPopulation` (`brain.ts` never imports from `src/scene/`), and climb (y offset); birds pick perch cells (edge trees or fences) and fly; vultures circle a soar centre; bats loop over water/fields; frog plops (hidden for a few seconds); opossum plays dead 10 s.
- **Test scenarios:** walker at 25 m makes a deer flee within 2 s; crouching at 18 m leaves it alert or calm; driving at 50 m makes it flee; a stone landing 5 m away startles a rabbit; flee ends in woods; squirrel climbs; no agent ever enters water while fleeing; 500 agents tick in under 1 ms.
- **Verification:** check script section passes.

### U4. Model pipeline

- **Goal:** `npm run models:wildlife` builds GLBs + manifest from whatever sources are present.
- **Requirements:** R10, KTD7, KTD8.
- **Dependencies:** none.
- **Files:** `scripts/build-wildlife.ts`, `package.json`, `public/models/wildlife/*`, `public/models/CREDITS.md`.
- **Approach:** Quaternius glTF path (colour bake + join, like `build-animals.ts`) for Fox and Wolf; generic glb/gltf path for Sketchfab (prune, dedup, resample, keep listed clips, texture resize to ≤512 if a resizer is available, meshopt); copies Deer/Stag from `public/models/animals`; records per model scale-normalising length, clip names; writes manifest.
- **Test scenarios:** builds with only the Quaternius sources; each output under ~400 KB; manifest lists only built ids.
- **Verification:** run it; `check:wildlife` reads the manifest and loads each GLB headless.

### U5. Rendering and mounting

- **Goal:** `Wildlife.tsx` draws agents with LOD and animation.
- **Requirements:** R1, R9, KTD5, KTD7.
- **Dependencies:** U1-U4.
- **Files:** `src/wildlife/Wildlife.tsx`, `src/wildlife/pose.ts`, `src/App.tsx`.
- **Approach:** manifest fetch then `useGLTF`; skinned pool allocated per model up to its share of the cap; far instancing; clip verbs via clip map with fallbacks; tints; `registerGameState('wildlife', …)` listing species, state, position, meter (near ones) plus counts and day roll; `#wildlife=` parsing.
- **Test scenarios:** game loads with the minimal model set; skinned count never exceeds 24; state hook reports agents.
- **Verification:** `npm run build`, e2e.

### U6. Deer move out of Animals.tsx

- **Goal:** one deer brain.
- **Requirements:** R1.
- **Dependencies:** U5.
- **Files:** `src/scene/Animals.tsx`, `tests/e2e/living.spec.ts`.
- **Approach:** remove the two deer herds and the deer flee branch; keep `Deer` in `KINDS` only if still referenced (remove if not). Move the deer-bolt test to `wildlife.spec.ts`.
- **Test scenarios:** livestock test still passes; no `Deer` in the `animals` state.
- **Verification:** `living.spec.ts` passes.

### U7. Calls

- **Goal:** species calls through `sfx`.
- **Requirements:** R8, KTD11.
- **Dependencies:** U3.
- **Files:** `src/audio/sfx.ts`, `src/wildlife/calls.ts`.
- **Approach:** add synth functions; trigger on alert/flee and on idle timers by pattern (frog chorus at night, owl hoots, coyote yips far); `sfxLog` records names in test.
- **Test scenarios:** alerting a deer logs `snort`; nothing plays in `?test` audio.
- **Verification:** check script + e2e reads `sfxLog` if exposed, otherwise state.

### U8. Tests and docs

- **Goal:** prove behaviour in the browser and document it.
- **Requirements:** R9.
- **Dependencies:** U5-U7.
- **Files:** `tests/e2e/wildlife.spec.ts`, `README.md`, `CLAUDE.md`.
- **Approach:** e2e: deer flee when walking up; crouch approach stays calmer; hour change via `#time=22` shows night species and no squirrels; `#wildlife=elk` reports the elk day forced, and elk agents only when `elk` is in `manifest.json` (otherwise zero elk agents; the elk browser check is a residual waiting on models). README section "Wildlife" (species table pointer, hash options, how to add a species, model build).
- **Verification:** `npx playwright test tests/e2e/wildlife.spec.ts tests/e2e/living.spec.ts`.

---

## Verification Contract

- `npm run build` (type check + build) and `npm run lint`.
- `npm run check:wildlife` (new headless check: habitat, spawner, brain, timing, manifest).
- `npx playwright test tests/e2e/wildlife.spec.ts tests/e2e/living.spec.ts`, then the full suite once before shipping (cloud browsers per project memory: symlink chromium_headless_shell build).
- View screenshots (`views.spec.ts`) may change if wildlife is in frame: look at the new image first; ambient spawns avoid the camera view, so baselines should hold.

## Definition of Done

- All units done, checks and the e2e specs above pass, full suite run once.
- Missing models degrade to "species skipped" with no console errors.
- No experimental or dead code left from abandoned approaches.
- Branch `wildlife` committed locally and bundled to the Mac; residuals (models still to download, perf measurement on the Mac) listed in the report.
