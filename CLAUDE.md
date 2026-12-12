# Farm Adventure: notes for Claude

A 3D web game on the family farm in the Arkansas Ozarks, built on real USGS terrain.
Read README.md for controls, the data pipeline and the stack.

## Architecture

- `src/App.tsx` mounts the Canvas and the `World` (scene parts in `src/scene/`).
- `src/world/store.ts` is the zustand store. Per-frame code reads it with `world()`, never with hooks.
- `src/terrain/heightmap.ts` loads the terrain. Use `sampleHeight(hm, x, z)` for ground height.
- `src/world/layout.ts` holds hand-placed buildings, roads, ponds and fields.
- `src/debug/testHooks.tsx` holds the test hooks (below).
- `src/vehicles/` holds the rideable vehicles: `sim.ts` (physics, no React, runs in Node), `specs.ts`
  (tuning and parking spots), `Vehicles.tsx` (models, chase camera, dashboard), `drivetrain.ts` +
  `vehicleAudio.ts` (gears, revs, engine and tyre sound), `VehicleEffects.tsx` (dust, mud, spray, smoke,
  tracks), `feel.ts` (landings, airtime, slides, splashes, crashes via src/games/fx.ts). Getting in and out is
  in `src/player/Player.tsx`. Run `npm run check:vehicles` after changing vehicle physics.

- `src/wildlife/` holds the wild animals (habitat grid, species table, brain, spawner, renderer). They
  have no physics bodies and must stay that way (Rapier is the biggest cost per frame). Run
  `npm run check:wildlife` after changing them; README "Wildlife" explains the parts.

- `src/net/` + `server/` are the shared farm (local multiplayer over the home Wi-Fi). Read
  `docs/multiplayer.md` first: each device owns what it controls, the room (`server/room.ts`)
  owns claims, seats, clock/weather and race lobbies. Run `npm run check:multiplayer` after
  changing them; `tests/e2e/multiplayer.spec.ts` drives two pages.

- `src/games/` is the shared mini-game layer. **Before building or changing a mini game, read
  `docs/mini-games.md`**: what every game gets (start card, controls strip, quit spot, bests) and the
  checklist each new game must meet.

Units and axes: metres; x = east, z = south (north is -z), y = up.
Game y = real elevation minus `hm.meta.baseHeight`.

## Do not

- Don't hand-edit generated files: `public/terrain/*`, `src/world/creeks.json`,
  `src/world/farm-boundary.json`. Change the script or its input in `data/` and re-run it.
- Don't move creeks or bluffs for convenience. They come from survey data and must stay accurate.
  Bluffs (terrain steeper than 28°) are natural barriers and the future climbing mini game.
- Don't call React `setState` inside `useFrame`. Mutate refs or the zustand store.
- Don't add paid services or API keys (Meshy, Tripo and similar). Ivan has asked for free tools only.

## Checking your work

Run the tests after any change that affects what the player sees or how things move:

```bash
npm run build          # type check + build
npm run test:e2e       # Playwright: behaviour tests + screenshots of fixed views
```

- Open the game with `?test` to turn on the hooks. The render loop then only moves when a
  test calls `window.advanceTime(ms)`, so runs repeat exactly.
- `window.render_game_to_text()` returns JSON: mode, camera position, height above ground,
  ground elevation, slope. Check behaviour with it rather than by reading pixels.
- New systems add their state with `registerGameState('player', () => ({ … }))` from
  `src/debug/testHooks.tsx`, then get a test in `tests/e2e/`.
- Screenshot tests compare fixed views (farmstead, creek, west bluff) with baselines in
  `tests/e2e/views.spec.ts-snapshots/`. If a change was meant to alter a view, look at the
  new screenshot first, then accept it with `npm run test:e2e:update`. Never accept a diff unseen.
- Baselines are per platform. The `-linux` ones come from the cloud; on a Mac, the first run
  makes `-darwin` ones.
- Don't screenshot live animation. Advance time to a fixed point first.

## Skills

`.claude/skills/` holds the R3F and three.js best-practice skills. Follow them when
writing scene, physics or performance code.
