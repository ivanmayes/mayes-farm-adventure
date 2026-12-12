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
import { activeRun, cancelActivity, dismissResult, finishActivity, registerActivity, setMeter, setMission, setStatus, shout, startActivity, getInKey, type ActivitySpec, type Difficulty, type GameControl, type Run } from '../activities'
import { clearProps, setProps, type Prop } from '../props'
import { playerRequests } from '../playerApi'
import { driveHelp, garage } from '../../vehicles/garage'
import type { DriveControls, VehicleSim } from '../../vehicles/sim'
import { frameInput } from '../../controls/frameInput'
import { sfx } from '../../audio/sfx'
import { fx, juice, pitchLadder } from '../fx'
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
  /** Just let go and still touching the tractor: no collider yet, or it would fling the tractor. */
  ghost: boolean
}

/** Everything HayingView and the tests need to see. */
export const hay = {
  bales: BALES.map((b, i): HayBale => ({ i, x: b.x, z: b.z, rot: b.rot, carried: false, slot: null, out: false, ghost: false })),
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
  /** Stacks in a row inside the combo window, and when the last one landed (run seconds). */
  combo: 0,
  lastStackAt: -Infinity,
  /** Seconds taken off the clock by combos this run. */
  bonus: 0,
  perfects: 0,
  /** A bale that landed crooked rocks for a moment. */
  wobble: null as { i: number; t: number } | null,
  /** The last run ended and its card is up: Enter / pad A plays again. */
  canRestart: false,
}

/** Hay colours for chaff and loose bits. */
const HAY = '#e2c873'
const HAY_DARK = '#b8964a'
/** Seconds between stacks that keep a combo going, per level. */
const COMBO_WINDOW: Record<HayLevel, number> = { helper: 60, farmer: 45, pro: 35 }
/** A stack this close to the spot, this square to the row, is perfect. */
const PERFECT: Record<HayLevel, { dist: number; deg: number }> = { helper: { dist: 2.5, deg: 20 }, farmer: { dist: 1, deg: 8 }, pro: { dist: 0.6, deg: 6 } }
let ladder = pitchLadder(7)

const props: Prop[] = []
function syncProps(hm: Heightmap) {
  props.length = 0
  for (const b of hay.bales) {
    const carriedY = b.carried && hay.sim ? hay.sim.toWorld(CARRY, tmp).y - BALE_R : null
    const w = hay.wobble && hay.wobble.i === b.i ? hay.wobble.t : 0
    const rock = w > 0 ? Math.sin(w * 28) * 0.12 * w : 0
    props.push({ kind: 'bale', x: b.x, y: carriedY ?? sampleHeight(hm, b.x, b.z) - 0.04, z: b.z, rot: b.rot + rock, hidden: b.out })
  }
}
const tmp = new THREE.Vector3()

