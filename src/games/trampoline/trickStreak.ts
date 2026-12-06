/**
 * Trick streak on Amirah's trampoline: 60 seconds of tricks. Clean landings grow a
 * multiplier up to x3; repeating the same trick scores half, then nothing; a wobble
 * or a flop ends the streak (scoring rules in tricks.ts).
 */
import { registerActivity, addPoints, shout, setStatus, activityState } from '../activities'
import { onGameEvent } from '../events'
import { TRAMPOLINES } from '../../world/trampolines'
import { Streak } from './tricks'
import { BOUNCE_CONTROLS } from './controls'
import { BOUNCE_DIFFICULTY } from './assist'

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
      setStatus('Land a clean trick to start a streak')
      off = onGameEvent('trampoline:trick', (e) => {
        if (e.id !== t.id || activityState().running?.phase !== 'running') return
        const mult = streak.mult
        const pts = streak.land(e, e.height)
        if (pts > 0) addPoints(pts, `${e.name} +${pts}${mult > 1 ? ` (x${mult})` : ''}`)
        else if (e.grade !== 'clean') shout(mult > 1 ? 'Streak over!' : e.grade === 'flop' ? 'Flop!' : 'Wobbly!')
        else if (e.name) shout(`${e.name} again: try another trick`)
        setStatus(streak.mult > 1 ? `x${streak.mult} streak` : 'Land a clean trick to start a streak')
      })
    },
    onEnd: () => {
      off?.()
      off = null
    },
  })
}
