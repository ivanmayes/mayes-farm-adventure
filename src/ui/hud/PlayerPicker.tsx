import { useEffect, useRef, useState } from 'react'
import { useWorld } from '../../world/store'
import { CHARACTERS } from '../../player/characters'
import { useTakenCharacters } from '../../net/roster'

/** Warm, distinct disc colours for the players' initials, in list order. */
const DISC = ['#c9b48a', '#d9694f', '#6fa3d1', '#e8b04a', '#7fb069', '#b48ad1', '#d18aa8', '#8ac9c2']

/** How long the picker rests on a player before the world swaps to them. */
const SETTLE_MS = 280

/** Sends LB / RB from a menu to the player picker inside it. */
export function nudgePicker(root: HTMLElement | null, dir: 1 | -1) {
  root?.querySelector('.player-picker')?.dispatchEvent(new CustomEvent('nudge', { detail: dir }))
}

/**
 * Who's playing: a row of player chips. One focus stop; ← → (keys, d-pad, stick), LB / RB
 * (sent as a 'nudge' by the menu) or a click picks a player. The chip lights at once; the
 * character in the world swaps when you stop on one (each swap builds a new model, so
 * flicking past five players shouldn't build five).
 */
export function PlayerPicker({ autoFocus = false }: { autoFocus?: boolean }) {
  const current = useWorld((s) => s.character)
  const setCharacter = useWorld((s) => s.setCharacter)
  const el = useRef<HTMLDivElement>(null)
  const [shown, setShown] = useState(current)
  const timer = useRef(0)
  const pending = useRef<string | null>(null)
  useEffect(() => setShown(current), [current])
  // Leaving the menu before the swap: still swap.
  useEffect(() => () => {
    window.clearTimeout(timer.current)
    if (pending.current) useWorld.getState().setCharacter(pending.current)
  }, [])
  const pick = (id: string, now = false) => {
    setShown(id)
    window.clearTimeout(timer.current)
    const apply = () => { pending.current = null; setCharacter(id) }
    pending.current = id
    if (now) apply()
    else timer.current = window.setTimeout(apply, SETTLE_MS)
  }
  const i = Math.max(0, CHARACTERS.findIndex((c) => c.id === shown))
  // In the shared farm, characters other people are playing are skipped.
  const taken = useTakenCharacters()
  const step = (d: number) => {
    for (let k = 1; k <= CHARACTERS.length; k++) {
      const c = CHARACTERS[(i + d * k + CHARACTERS.length * k) % CHARACTERS.length]
      if (!taken.has(c.id)) return pick(c.id)
    }
  }

  useEffect(() => {
    const n = el.current!
    const on = (e: Event) => step((e as CustomEvent<number>).detail)
    n.addEventListener('nudge', on)
    return () => n.removeEventListener('nudge', on)
  })
  useEffect(() => { if (autoFocus) el.current?.focus({ preventScroll: true }) }, [autoFocus])

  return (
    <div
      ref={el}
      data-nav
      tabIndex={0}
      role="radiogroup"
      aria-label="Player"
      className="player-picker"
      onKeyDown={(e) => {
        if (e.code === 'ArrowLeft') { e.preventDefault(); step(-1) }
        else if (e.code === 'ArrowRight') { e.preventDefault(); step(1) }
      }}
    >
      {CHARACTERS.map((c, k) => (
        <button
          key={c.id}
          tabIndex={-1}
          role="radio"
          aria-checked={k === i}
          className={`player-chip ${k === i ? 'on' : ''} ${taken.has(c.id) ? 'taken' : ''}`}
          disabled={taken.has(c.id)}
          title={taken.has(c.id) ? `${c.name} is being played on another device` : undefined}
          onClick={() => { pick(c.id, true); el.current?.focus({ preventScroll: true }) }}
        >
          <span className="player-disc" style={{ background: DISC[k % DISC.length] }} aria-hidden>{c.name.replace(/^Kid /, '').slice(0, 1)}</span>
          <span className="player-name">{c.name}</span>
        </button>
      ))}
    </div>
  )
}