/** Puts every bale back in the field (the run's level decides which are out). */
function resetBales(hm: Heightmap, lv: HayLevel | null) {
  const n = lv ? RULES[lv].bales : BALES.length
  for (const b of hay.bales) {
    const s = BALES[b.i]
    Object.assign(b, { x: s.x, z: s.z, rot: s.rot, carried: false, slot: null, out: b.i >= n, ghost: false })
  }
  hay.stacked = 0
  hay.nextSlot = 0
  hay.combo = 0
  hay.lastStackAt = -Infinity
  hay.bonus = 0
  hay.perfects = 0
  hay.wobble = null
  ladder = pitchLadder(7)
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

/** A let-go bale gets its collider once the tractor (spear tip to front bumper) is clear of it. */
const segA = new THREE.Vector3(), segB = new THREE.Vector3()
function solidify(sim: VehicleSim) {
  sim.toWorld(SPEAR_TIP, segA)
  sim.toWorld([0, 0.9, 2.4], segB)
  const dx = segB.x - segA.x, dz = segB.z - segA.z, len2 = dx * dx + dz * dz
  for (const b of hay.bales) {
    if (!b.ghost) continue
    const t = Math.max(0, Math.min(1, ((b.x - segA.x) * dx + (b.z - segA.z) * dz) / len2))
    const d = Math.hypot(b.x - (segA.x + dx * t), b.z - (segA.z + dz * t))
    if (d > BALE_R + 1.6) { b.ghost = false; hay.version++ }
  }
}

/** Free play (no run on): spear any bale any way in, drop it anywhere or in the row. */
const FREE = { ...RULES.helper, reach: 1.9, aim: 180, snap: 3.2, autoDrop: false, rowAim: 180, speedCap: null, shakeOff: null, dropAnywhere: true }
const rulesNow = () => (hay.running ? RULES[hay.level] : FREE)

/**
 * The bale is right behind the tractor, between the fenders' reach and the spear's tip: backing
 * into it a little off-centre stops you on a fender with the tip just past the bale, which still
 * counts on Helper and Farmer.
 */
const o0 = new THREE.Vector3(), ox = new THREE.Vector3(), oz = new THREE.Vector3()
function inRearBox(sim: VehicleSim, b: HayBale, box: { side: number; maxSpeed: number } | null) {
  if (!box || Math.abs(sim.speed) > box.maxSpeed) return false
  sim.toWorld([0, 0, 0], o0)
  sim.toWorld([1, 0, 0], ox).sub(o0)
  sim.toWorld([0, 0, 1], oz).sub(o0)
  const dx = b.x - o0.x, dz = b.z - o0.z
  const lx = dx * ox.x + dz * ox.z, lz = dx * oz.x + dz * oz.z
  return lz < -1.2 && lz > SPEAR_TIP[2] - BALE_R - 0.4 && Math.abs(lx) < box.side
}

/** One step of the rules, given the tractor's pose. Exported for the headless check. */
export function tickBaleDash(hm: Heightmap, sim: VehicleSim, drop: boolean) {
  const rules = rulesNow()
  const tip = sim.toWorld(SPEAR_TIP, new THREE.Vector3())
  const heading = sim.heading
  const carried = hay.bales.find((b) => b.carried)
  hay.target = null
  solidify(sim)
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
      if ((bestD < rules.reach && Math.abs(sim.speed) < 2.5) || inRearBox(sim, best, rules.rearBox)) {
        best.carried = true
        hay.version++
        const gy = sampleHeight(hm, best.x, best.z)
        sfx.thunk(0.9)
        fx.puff(best.x, gy + 0.5, best.z, 1)
        juice.clods(best.x, gy + 0.9, best.z, 14, HAY, 2.2)
        juice.clods(best.x, gy + 0.5, best.z, 6, HAY_DARK, 1.4)
        juice.shake(0.06)
        juice.punchFov(2)
        shout(!hay.running ? 'Speared! Q / B drops it' : hay.level === 'helper' ? 'Got it! Take it to the row' : 'Speared!')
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
      const perfect = toSlot < PERFECT[hay.level].dist && axisOff(slot.rot, heading) < PERFECT[hay.level].deg
      Object.assign(carried, { x: slot.x, z: slot.z, rot: slot.rot, carried: false, slot: hay.nextSlot, ghost: true })
      hay.stacked++
      hay.nextSlot = hay.nextSlot! + 1 < SLOTS.length ? hay.nextSlot! + 1 : null
      hay.version++
      stackFeel(hm, carried, slot, perfect)
    } else if (shaken || (drop && rules.dropAnywhere)) {
      // Let go out in the field: it drops behind the spear, and you back in for it again.
      carried.carried = false
      carried.ghost = true
      hay.version++
      sfx.thunk(0.5)
      const gy = sampleHeight(hm, carried.x, carried.z)
      fx.puff(carried.x, gy + 0.4, carried.z, 1)
      juice.clods(carried.x, gy + 0.6, carried.z, 10, HAY, 1.6)
      juice.shake(0.03)
      hay.wobble = { i: carried.i, t: 0.6 }
      shout(shaken ? 'Too fast! It shook off' : slot && toSlot < rules.snap && !lined ? 'Line it up with the row' : 'Dropped it')
    } else if (drop) {
      shout(slot && toSlot < rules.snap * 2 ? 'Closer to the row' : 'Bring it to the row first')
    }
  }
  syncProps(hm)
}

