/**
 * Trick streak on Amirah's trampoline: 60 seconds of tricks. Clean landings grow a
 * multiplier up to x3; repeating the same trick scores half, then nothing; a wobble
 * or a flop ends the streak (scoring rules in tricks.ts).
 */
import { registerActivity, addPoints, shout, setStatus, activityState, setMeter, setMission } from '../activities'
import { juice } from '../fx'
import { sfx } from '../../audio/sfx'
import { GOLD, headAt } from './juice'
import { onGameEvent } from '../events'
import { TRAMPOLINES } from '../../world/trampolines'
import { Streak } from './tricks'
import { BOUNCE_CONTROLS } from './controls'
import { BOUNCE_DIFFICULTY } from './assist'

/** The mission each round: land this many different tricks clean, for a bonus. */
export const STREAK_MISSION = { different: 4, bonus: 100 }

export function registerTrickStreak(): () => void {
  const t = TRAMPOLINES[0]
  const streak = new Streak()
  let off: (() => void) | null = null
  return registerActivity({
    difficulty: BOUNCE_DIFFICULTY,
    id: 'trick-streak',
    name: 'Trick streak',
    blurb: '60 seconds of tricks. Land clean and mix them up to grow the multiplier.',
    goal: 'Score the most points in 60 seconds.',
    rules: [
      'Each clean landing scores, and the higher you bounce the more it scores.',
      'Clean tricks in a row grow your multiplier, up to x3.',
      'The same trick twice in a row scores half; three times scores nothing.',
      'A wobbly landing or a flop ends your streak.',
    ],
    place: 'trampoline',
    controls: BOUNCE_CONTROLS,
    // Beside the trampoline, on the swing side.
    start: { x: t.x + 5, z: t.z - 3.5, radius: 1.6 },
    scoring: 'points',
    units: 'pts',
    duration: 60,
    leaveRadius: 25,
    onStart: () => {
      streak.reset()
      const kinds = new Set<string>()
      let onFire = false
      const missionText = `Land ${STREAK_MISSION.different} different tricks`
      // The meter shows the multiplier filling toward x3; at x3 you're "on fire" until the streak breaks.
      const showMeter = () => setMeter({ fill: (streak.mult - 1) / 2, label: onFire ? 'On fire! x3' : `x${streak.mult}`, hot: onFire })
      showMeter()
      setMission({ text: missionText, done: 0, total: STREAK_MISSION.different })
      setStatus('Land a clean trick to start a streak')
      off = onGameEvent('trampoline:trick', (e) => {
        if (e.id !== t.id || activityState().running?.phase !== 'running') return
        const mult = streak.mult
        const pts = streak.land(e, e.height)
        const h = headAt()
        if (pts > 0) {
          addPoints(pts, `${e.name} +${pts}${mult > 1 ? ` (x${mult})` : ''}`)
          juice.popup(h.x, h.y + 0.4, h.z, `+${pts}`, mult > 1 ? `x${mult}` : '', onFire ? GOLD : '#ffffff')
          if (!kinds.has(e.name) && kinds.size < STREAK_MISSION.different) {
            kinds.add(e.name)
            setMission({ text: missionText, done: kinds.size, total: STREAK_MISSION.different })
            if (kinds.size === STREAK_MISSION.different) {
              addPoints(STREAK_MISSION.bonus, `Mission done! +${STREAK_MISSION.bonus}`)
              juice.popup(h.x, h.y + 1, h.z, 'Mission done!', `+${STREAK_MISSION.bonus}`, '#9fe870')
              sfx.cheer(1)
            }
          }
          if (!onFire && streak.mult >= 3) {
            onFire = true
            juice.praise('On fire!', 0.9, GOLD)
            juice.tint(GOLD, 0.3)
            juice.flash(0.3, GOLD)
            juice.punchFov(5)
            sfx.fanfare()
          }
        } else if (e.grade !== 'clean') {
          shout(mult > 1 ? 'Streak over!' : e.grade === 'flop' ? 'Flop!' : 'Wobbly!')
          if (onFire) { onFire = false; juice.tint(null) }
        } else if (e.name) shout(`${e.name} again: try another trick`)
        showMeter()
        setStatus(streak.mult > 1 ? `x${streak.mult} streak` : 'Land a clean trick to start a streak')
      })
    },
    onEnd: () => {
      off?.()
      off = null
      juice.tint(null)
    },
  })
}
