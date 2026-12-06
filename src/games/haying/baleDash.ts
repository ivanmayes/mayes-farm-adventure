/**
 * Bale Dash: the first haying game (pitch: haying thread, 2026-12-05). Take the tractor from the
 * machine shed, back the hay spear into each round bale on the north hay field, lift it, and
 * carry it to the new row by the hay shed. Against the clock, best time kept per level.
 *
 *   Helper  3 bales near the gate, spear any way in, bales drop into the row by themselves, speed capped
 *   Farmer  5 bales, line the spear up with the bale, Q / pad B to drop
 *   Pro     7 bales (two out on the west point), tight lining up, bales must lie along the row,
 *           and over 25 km/h with a bale up it shakes off
 *
 * The bales lie in the field all the time (they are the field's bales, so layout.ts scatters none
 * there); a run puts its level's bales back where they started. HayingView.tsx gives them colliders
 * and draws the markers; this file is the rules and runs in Node for tools/check-haying.ts.
 */
import * as THREE from 'three'
import type { Heightmap } from '../../terrain/heightmap'
import { sampleHeight } from '../../terrain/heightmap'
import { activeRun, cancelActivity, finishActivity, registerActivity, setStatus, shout, type ActivitySpec, type Difficulty, type GameControl, type Run } from '../activities'
import { clearProps, setProps, type Prop } from '../props'
import { playerRequests } from '../playerApi'
import { driveHelp, garage } from '../../vehicles/garage'
import type { DriveControls, VehicleSim } from '../../vehicles/sim'
import { frameInput } from '../../controls/frameInput'
import { sfx } from '../../audio/sfx'
import { fx } from '../fx'
import { BALES, BALE_R, CARRY, RING, RULES, SLOTS, SPEAR_TIP, TRACTOR_START, axisOff, rotAlong, type HayLevel } from './spots'

const LEVEL_KEY = 'farm-adventure:haying:level'
const storage = () => (typeof localStorage !== 'undefined' ? localStorage : null)
let level: HayLevel = (() => {
  const v = storage()?.getItem(LEVEL_KEY)
  return v === 'farmer' || v === 'pro' ? v : 'helper'
})()

/** Helper / Farmer / Pro for every haying game: bests are kept per level. */
export const HAY_DIFFICULTY: Difficulty = {
  label: 'Who is haying',
  levels: [{ id: 'helper', name: 'Helper' }, { id: 'farmer', name: 'Farmer' }, { id: 'pro', name: 'Pro' }],
  current: () => level,
  set: (id) => {
    level = id as HayLevel
    storage()?.setItem(LEVEL_KEY, level)
  },
}

export interface HayBale {
  /** Index into BALES (where it starts). */
  i: number
  x: number
  z: number
  rot: number
  /** Riding on the spear. */
  carried: boolean
  /** In the row: which slot. */
  slot: number | null
  /** Not in this run (Helper and Farmer leave the far ones out). */
  out: boolean
}

/** Everything HayingView and the tests need to see. */
export const hay = {
  bales: BALES.map((b, i): HayBale => ({ i, x: b.x, z: b.z, rot: b.rot, carried: false, slot: null, out: false })),
  /** Bumped when a bale is picked up, dropped or reset, so the view rebuilds colliders. */
  version: 0,
  running: false,
  level: 'helper' as HayLevel,
  stacked: 0,
  /** The bale the spear is lined up on (for the glow), or null. */
  target: null as number | null,
  /** The slot the next bale goes in, or null when the row is full. */
  nextSlot: 0 as number | null,
  sim: null as VehicleSim | null,
  /** Where the tractor was before the run; it goes home once you leave it after the run. */
  home: null as { sim: VehicleSim; x: number; z: number; heading: number } | null,
  returning: null as { sim: VehicleSim; x: number; z: number; heading: number } | null,
  /** Test hook: press "drop" this frame without the keyboard. */
  testDrop: false,
}

const props: Prop[] = []
function syncProps(hm: Heightmap) {
  props.length = 0
  for (const b of hay.bales) {
    const carriedY = b.carried && hay.sim ? hay.sim.toWorld(CARRY, tmp).y - BALE_R : null
    props.push({ kind: 'bale', x: b.x, y: carriedY ?? sampleHeight(hm, b.x, b.z) - 0.04, z: b.z, rot: b.rot, hidden: b.out })
  }
}
const tmp = new THREE.Vector3()

