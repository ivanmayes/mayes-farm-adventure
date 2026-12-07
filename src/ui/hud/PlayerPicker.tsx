import { useEffect, useRef } from 'react'
import { useWorld } from '../../world/store'
import { CHARACTERS } from '../../player/characters'

/** Warm, distinct disc colours for the players' initials, in list order. */
const DISC = ['#c9b48a', '#d9694f', '#6fa3d1', '#e8b04a', '#7fb069', '#b48ad1', '#d18aa8', '#8ac9c2']

/**
 * Who's playing: a row of player chips. One focus stop; ← → (keys, d-pad, stick) or a
 * click swaps the character straight away, so you see them in the world behind the menu.
 */
export function PlayerPicker({ autoFocus = false }: { autoFocus?: boolean }) {
  const current = useWorld((s) => s.character)
  const setCharacter = useWorld((s) => s.setCharacter)
  const el = useRef<HTMLDivElement>(null)
  const i = Math.max(0, CHARACTERS.findIndex((c) => c.id === current))
  const step = (d: number) => setCharacter(CHARACTERS[(i + d + CHARACTERS.length) % CHARACTERS.length].id)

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
          className={`player-chip ${k === i ? 'on' : ''}`}
          onClick={() => { setCharacter(c.id); el.current?.focus({ preventScroll: true }) }}
        >
          <span className="player-disc" style={{ background: DISC[k % DISC.length] }} aria-hidden>{c.name.replace(/^Kid /, '').slice(0, 1)}</span>
          <span className="player-name">{c.name}</span>
        </button>
      ))}
    </div>
  )
}
