/**
 * The trampoline's feel (the "Gallop" pass, docs: Horsey Hustle notes). Every
 * bounce, pump and landing answers with stacked feedback scaled by how well it
 * went: sound, particles, a ring on the mat, a camera kick, praise, and a tip
 * after a miss. Works in free play and in every trampoline game; the games add
 * their own meters and missions on top (trickStreak.ts, skyStars.ts, copyMe.ts,
 * flipChallenge.ts).
 *
 * Listens to 'trampoline:bounce' and 'trampoline:trick'; Player.tsx calls
 * airTrail() each frame of a somersault.
 */
import { onGameEvent } from '../events'
import { juice, pitchLadder } from '../fx'
import { sfx } from '../../audio/sfx'
import { player } from '../../player/motor'
import { GRAVITY, TRAMPOLINES, matTop } from '../../world/trampolines'
import type { Heightmap } from '../../terrain/heightmap'
import type { LandedTrick } from './tricks'

export const GOLD = '#ffd45a'
const MAT_DUST = '#e9e3d2'

/** A pump pressed this close before landing (seconds) is "Perfect". */
export const PERFECT_PUMP = 0.12
/** Heights (m above the mat) that get a callout the first time you pass them in a bouncing session. */
export const MILESTONES = [2, 3, 4, 5]

/** Free-play state, also read by tests. */
export const trampJuice = {
  pumpStreak: 0,
  /** Milestones already called out this session (cleared when you stop bouncing). */
  reached: new Set<number>(),
  /** Clean tricks in a row (any trick). */
  cleanRun: 0,
  lastHint: '',
}

const pumpLadder = pitchLadder(12)
/** Seconds without a bounce that end a session (the longest air time is about 1.4 s). */
const SESSION_GAP = 2.5
export function resetSession() {
  trampJuice.reached.clear()
  trampJuice.pumpStreak = 0
  trampJuice.cleanRun = 0
  trampJuice.lastHint = ''
  pumpLadder.miss()
}
let trailT = 0

/** Sparkles shed by a somersault: a gold arc while tucked, paler when open. */
export function airTrail(x: number, y: number, z: number, tucked: boolean, dt: number) {
  trailT += dt
  if (trailT < 0.045) return
  trailT = 0
  juice.sparkles(x, y, z, tucked ? 2 : 1, tucked ? GOLD : '#fff3c4', 0.5)
}

/** Where the player's head is (for pop-ups), or the first mat if no player. */
export function headAt(): { x: number; y: number; z: number } {
  const m = player.motor
  const t = TRAMPOLINES[0]
  return m ? { x: m.pos.x, y: m.pos.y + 2, z: m.pos.z } : { x: t.x, y: 3, z: t.z }
}

/** The hint after a missed landing: what to change next time. */
export function hintFor(t: Pick<LandedTrick, 'grade' | 'rot' | 'seat' | 'dir' | 'halfTwists'>): string {
  if (t.grade === 'clean') return ''
  if (t.dir !== 0 && t.rot === 'over') return 'Let go of Space a bit sooner'
  if (t.dir !== 0 && t.rot === 'under') return 'Hold Space longer, or flip earlier'
  return 'Finish the turn before you land'
}