/** Puts every bale back in the field (the run's level decides which are out). */
function resetBales(hm: Heightmap, lv: HayLevel | null) {
  const n = lv ? RULES[lv].bales : BALES.length
  for (const b of hay.bales) {
    const s = BALES[b.i]
    Object.assign(b, { x: s.x, z: s.z, rot: s.rot, carried: false, slot: null, out: b.i >= n })
  }
  hay.stacked = 0
  hay.nextSlot = 0
  hay.target = null
  hay.version++
  syncProps(hm)
  setProps('bale-dash', props)
}

/** The tractor in the garage (the farm's Kubota with the hay spear). */
export const findTractor = () => garage.sims.find((s) => s.spec.kind === 'tractor') ?? null

const CONTROLS: GameControl[] = [
  { key: 'W / S', pad: 'RT / LT', label: 'gas / reverse' },
  { key: 'A / D', pad: 'Left stick', label: 'steer' },
  { key: 'S (back up)', pad: 'LT', label: 'spear a bale' },
  { key: 'Q', pad: 'B', label: 'drop bale' },
]

/** One step of the rules, given the tractor's pose. Exported for the headless check. */
export function tickBaleDash(hm: Heightmap, sim: VehicleSim, drop: boolean) {
  const rules = RULES[hay.level]
  const tip = sim.toWorld(SPEAR_TIP, new THREE.Vector3())
  const heading = sim.heading
  const carried = hay.bales.find((b) => b.carried)
  hay.target = null
  if (!carried) {
    // Pick up: the spear's point inside a bale, lined up well enough, not going fast.
    let best: HayBale | null = null, bestD = Infinity
    for (const b of hay.bales) {
      if (b.out || b.slot !== null) continue
      const d = Math.hypot(b.x - tip.x, b.z - tip.z)
      if (d > 9 || axisOff(b.rot, heading) > rules.aim) continue
      if (d < bestD) { best = b; bestD = d }
    }
    if (best) {
      hay.target = best.i
      if (bestD < rules.reach && Math.abs(sim.speed) < 2.5) {
        best.carried = true
        hay.version++
        sfx.thunk(0.8)
        fx.puff(best.x, sampleHeight(hm, best.x, best.z) + 0.5, best.z, 1)
        shout(hay.level === 'helper' ? 'Got it! Take it to the row' : 'Speared!')
      }
    }
  } else {
    const c = sim.toWorld(CARRY, tmp)
    carried.x = c.x
    carried.z = c.z
    carried.rot = rotAlong(heading)
    const slot = hay.nextSlot === null ? null : SLOTS[hay.nextSlot]
    const toSlot = slot ? Math.hypot(slot.x - c.x, slot.z - c.z) : Infinity
    const lined = slot ? axisOff(slot.rot, heading) <= rules.rowAim : false
    const shaken = rules.shakeOff !== null && Math.abs(sim.speed) > rules.shakeOff
    if (slot && toSlot < rules.snap && lined && (drop || (rules.autoDrop && Math.abs(sim.speed) < 1.5))) {
      Object.assign(carried, { x: slot.x, z: slot.z, rot: slot.rot, carried: false, slot: hay.nextSlot })
      hay.stacked++
      hay.nextSlot = hay.nextSlot! + 1 < SLOTS.length ? hay.nextSlot! + 1 : null
      hay.version++
      sfx.ding(0.7)
      fx.puff(slot.x, sampleHeight(hm, slot.x, slot.z) + 0.4, slot.z, 1.2)
    } else if (shaken || (drop && rules.dropAnywhere)) {
      // Let go out in the field: it drops behind the spear, and you back in for it again.
      carried.carried = false
      hay.version++
      sfx.thunk(0.5)
      fx.puff(carried.x, sampleHeight(hm, carried.x, carried.z) + 0.4, carried.z, 1)
      shout(shaken ? 'Too fast! It shook off' : slot && toSlot < rules.snap && !lined ? 'Line it up with the row' : 'Dropped it')
    } else if (drop) {
      shout(slot && toSlot < rules.snap * 2 ? 'Closer to the row' : 'Bring it to the row first')
    }
  }
  syncProps(hm)
}

