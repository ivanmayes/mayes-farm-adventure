/**
 * Copy me on Amirah's trampoline: the game calls out a list of tricks, you land
 * them in order, and each round adds one more. Miss and you get a letter of
 * T-R-A-M-P; spell it and the game's over. Score: rounds completed.
 */
import { registerActivity, addPoints, finishActivity, shout, setStatus, activityState } from '../activities'
import { onGameEvent } from '../events'
import { TRAMPOLINES } from '../../world/trampolines'
import { assistLevel } from './assist'
import type { AssistLevel } from './tricks'
import { BOUNCE_CONTROLS } from './controls'

export const WORD = 'TRAMP'

/** Tricks the game asks for, by who's bouncing. */
export const COPY_POOL: Record<AssistLevel, string[]> = {
  little: ['Front flip', 'Back flip', 'Seat drop', 'Half turn'],
  normal: ['Front flip', 'Back flip', 'Seat drop', 'Half turn', 'Full turn', 'Twisty flip (Barani)'],
  pro: ['Front flip', 'Back flip', 'Seat drop', 'Full turn', 'Twisty flip (Barani)', 'Full', 'Double front', 'Double back'],
}

/** The current game (read by tools/check-games.ts). */
export const copyMe = { seq: [] as string[], next: 0, letters: 0, round: 0 }

export function registerCopyMe(pick: (pool: string[]) => string = (p) => p[Math.floor(Math.random() * p.length)]): () => void {
  const t = TRAMPOLINES[0]
  let off: (() => void) | null = null
  const callOut = (lead: string) => {
    shout(`${lead}${copyMe.seq.join(', then ')}`)
    showStatus()
  }
  // Stays under the score: the trick to land now, how far through the list, and the letters so far.
  const showStatus = () => {
    const letters = copyMe.letters ? ` · ${WORD.slice(0, copyMe.letters)}` : ''
    const step = copyMe.seq.length > 1 ? ` (${copyMe.next + 1} of ${copyMe.seq.length})` : ''
    setStatus(`Next: ${copyMe.seq[copyMe.next]}${step}${letters}`)
  }
  return registerActivity({
    id: 'copy-me',
    name: 'Copy me',
    blurb: 'Land the tricks in order. Each round adds one. Miss and you get a letter: spell TRAMP and you are out.',
    goal: 'Last as many rounds as you can.',
    rules: [
      'Land the tricks shown under the score, in order.',
      'Get the whole list right and one more trick is added: that is a round.',
      'Land the wrong trick or flop and you get a letter, then start the list again.',
      'Spell T-R-A-M-P and the game is over.',
    ],
    place: 'trampoline',
    controls: BOUNCE_CONTROLS,
    start: { x: t.x - 4, z: t.z - 3.5, radius: 1.6 },
    scoring: 'points',
    units: 'rounds',
    leaveRadius: 25,
    onStart: () => {
      const pool = COPY_POOL[assistLevel()]
      // Start with one of the easy ones (front flip, back flip, seat drop); harder tricks join later rounds.
      Object.assign(copyMe, { seq: [pick(pool.slice(0, 3))], next: 0, letters: 0, round: 0 })
      off = onGameEvent('trampoline:trick', (e) => {
        if (e.id !== t.id || activityState().running?.phase !== 'running') return // nothing counts in the countdown
        if (!e.name && e.grade === 'clean') return // plain bounces don't count
        if (e.name === copyMe.seq[copyMe.next] && e.grade !== 'flop') {
          copyMe.next++
          if (copyMe.next < copyMe.seq.length) {
            showStatus()
            return shout(`${e.name}! Now: ${copyMe.seq[copyMe.next]}`)
          }
          copyMe.round++
          copyMe.seq.push(pick(pool))
          copyMe.next = 0
          addPoints(1, `Round ${copyMe.round}! Next: ${copyMe.seq.join(', then ')}`)
          showStatus()
          return
        }
        copyMe.letters++
        copyMe.next = 0
        if (copyMe.letters >= WORD.length) {
          shout('T-R-A-M-P!')
          finishActivity()
          return
        }
        callOut(`${WORD.slice(0, copyMe.letters)}! From the top: `)
      })
      callOut('Copy me: ')
    },
    onEnd: () => {
      off?.()
      off = null
    },
  })
}