/** A bale lands in the row: the chime climbs, combos take seconds off, a square one is perfect. */
function stackFeel(hm: Heightmap, b: HayBale, slot: { x: number; z: number }, perfect: boolean) {
  const run = activeRun()
  const now = run?.elapsed ?? 0
  const gy = sampleHeight(hm, slot.x, slot.z)
  hay.combo = now - hay.lastStackAt <= COMBO_WINDOW[hay.level] ? hay.combo + 1 : 1
  hay.lastStackAt = now
  sfx.chime(ladder.next(), perfect)
  fx.puff(slot.x, gy + 0.4, slot.z, 1.2)
  juice.shake(0.035)
  if (perfect) {
    hay.perfects++
    juice.ring(slot.x, gy + 0.05, slot.z, 1.8, '#ffd23f')
    juice.sparkles(slot.x, gy + 1.4, slot.z, 12, '#ffd23f', 2.2)
    juice.praise('Perfect stack!', 0.7)
  } else {
    // Crooked: it rocks a moment and sheds some hay.
    hay.wobble = { i: b.i, t: 0.6 }
    juice.clods(slot.x, gy + 1.2, slot.z, 10, HAY, 1.5)
    juice.ring(slot.x, gy + 0.05, slot.z, 1.2, '#fff3c4')
  }
  // Combo: each stack in a row inside the window takes a little off the clock.
  let sub = perfect ? 'Square in the row' : hay.level === 'helper' ? 'In the row!' : 'A bit crooked'
  if (hay.combo >= 2 && run) {
    const off = Math.min(6, 2 * (hay.combo - 1))
    run.elapsed = Math.max(0, run.elapsed - off)
    hay.bonus += off
    // The next stack's window counts from the clock as it now reads.
    hay.lastStackAt = run.elapsed
    sub = `${hay.combo} in a row · −${off} s`
    if (hay.combo >= 3) juice.praise(hay.combo >= 5 ? 'Hay machine!' : 'On a roll!', 0.5 + 0.1 * hay.combo)
  }
  juice.popup(slot.x, gy + 2.2, slot.z, hay.running ? `${hay.stacked} / ${RULES[hay.level].bales}` : 'Stacked!', sub, perfect ? '#ffd23f' : '#ffffff')
}

let chaffAcc = 0, dustAcc = 0, smokeAcc = 0, lastSpeed = 0
const loc = new THREE.Vector3()
/**
 * Tractor life, once a frame (HayingView): chaff off the bale you carry, exhaust puffs when
 * you get on the gas, dust off the tyres, the crooked-bale wobble, the combo meter and the
 * mission chip.
 */