export function registerBaleDash(hm: Heightmap): () => void {
  resetBales(hm, null)
  const spec: ActivitySpec = {
    id: 'bale-dash',
    name: 'Bale Dash',
    blurb: 'Spear the round bales and stack them by the hay shed.',
    place: 'haying',
    start: RING,
    leaveRadius: 270,
    scoring: 'time',
    duration: 900,
    countdown: 3,
    difficulty: HAY_DIFFICULTY,
    goal: 'Carry every bale in the hay field to the row by the hay shed.',
    rules: [
      'The spear is on the back: reverse into a bale to pick it up.',
      'Drive it up the spur and back it into the glowing spot in the row.',
      'Farmer and Pro: line the spear up with the bale, and press drop at the row.',
      'Pro: over 25 km/h with a bale up and it shakes off.',
    ],
    controls: CONTROLS,
    onStart: (run) => {
      const lv = (run.level ?? 'helper') as HayLevel
      hay.level = lv
      resetBales(hm, lv)
      const sim = findTractor()
      hay.sim = sim
      hay.running = true
      hay.returning = null
      if (sim) {
        hay.home = { sim, x: sim.pos.x, z: sim.pos.z, heading: sim.heading }
        sim.place(TRACTOR_START.x, TRACTOR_START.z, TRACTOR_START.heading)
        if (garage.driving !== sim) playerRequests.enter = sim
      }
      driveHelp.fn = (v: VehicleSim, c: DriveControls): DriveControls => {
        const r = activeRun()
        if (v !== hay.sim || !r) return c
        // Hold still for the countdown.
        if (r.phase === 'countdown') return { throttle: 0, brake: 0, steer: c.steer, handbrake: true }
        const cap = RULES[hay.level].speedCap
        if (cap !== null && Math.abs(v.speed) > cap) return { ...c, throttle: v.speed > 0 ? 0 : c.throttle, brake: v.speed < 0 ? 0 : c.brake }
        return c
      }
      setStatus(`Bales 0 / ${RULES[lv].bales}`)
    },
    onTick: (run: Run) => {
      const sim = hay.sim
      if (!sim) return
      const drop = frameInput.actions.has('seatDrop') || hay.testDrop
      hay.testDrop = false
      if (garage.driving !== sim) {
        setStatus('Get back in the tractor (E)')
        return
      }
      tickBaleDash(hm, sim, drop)
      const n = RULES[hay.level].bales
      if (hay.stacked >= n) {
        shout('All stacked!')
        sfx.fanfare()
        finishActivity()
        return
      }
      const carrying = hay.bales.some((b) => b.carried)
      setStatus(`Bales ${hay.stacked} / ${n}` + (carrying ? ' · to the row' : ''))
      void run
    },
    resultNote: (run, result) => {
      if (!result.completed) return ''
      const per = run.elapsed / RULES[hay.level].bales
      return `${per.toFixed(0)} s a bale`
    },
    onEnd: () => {
      hay.running = false
      hay.target = null
      driveHelp.fn = null
      if (hay.home) hay.returning = hay.home
      hay.home = null
      // A bale left on the spear goes back to the field when the run ends.
      for (const b of hay.bales) if (b.carried) { b.carried = false }
      hay.version++
      syncProps(hm)
    },
  }
  const off = registerActivity(spec)
  return () => {
    off()
    if (hay.running) cancelActivity()
    clearProps('bale-dash')
  }
}

/**
 * Once a frame (HayingView): after a run, as soon as you're out of the tractor it's back at its
 * parking spot by the house, and the bales go back to the field for the next run.
 */
export function tickHayReturn(hm: Heightmap) {
  const r = hay.returning
  if (!r || garage.driving === r.sim) return
  hay.returning = null
  fx.puff(r.sim.pos.x, r.sim.pos.y + 0.4, r.sim.pos.z, 2)
  r.sim.place(r.x, r.z, r.heading)
  resetBales(hm, null)
}
