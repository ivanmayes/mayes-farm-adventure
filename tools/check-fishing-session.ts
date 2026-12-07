/**
 * The fishing line on the real house pond (part of npm run check:fishing):
 * casting, bites, hooking, the fight, the journal, the rack, the mode sign and
 * the derby. Called from check-fishing.ts once the terrain and colliders exist.
 */
import type RAPIER from '@dimforge/rapier3d-compat'
import type * as THREE_NS from 'three'
import type { Heightmap } from '../src/terrain/heightmap.ts'

interface Ctx {
  R: typeof RAPIER
  world: RAPIER.World
  hm: Heightmap
  check: (ok: boolean, what: string) => void
  rng: (seed?: number) => () => number
  THREE: typeof THREE_NS
}

export async function checkSession({ R, world, hm, check, rng }: Ctx) {
  const { sampleHeight } = await import('../src/terrain/heightmap.ts')
  const { getWater } = await import('../src/world/water.ts')
  const { initProjectiles, tickProjectiles } = await import('../src/games/projectiles.ts')
  const { tickActivities, activityState, quitActivity, openBriefing, confirmBriefing, bestFor } = await import('../src/games/activities.ts')
  const { nearestInteractable } = await import('../src/games/interact.ts')
  const { onGameEvent } = await import('../src/games/events.ts')
  const { heldTool } = await import('../src/games/aim.ts')
  const { playerRequests } = await import('../src/games/playerApi.ts')
  const { frameInput } = await import('../src/controls/frameInput.ts')
  const { DOCK, ROD_RACK, MODE_SIGN, DERBY_START, POND_SPOTS, addDockCollider, dockTop } = await import('../src/world/fishingSpot.ts')
  const { registerFishing, DERBY_ID, DERBY_SECONDS } = await import('../src/games/fishing/derby.ts')
  const f = await import('../src/games/fishing/fishing.ts')
  const { juiceState } = await import('../src/games/fx.ts')
  const { useActivityHud } = await import('../src/games/activities.ts')
  const { streak } = await import('../src/games/fishing/feel.ts')
  const jc = juiceState.count
  const { MODES } = await import('../src/games/fishing/species.ts')

  const dock = addDockCollider(R, world, hm)
  world.step()
  initProjectiles(R, world, hm)
  registerFishing(hm)
  f.fishing.rng = rng(11)
  f.setFishingMode('normal')

  // ---- The spot ----
  const pond = getWater().ponds.find((p) => p.id === 'house-pond')!
  const top = dockTop(hm)
  check(top > pond.level + 0.1 && top < pond.level + 0.5, `dock deck ${(top - pond.level).toFixed(2)} m above the water`)
  check(Math.abs(top - sampleHeight(hm, DOCK.x0, DOCK.z)) < 0.25, 'dock starts level with the bank')
  check(f.depthAt(DOCK.x1 + 1, DOCK.z) > 1, `water off the dock end is deep enough (${f.depthAt(DOCK.x1 + 1, DOCK.z).toFixed(2)} m)`)
  for (const [name, p] of [['rack', ROD_RACK], ['sign', MODE_SIGN], ['derby ring', DERBY_START]] as const) {
    check(f.depthAt(p.x, p.z) === 0 && getWater().ponds.every((q) => q.id !== 'house-pond' || sampleHeight(hm, p.x, p.z) > q.level), `${name} is on dry land`)
  }
  const ray = world.castRay(new R.Ray({ x: DOCK.x1 - 1, y: top + 2, z: DOCK.z }, { x: 0, y: -1, z: 0 }), 5, true)
  check(!!ray && ray.collider.handle === dock.handle && Math.abs(top + 2 - ray.timeOfImpact - top) < 0.01, 'you can stand on the dock end (a ray down hits the deck)')

  // ---- Driving the line ----
  const at = { x: DOCK.x1 - 0.6, z: DOCK.z }
  f.fishing.at = { ...at }
  const none = { hook: false, reel: false, reelIn: false }
  const dt = 1 / 60
  const frame = (input = none) => {
    tickActivities(dt, at)
    tickProjectiles(dt)
    f.tickFishing(dt, at, input)
  }
  const run = (secs: number, input = none, until?: () => boolean) => {
    for (let t = 0; t < secs; t += dt) { frame(input); if (until?.()) return t }
    return secs
  }
  const s = f.fishing.session
  const castTo = (x: number, z: number) => f.castAt(x, z, { x: at.x, y: top + 1.5, z: at.z })
  let catches: { species: string; length: number; newBest: boolean }[] = []
  onGameEvent('fishing:catch', (e) => catches.push(e))

  // Take the rod at the rack.
  const rack = nearestInteractable(ROD_RACK.x + 0.3, ROD_RACK.z)
  check(rack?.label === 'take a fishing rod', `rack prompt: "${rack?.label}"`)
  rack!.item.use()
  check(f.rodHeld() && heldTool()?.id === 'rod', 'E at the rack: the rod is in your hand')
  check(nearestInteractable(ROD_RACK.x, ROD_RACK.z)?.label === 'put the rod back', 'the rack now offers to take it back')

  // Cast onto the pond off the dock.
  castTo(-293, -627)
  check(s.state === 'flying', 'casting: the bobber is in the air')
  run(3, none, () => s.state !== 'flying')
  check(s.state === 'floating', `the bobber lands on the pond and floats (${s.state})`)
  check(s.depth > 1.5, `depth under the bobber ${s.depth.toFixed(2)} m`)
  check(playerRequests.freeze > 0, 'line out: the player is held still')
  frameInput.actions.add('toggleFly'); frameInput.actions.add('doubleTap')
  frame()
  check(!frameInput.actions.has('toggleFly') && !frameInput.actions.has('doubleTap'), 'a double Space while fishing never takes off')
  check(playerRequests.face !== null && Math.abs(playerRequests.face - Math.PI / 2) < 0.2, 'the player turns to face the bobber (east)')

  // Wait for a bite with no buttons: Normal bites inside 2-6 s, then the bait is stolen.
  const waited = run(10, none, () => s.state === 'bite')
  check(s.state === 'bite' && waited >= MODES.normal.wait[0] - 0.6 && waited <= MODES.normal.wait[1], `a bite comes ${waited.toFixed(1)} s after landing`)
  run(1, none, () => s.state !== 'bite')
  check(s.state === 'idle' && f.useFishingHud.getState().message === 'It stole the bait', `no hook in time: "${f.useFishingHud.getState().message}"`)

  // Strike during a nibble on Normal: it gets scared.
  castTo(-293, -627)
  run(3, none, () => s.state !== 'flying')
  s.nibbles = [s.t + 0.1]
  s.biteAt = s.t + 3
  run(0.2)
  run(0.05, { ...none, hook: true })
  check(s.state === 'idle' && f.useFishingHud.getState().message === 'It got scared', 'striking at a nibble on Normal scares the fish')

  // Hook on the dunk and fight it in, easing off near the red.
  const before = { ...jc }
  castTo(-287, -627)
  run(3, none, () => s.state !== 'flying')
  check(jc.ring > before.ring && jc.praise > before.praise, `a long cast lands with a splash ring and a "Nice cast!" callout`)
  s.forceBite()
  run(0.1)
  check(jc.fov > before.fov && jc.shake > before.shake, 'the bite punches the camera in')
  check(s.state === 'bite', 'test bite')
  frame({ ...none, hook: true })
  check(s.state === 'fight', 'Space on the dunk hooks it')
  let reeling = true
  for (let t = 0; t < 60 && s.state === 'fight'; t += dt) {
    const tn = s.fight!.tension
    reeling = reeling ? tn < 0.85 : tn < 0.6
    frame({ ...none, reel: reeling })
  }
  check(s.state === 'landed', `reeled in and landed: ${catches[0]?.species} ${catches[0]?.length} in`)
  check(jc.spark > before.spark + 10, `reeling throws spray off the line (${jc.spark - before.spark} drops)`)
  const atCatch = { ...jc }
  check(catches.length === 1 && catches[0].newBest, 'the catch event fires, first one is a new best')
  const j = f.useFishingHud.getState().journal
  check(j[catches[0].species]?.count === 1, 'the journal logs it')
  check(JSON.parse(localStorage.getItem('farm-adventure:fishing:journal@normal')!)[catches[0].species].count === 1, '...and keeps it in the browser')
  check(f.fishing.held?.species.id === catches[0].species, 'the fish is held up')
  check(f.useFishingHud.getState().caught?.length === catches[0].length, 'the catch card shows its size')
  run(1)
  check(playerRequests.showcase !== null, 'the camera comes round to show it off')
  check(jc.flash > atCatch.flash && jc.spark > atCatch.spark && jc.praise > atCatch.praise && jc.ring > atCatch.ring, 'in your hands: a flash, sparkles, a gold ring and "New biggest!"')
  check(streak.n === 1, `the catch streak counts it (${streak.n})`)
  frame({ ...none, hook: true })
  check(s.state === 'landed', 'a button in the first moment does not put it away')
  run(0.6)
  frame({ ...none, hook: true })
  frame()
  check(s.state === 'idle' && f.useFishingHud.getState().caught === null, 'then Space / A puts it away and the card goes')
  check(!!f.fishing.release && f.fishing.release.species.id === catches[0].species, 'putting it away lets it go back in the pond')
  run(f.RELEASE_TIME + 0.1)
  check(f.fishing.release === null, '...and it splashes in')
  run(6, none, () => s.state === 'idle')
  check(s.state === 'idle' && heldTool()?.id === 'rod', 'after showing it, the rod is ready to cast again')
  frame()
  check(f.fishing.held === null, '...and the fish is put back')

  // A fish that runs while you hold the reel on Pro snaps the line; Q / B mid-fight lets it go.
  f.setFishingMode('pro')
  f.fishing.rng = rng(5)
  let snapped = false
  for (let i = 0; i < 12 && !snapped; i++) {
    castTo(-293, -627)
    run(3, none, () => s.state !== 'flying')
    s.forceBite(); run(0.05)
    frame({ ...none, hook: true })
    run(40, { ...none, reel: true }, () => s.state !== 'fight')
    snapped = f.useFishingHud.getState().message === 'The line snapped'
    run(6, none, () => s.state === 'idle')
  }
  check(snapped, 'Pro, reel held flat out: a big fish snaps the line')
  castTo(-293, -627)
  run(3, none, () => s.state !== 'flying')
  s.forceBite(); run(0.05)
  frame({ ...none, hook: true })
  frame({ ...none, reelIn: true })
  check(s.state === 'idle' && f.useFishingHud.getState().message === 'It got away', 'Q / B mid-fight: "It got away"')
  f.setFishingMode('normal')

  // Respawning or fast travel with the line out ends it (the player isn't left frozen).
  castTo(-293, -627)
  run(3, none, () => s.state !== 'flying')
  const away = { x: at.x - 50, z: at.z }
  f.tickFishing(dt, away, none)
  check(s.state === 'idle', 'moved far from where you cast: the line comes in')
  f.tickFishing(dt, at, none)

  // Reel in early.
  castTo(-293, -627)
  run(3, none, () => s.state !== 'flying')
  check(s.state === 'floating', 'cast out again')
  frame({ ...none, reelIn: true })
  check(s.state === 'idle', 'Q / B reels in early')

  // Misses.
  castTo(-318, -640)
  run(3, none, () => s.state !== 'flying')
  check(s.state === 'idle' && f.useFishingHud.getState().message === 'Missed the water', 'cast onto the grass: "Missed the water"')
  const creek = getWater().creeks.flatMap((c) => c.points.map((p, i) => ({ x: p[0], z: p[1], hw: c.halfWidths[i] }))).filter((p) => p.hw > 2 && Math.hypot(p.x - at.x, p.z - at.z) > 40)[0]
  if (creek) {
    const o = { x: creek.x, y: sampleHeight(hm, creek.x, creek.z) + 3, z: creek.z }
    const bank = { x: creek.x - 2, z: creek.z }
    f.fishing.at = { ...bank }
    f.castLine(o, { x: 0, y: -2, z: 0 })
    for (let t = 0; t < 3 && s.state === 'flying'; t += dt) { tickProjectiles(dt); f.tickFishing(dt, bank, none) }
    f.fishing.at = { ...at }
    check(s.state === 'idle' && f.useFishingHud.getState().message === 'Cast into a pond', 'cast into the creek: "Cast into a pond"')
  } else check(false, 'found a creek to test')

  // Helper hooks for you.
  f.setFishingMode('helper')
  castTo(-293, -627)
  run(3, none, () => s.state !== 'flying')
  const helperWait = run(5, none, () => s.state === 'bite')
  check(helperWait >= 1 && helperWait <= 3.1, `Helper bites within 1.5-3 s (${helperWait.toFixed(1)} s)`)
  run(0.5)
  check(s.state === 'fight', 'Helper hooks by itself')
  run(40, { ...none, reel: true }, () => s.state !== 'fight')
  check(s.state === 'landed', 'Helper: holding reel the whole time lands it')
  run(6, none, () => s.state === 'idle')

  // Mode sign.
  const sign = nearestInteractable(MODE_SIGN.x, MODE_SIGN.z)
  check(sign?.label === 'fishing: Helper (change)', `sign prompt "${sign?.label}"`)
  sign!.item.use()
  check(f.fishingMode() === 'normal' && localStorage.getItem('farm-adventure:fishing:mode') === 'normal', 'E at the sign: Helper -> Normal, saved')
  sign!.item.use()
  check(f.fishingMode() === 'pro', 'Normal -> Pro')
  sign!.item.use()
  check(f.fishingMode() === 'helper', 'Pro -> Helper')

  // Put the rod back.
  nearestInteractable(ROD_RACK.x, ROD_RACK.z)!.item.use()
  check(!f.rodHeld() && heldTool() === null, 'E at the rack again puts the rod back')

  // ---- Derby ----
  const ring = nearestInteractable(DERBY_START.x, DERBY_START.z)
  check(!!ring && ring.label.startsWith('start Pond derby'), `derby ring prompt "${ring?.label}"`)
  openBriefing(DERBY_ID)
  confirmBriefing()
  check(!f.rodHeld(), 'no rod during the derby countdown')
  run(3.2)
  check(activityState().running?.phase === 'running', 'derby: countdown, then go')
  check(f.rodHeld(), 'the derby hands you the rod at Go')
  const wantMission = f.fishingMode() === 'helper' ? 'Catch 3 fish' : 'Catch 2 bass'
  check(useActivityHud.getState().mission?.text === wantMission && useActivityHud.getState().mission?.done === 0, `the derby shows its mission chip (${useActivityHud.getState().mission?.text})`)
  catches = []
  castTo(-293, -627)
  run(3, none, () => s.state !== 'flying')
  s.forceBite()
  run(0.6, { ...none, reel: true }, () => s.state === 'fight')
  run(40, { ...none, reel: true }, () => s.state !== 'fight')
  const scored = activityState().running?.score ?? -1
  check(catches.length === 1 && scored === (['boot', 'turtle'].includes(catches[0].species) ? 0 : Math.round(catches[0].length)), `a ${catches[0]?.species} of ${catches[0]?.length} in scores ${scored}`)
  const counts = f.fishingMode() === 'helper' ? !['boot', 'turtle'].includes(catches[0]?.species) : catches[0]?.species === 'bass'
  check(useActivityHud.getState().mission?.done === (counts ? 1 : 0), `the mission chip counts the ${catches[0]?.species} (${useActivityHud.getState().mission?.done})`)
  quitActivity()
  check(useActivityHud.getState().mission === null, 'quitting clears the mission chip')
  check(!f.rodHeld() && bestFor(DERBY_ID) === null, 'quitting takes the rod back and saves no best')
  openBriefing(DERBY_ID); confirmBriefing()
  run(3.2)
  catches = []
  castTo(-293, -627)
  run(3, none, () => s.state !== 'flying')
  s.forceBite()
  run(0.6, { ...none, reel: true }, () => s.state === 'fight')
  run(40, { ...none, reel: true }, () => s.state !== 'fight')
  const second = activityState().running?.score ?? -1
  run(180, none, () => !activityState().running)
  check(!activityState().running && activityState().lastResult?.completed === true, 'the derby ends after 3 minutes')
  check(bestFor(DERBY_ID) === second, `the derby best is saved (${bestFor(DERBY_ID)} in, ${catches.length} catches, state ${s.state})`)
  check(localStorage.getItem(`farm-adventure:best:${DERBY_ID}@${f.fishingMode()}`) !== null && localStorage.getItem(`farm-adventure:best:${DERBY_ID}@pro`) === null, `the derby best is kept per mode (${f.fishingMode()})`)
  check(!f.rodHeld(), 'the derby takes its rod back at the end')

  // Overtime: a fish hooked as the clock runs out still counts.
  openBriefing(DERBY_ID); confirmBriefing()
  run(3.2)
  run(DERBY_SECONDS - 3)
  castTo(-293, -627)
  run(3, none, () => s.state !== 'flying')
  s.forceBite()
  run(0.6, { ...none, reel: true }, () => s.state === 'fight')
  run(3)
  check(!!activityState().running && s.state === 'fight', `the clock waits while a fish is on the line (elapsed ${activityState().running?.elapsed})`)
  catches = []
  run(60, { ...none, reel: true }, () => !activityState().running)
  const last = catches[0]
  check(!activityState().running && !!last && activityState().lastResult?.value === (['boot', 'turtle'].includes(last.species) ? 0 : Math.round(last.length)), `landed in overtime and scored (${last?.species} ${last?.length} in -> ${activityState().lastResult?.value})`)

  // ---- Every pond: its rack, its sign, and a fish from its bank ----
  f.setFishingMode('helper')
  {
    // A bass jumps when it runs.
    const { speciesById } = await import('../src/games/fishing/species.ts')
    f.fishing.rng = rng(21)
    if (!f.rodHeld()) f.takeRod()
    let jumped = false
    for (let i = 0; i < 4 && !jumped; i++) {
      at.x = DOCK.x1 - 0.6; at.z = DOCK.z
      f.fishing.at = { ...at }
      castTo(-293, -627)
      run(3, none, () => s.state !== 'flying')
      s.forceBite({ species: speciesById('bass'), length: 18 })
      run(0.6, { ...none, reel: true }, () => s.state === 'fight')
      run(40, { ...none, reel: true }, () => { if (f.fishing.jump >= 0) jumped = true; return s.state !== 'fight' })
      run(6, none, () => s.state === 'idle')
    }
    check(jumped, 'a hooked bass jumps out of the water')
    f.putRodBack()
  }
  for (const spot of POND_SPOTS) {
    const pond = getWater().ponds.find((p) => p.id === spot.pond)
    if (!pond) { check(false, `${spot.pond}: no such pond`); continue }
    for (const [name, p] of [['rack', spot.rack], ['sign', spot.sign]] as const) {
      const h = sampleHeight(hm, p.x, p.z) - pond.level
      check(f.depthAt(p.x, p.z) === 0 && h > 0.1 && h < 3, `${spot.name}: ${name} on the dry bank (${h.toFixed(2)} m above the water)`)
    }
    const r = nearestInteractable(spot.rack.x, spot.rack.z)
    check(r?.label === 'take a fishing rod', `${spot.name}: rack offers a rod ("${r?.label}")`)
    r!.item.use()
    check(f.rodHeld() && f.fishing.rackFrom === spot.pond, `${spot.name}: rod in hand`)
    check(nearestInteractable(spot.sign.x, spot.sign.z)?.label.startsWith('fishing: '), `${spot.name}: mode sign`)
    const dx = pond.center[0] - spot.rack.x, dz = pond.center[1] - spot.rack.z, d = Math.hypot(dx, dz)
    at.x = spot.rack.x + (dx / d) * 1.5; at.z = spot.rack.z + (dz / d) * 1.5
    f.fishing.at = { ...at }
    const tx = spot.rack.x + (dx / d) * Math.min(d, 12), tz = spot.rack.z + (dz / d) * Math.min(d, 12)
    f.castAt(tx, tz, { x: at.x, y: sampleHeight(hm, at.x, at.z) + 1.5, z: at.z })
    run(3, none, () => s.state !== 'flying')
    check(s.state === 'floating', `${spot.name}: the bobber floats (${s.state}, ${s.depth.toFixed(2)} m deep)`)
    s.forceBite()
    catches = []
    run(0.6, { ...none, reel: true }, () => s.state === 'fight')
    run(60, { ...none, reel: true }, () => s.state !== 'fight')
    check(s.state === 'landed' && catches.length === 1, `${spot.name}: landed a ${catches[0]?.species} of ${catches[0]?.length} in`)
    run(0.1)
    nearestInteractable(spot.rack.x, spot.rack.z)!.item.use()
    check(!f.rodHeld(), `${spot.name}: rod back on the rack`)
  }
}
