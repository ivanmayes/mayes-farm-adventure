/**
 * Copy me on Amirah's trampoline: the game calls out a list of tricks, you land
 * them in order, and each round adds one more. Miss and you get a letter of
 * T-R-A-M-P; spell it and the game's over. Get through WIN_ROUNDS rounds and
 * you win, with 2 bonus points for every letter you didn't get. Score: rounds
 * plus that bonus. (Playtest 2026-12-06: with no finish line a good player never ended.)
 */
import { registerActivity, addPoints, finishActivity, shout, setStatus, activityState, setMission } from '../activities'
import { juice, pitchLadder } from '../fx'
import { sfx } from '../../audio/sfx'
import { GOLD, headAt } from './juice'
import { onGameEvent } from '../events'
import { TRAMPOLINES } from '../../world/trampolines'
import { assistLevel } from './assist'
import type { AssistLevel } from './tricks'
import { BOUNCE_CONTROLS } from './controls'
import { BOUNCE_DIFFICULTY } from './assist'

export const WORD = 'TRAMP'
/** Rounds to win (the list is this many tricks long plus one by then). */
export const WIN_ROUNDS = 8

/** Tricks the game asks for, by who's bouncing. */
export const COPY_POOL: Record<AssistLevel, string[]> = {
  little: ['Front flip', 'Back flip', 'Seat drop', 'Half turn'],
  normal: ['Front flip', 'Back flip', 'Seat drop', 'Half turn', 'Full turn', 'Twisty flip (Barani)'],
  pro: ['Front flip', 'Back flip', 'Seat drop', 'Full turn', 'Twisty flip (Barani)', 'Full', 'Double front', 'Double back'],
}

const copyLadder = pitchLadder(14)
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
    difficulty: BOUNCE_DIFFICULTY,
    id: 'copy-me',
    name: 'Copy me',
    blurb: 'Land the tricks in order. Each round adds one. Eight rounds wins; spell TRAMP and you are out.',
    goal: `Get through ${WIN_ROUNDS} rounds. Each letter you never got is 2 bonus points.`,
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
      copyLadder.miss()
      const mission = () => setMission({ text: `Win: ${WIN_ROUNDS} rounds`, done: copyMe.round, total: WIN_ROUNDS })
      mission()
      off = onGameEvent('trampoline:trick', (e) => {
        if (e.id !== t.id || activityState().running?.phase !== 'running') return // nothing counts in the countdown
        if (!e.name && e.grade === 'clean') return // plain bounces don't count
        const h = headAt()
        if (e.name === copyMe.seq[copyMe.next] && e.grade !== 'flop') {
          copyMe.next++
          sfx.chime(copyLadder.next(), copyMe.next === copyMe.seq.length)
          juice.sparkles(h.x, h.y - 0.6, h.z, 8, GOLD, 1.8)
          if (copyMe.next < copyMe.seq.length) {
            showStatus()
            return shout(`${e.name}! Now: ${copyMe.seq[copyMe.next]}`)
          }
          copyMe.round++
          if (copyMe.round >= WIN_ROUNDS) {
            const bonus = (WORD.length - copyMe.letters) * 2
            addPoints(1 + bonus, `You win! ${WIN_ROUNDS} rounds${bonus ? `, +${bonus} for letters left` : ''}`)
            finishActivity()
            return
          }
          copyMe.seq.push(pick(pool))
          copyMe.next = 0
          mission()
          juice.praise(`Round ${copyMe.round}!`, 0.4 + copyMe.round * 0.05, GOLD)
          juice.ring(h.x, h.y - 1.95, h.z, 1.6, GOLD)
          addPoints(1, `Round ${copyMe.round}! Next: ${copyMe.seq.join(', then ')}`)
          showStatus()
          return
        }
        copyMe.letters++
        copyMe.next = 0
        copyLadder.miss()
        sfx.fail()
        juice.shake(0.05)
        juice.flash(0.2, '#c0392b')
        juice.praise(WORD.slice(0, copyMe.letters).split('').join('-'), 0.6, '#ffb3a7')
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