export function tickHayFeel(hm: Heightmap, dt: number) {
  if (hay.wobble) {
    hay.wobble.t -= dt
    if (hay.wobble.t <= 0) hay.wobble = null
    syncProps(hm)
  }
  const sim = hay.sim
  const run = activeRun()
  if (!hay.running || !sim || !run || run.spec.id !== 'bale-dash') return
  const speed = Math.abs(sim.speed)
  const accel = dt > 0 ? (speed - lastSpeed) / dt : 0
  lastSpeed = speed
  if (garage.driving === sim && run.phase === 'running') {
    if (hay.bales.some((b) => b.carried)) {
      chaffAcc += dt * (2 + speed * 0.9)
      while (chaffAcc >= 1) {
        chaffAcc -= 1
        const c = sim.toWorld([(Math.random() - 0.5) * 1.2, CARRY[1] + 0.5, CARRY[2] - 0.3], loc)
        juice.clods(c.x, c.y, c.z, 1, Math.random() < 0.7 ? HAY : HAY_DARK, 0.5 + speed * 0.08)
      }
    }
    if (accel > 1) {
      smokeAcc += dt * 9
      while (smokeAcc >= 1) {
        smokeAcc -= 1
        const p = sim.toWorld([0.55, 2.6, 1.3], loc)
        juice.sparkles(p.x, p.y, p.z, 1, '#5b5752', 0.7)
      }
    }
    if (speed > 2.5 && sim.wheelsInContact > 0) {
      dustAcc += dt * Math.min(14, speed * 1.4)
      while (dustAcc >= 1) {
        dustAcc -= 1
        const side = Math.random() < 0.5 ? -1 : 1
        const p = sim.toWorld([side * 0.95, 0.15, -1.1], loc)
        juice.clods(p.x, p.y, p.z, 1, sim.surface === 'gravel' ? '#cfc7b6' : '#9c8664', 0.7)
      }
    }
  }
  const n = RULES[hay.level].bales
  setMission({ text: `Stack ${n} bales`, done: hay.stacked, total: n })
  const since = run.elapsed - hay.lastStackAt
  const win = COMBO_WINDOW[hay.level]
  if (hay.combo >= 1 && since < win && hay.stacked < n) {
    setMeter({ fill: 1 - since / win, label: hay.combo >= 2 ? `Combo x${hay.combo}` : 'Next one fast!', hot: hay.combo >= 2 })
  } else setMeter(null)
}

/**
 * Free play, once a frame (HayingView): with no game on, the tractor's spear still works on
 * the field's bales. Getting out drops a carried bale behind the tractor.
 */
export function tickHayFree(hm: Heightmap) {
  if (hay.running || activeRun() || hay.returning) return
  const tractor = findTractor()
  if (!tractor) return
  if (garage.driving === tractor) {
    hay.sim = tractor
    const drop = frameInput.actions.has('seatDrop') || hay.testDrop
    hay.testDrop = false
    tickBaleDash(hm, tractor, drop)
    return
  }
  hay.target = null
  const carried = hay.bales.find((b) => b.carried)
  if (carried) {
    carried.carried = false
    carried.ghost = false
    hay.version++
    syncProps(hm)
  }
}

/** One press plays again from the results card: Enter, or pad A. */
export function hayRestart() {
  if (!hay.canRestart || activeRun()) return false
  hay.canRestart = false
  dismissResult()
  startActivity('bale-dash')
  return true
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
    // E / pad Y on the results card goes again straight away (A / Enter too: HayingView).
    quickRetry: true,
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
      hay.canRestart = false
      setMission({ text: `Stack ${RULES[lv].bales} bales`, done: 0, total: RULES[lv].bales })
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
        setStatus(`Get back in the tractor (${getInKey()})`)
        return
      }
      tickBaleDash(hm, sim, drop)
      const n = RULES[hay.level].bales
      if (hay.stacked >= n) {
        shout('All stacked!')
        juice.praise('All stacked!', 1, '#ffd23f')
        juice.flash(0.35, '#ffe9a8')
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
      const extra = [hay.bonus > 0 ? `combos −${hay.bonus} s` : '', hay.perfects > 0 ? `${hay.perfects} perfect` : ''].filter(Boolean).join(' · ')
      return `${per.toFixed(0)} s a bale${extra ? ` · ${extra}` : ''} · Enter / A: again`
    },
    onEnd: (_run, result) => {
      hay.running = false
      hay.canRestart = !!result
      hay.target = null
      driveHelp.fn = null
      if (hay.home) hay.returning = hay.home
      hay.home = null
      // A bale left on the spear goes back to the field when the run ends.
      for (const b of hay.bales) { b.carried = false; b.ghost = false }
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