export function registerTrampolineJuice(hm: Heightmap): () => void {
  const at = () => {
    const m = player.motor
    const t = TRAMPOLINES.find((tr) => player.motor && Math.hypot(tr.x - player.motor.pos.x, tr.z - player.motor.pos.z) < tr.radius + 1) ?? TRAMPOLINES[0]
    return { x: m?.pos.x ?? t.x, y: matTop(hm, t), z: m?.pos.z ?? t.z }
  }

  let lastBounceT = -Infinity
  const offBounce = onGameEvent('trampoline:bounce', (e) => {
    const p = at()
    // A gap since the last bounce means you stopped or got off: a new session, so milestones and streaks start over.
    const now = player.motor?.time ?? 0
    if (now - lastBounceT > SESSION_GAP) resetSession()
    lastBounceT = now
    // Every landing: a ring across the mat and a puff, bigger the harder you came down.
    const k = Math.min(1, e.impact / 14)
    juice.ring(p.x, p.y + 0.03, p.z, 0.6 + 1.3 * k, MAT_DUST)
    if (k > 0.35) juice.sparkles(p.x, p.y + 0.05, p.z, Math.round(4 + 8 * k), MAT_DUST, 1 + 1.5 * k)
    if (k > 0.6) juice.shake(0.015 + 0.04 * (k - 0.6))
    if (e.speed >= 14) juice.punchFov(2 + (e.speed - 14) * 1.5)

    // Pumping: a timed press climbs a chime ladder; a run of them gets praise.
    if (e.pumpLead >= 0 && e.pumpLead <= PERFECT_PUMP) {
      trampJuice.pumpStreak++
      sfx.chime(pumpLadder.next(), trampJuice.pumpStreak >= 3)
      juice.sparkles(p.x, p.y + 0.15, p.z, 3 + Math.min(8, trampJuice.pumpStreak), GOLD, 1.4)
      if (trampJuice.pumpStreak === 3) juice.popup(p.x, p.y + 2.2, p.z, 'Perfect pump!', '', GOLD)
      if (trampJuice.pumpStreak === 6 || trampJuice.pumpStreak === 10) juice.praise(`Pump streak x${trampJuice.pumpStreak}!`, 0.4 + trampJuice.pumpStreak * 0.03, GOLD)
    } else if (e.pumpLead < 0 && trampJuice.pumpStreak > 0 && e.speed > 7) {
      // Only a high bounce that wasn't pumped breaks the run (dying down to rest doesn't).
      trampJuice.pumpStreak = 0
      pumpLadder.miss()
    }

    // Height milestones: the first time this session you'll pass each one.
    const apex = (e.speed * e.speed) / (2 * GRAVITY)
    for (const h of MILESTONES) {
      if (apex < h || trampJuice.reached.has(h)) continue
      trampJuice.reached.add(h)
      const top = h === MILESTONES[MILESTONES.length - 1]
      juice.popup(p.x, p.y + h + 1.6, p.z, top ? 'Sky high!' : `${h} m!`, top ? `${h} m up` : '', top ? GOLD : '#ffffff')
      if (top) { juice.flash(0.2, GOLD); sfx.cheer(1) }
    }
  })

  const offTrick = onGameEvent('trampoline:trick', (e) => {
    const p = at()
    const head = p.y + 2
    if (e.grade === 'flop') {
      trampJuice.cleanRun = 0
      juice.clods(p.x, p.y + 0.05, p.z, 10, '#8c8a80', 1.6)
      juice.shake(0.06)
      juice.flash(0.15, '#c0392b')
      trampJuice.lastHint = hintFor(e)
      juice.popup(p.x, head, p.z, 'Flop!', trampJuice.lastHint, '#ffb3a7')
      return
    }
    if (e.grade === 'wobbly') {
      trampJuice.cleanRun = 0
      trampJuice.lastHint = hintFor(e)
      juice.popup(p.x, head, p.z, 'Wobbly!', trampJuice.lastHint, '#ffe2a8')
      return
    }
    if (!e.name) return
    // A clean trick: praise sized by how hard it was, gold burst, and a bigger moment for doubles.
    trampJuice.cleanRun++
    trampJuice.lastHint = ''
    const big = e.flips >= 2 || e.halfTwists >= 2
    const k = Math.min(1, e.points / 60)
    juice.ring(p.x, p.y + 0.04, p.z, 1.2 + k, GOLD)
    juice.sparkles(p.x, p.y + 1, p.z, 8 + Math.round(12 * k), GOLD, 2 + k)
    juice.praise(big ? `${e.name}!!` : `${e.name}!`, 0.3 + 0.5 * k, GOLD)
    if (big) { juice.flash(0.25, GOLD); juice.punchFov(3); sfx.cheer(2) }
    else if (e.points >= 20) sfx.cheer(0)
    else sfx.ding(0.4, 1.2)
    if (trampJuice.cleanRun === 3 || trampJuice.cleanRun === 6) juice.popup(p.x, head + 0.5, p.z, `${trampJuice.cleanRun} clean in a row!`, '', GOLD)
  })

  return () => { offBounce(); offTrick() }
}
