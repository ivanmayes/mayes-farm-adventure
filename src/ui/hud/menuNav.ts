import { useEffect, useRef, useState, type RefObject } from 'react'
import { BTN, firstPad, heldNow, readPad } from './mapPad'
import { lastInputWasPad } from '../../controls/input'

/**
 * Keyboard and controller navigation for a full-screen menu (pause menu, start screen).
 * Focus stops are the elements with `data-nav` inside `root`:
 *   ↑ ↓ / d-pad / left stick: move focus (repeats while the stick is held)
 *   ← → / d-pad / stick: send a 'nudge' event (detail -1 | 1) to the focused stop
 *   Enter / A: click it.  Esc / B: onBack.  pad Start: onStart.  LB / RB: onBumper(-1 | 1).
 * Runs its own pad loop, since the game's input is paused while a menu is open.
 * Returns whether to show controller hints.
 */
export function useMenuNav(root: RefObject<HTMLElement | null>, opts: { onBack?: () => void; onStart?: () => void; onBumper?: (dir: 1 | -1) => void }) {
  // Controller hints as soon as a pad is plugged in, not only after it's been used.
  const [pad, setPad] = useState(() => lastInputWasPad() || !!firstPad())
  const padRef = useRef(pad)
  padRef.current = pad
  const o = useRef(opts)
  o.current = opts

  useEffect(() => {
    const move = (dir: 1 | -1) => {
      const items = [...(root.current?.querySelectorAll<HTMLElement>('[data-nav]') ?? [])]
      if (!items.length) return
      const i = items.indexOf(document.activeElement as HTMLElement)
      const next = items[(i + dir + items.length) % items.length] ?? items[0]
      next.focus()
      next.scrollIntoView({ block: 'nearest' })
    }
    const nudge = (dir: 1 | -1) => {
      document.activeElement?.dispatchEvent(new CustomEvent('nudge', { detail: dir }))
    }

    const key = (e: KeyboardEvent) => {
      if (padRef.current) setPad(false)
      if (e.code === 'Escape') { e.preventDefault(); o.current.onBack?.(); return }
      if (e.code === 'ArrowDown' || e.code === 'ArrowUp') { e.preventDefault(); move(e.code === 'ArrowDown' ? 1 : -1) }
    }
    const mouse = () => { if (padRef.current) setPad(false) }
    window.addEventListener('keydown', key)
    window.addEventListener('pointermove', mouse)

    const prev = heldNow()
    let raf = 0
    let repeatAt = 0
    let lastDir = 0
    const loop = (now: number) => {
      raf = requestAnimationFrame(loop)
      const f = readPad(prev)
      if (!f) return
      if (f.active && !padRef.current) setPad(true)
      const P = f.pressed
      if (P.has(BTN.START)) { o.current.onStart?.(); return }
      if (P.has(BTN.B)) { o.current.onBack?.(); return }
      if (P.has(BTN.A)) (document.activeElement as HTMLElement | null)?.click()
      if (P.has(BTN.LB)) o.current.onBumper?.(-1)
      if (P.has(BTN.RB)) o.current.onBumper?.(1)
      const v = P.has(BTN.DOWN) ? 1 : P.has(BTN.UP) ? -1 : 0
      const sv = f.ly > 0.6 ? 1 : f.ly < -0.6 ? -1 : 0
      if (v) move(v as 1 | -1)
      else if (sv && (sv !== lastDir || now > repeatAt)) { move(sv as 1 | -1); repeatAt = now + (sv === lastDir ? 140 : 380) }
      lastDir = sv
      const h = P.has(BTN.RIGHT) ? 1 : P.has(BTN.LEFT) ? -1 : 0
      if (h) nudge(h as 1 | -1)
      const sh = f.lx > 0.7 ? 1 : f.lx < -0.7 ? -1 : 0
      if (sh && !h && now > repeatAt) { nudge(sh as 1 | -1); repeatAt = now + 220 }
    }
    raf = requestAnimationFrame(loop)
    return () => {
      cancelAnimationFrame(raf)
      window.removeEventListener('keydown', key)
      window.removeEventListener('pointermove', mouse)
    }
  }, [root])

  return pad
}
