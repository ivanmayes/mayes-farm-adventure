/**
 * Cross the Creek's balance meter (Ivan, 2026-12-13): a curved spirit level bottom centre with
 * a little kid as the needle, green in the middle, then yellow, then red. The bumper you need
 * glows on its side as you tip, the stone you're on is named under it, and a line of dots along
 * the top shows the stones to the far bank (big dots are the big rocks). Reads the crossing
 * (games/creek/crosser.ts) in its own animation loop, so nothing re-renders every frame.
 */
import { useEffect, useRef } from 'react'
import { crosser, useCrossing } from '../games/creek/crosser'
import { GREEN, STONES, YELLOW } from '../games/creek/balance'
import { lastInputWasPad } from '../controls/input'
import { progress } from '../games/creek/cross'

/** Needle swing in degrees either side of straight up at full lean. */
const SPAN = 62
const R = 96
const CX = 120, CY = 116
const polar = (deg: number, r = R) => {
  const a = ((deg - 90) * Math.PI) / 180
  return [CX + Math.cos(a) * r, CY + Math.sin(a) * r]
}
const arc = (from: number, to: number) => {
  const [x0, y0] = polar(from), [x1, y1] = polar(to)
  return `M${x0.toFixed(1)} ${y0.toFixed(1)} A${R} ${R} 0 0 1 ${x1.toFixed(1)} ${y1.toFixed(1)}`
}
const BANDS: [string, number, number][] = [
  ['#e2553a', -1, -YELLOW], ['#f6c341', -YELLOW, -GREEN], ['#79c24a', -GREEN, GREEN], ['#f6c341', GREEN, YELLOW], ['#e2553a', YELLOW, 1],
]

/** In the water (the meter fades back). */
const WET = new Set(['topple', 'under', 'surface', 'boing', 'swim', 'climb'])

export function CreekHud() {
  const on = useCrossing((s) => s.on)
  const courseKey = useCrossing((s) => s.course)
  const needle = useRef<SVGGElement>(null)
  const wrap = useRef<HTMLDivElement>(null)
  const left = useRef<HTMLSpanElement>(null)
  const right = useRef<HTMLSpanElement>(null)
  const name = useRef<HTMLSpanElement>(null)
  const dots = useRef<HTMLDivElement>(null)

  useEffect(() => {
    if (!on) return
    let raf = 0
    let lastName = '', lastPad = !lastInputWasPad(), lastDots = ''
    const loop = () => {
      raf = requestAnimationFrame(loop)
      const s = crosser.state
      if (!s) return
      const th = Math.max(-1.05, Math.min(1.05, s.body.lean))
      needle.current?.setAttribute('transform', `rotate(${(th * SPAN).toFixed(1)} ${CX} ${CY})`)
      const tone = s.phase === 'windmill' ? 'red' : Math.abs(th) >= YELLOW ? 'red' : Math.abs(th) >= GREEN ? 'yellow' : 'green'
      const el = wrap.current
      if (el) {
        el.dataset.tone = tone
        el.dataset.wet = String(WET.has(s.phase))
      }
      // Tipping right? Press LB (lean left). The key glows on the side you need.
      const need = s.phase === 'windmill' || Math.abs(th) >= GREEN ? (th > 0 ? 'l' : 'r') : ''
      left.current?.classList.toggle('lit', need === 'l')
      right.current?.classList.toggle('lit', need === 'r')
      const pad = lastInputWasPad()
      if (pad !== lastPad) {
        lastPad = pad
        if (left.current) left.current.textContent = pad ? 'LB' : 'Q'
        if (right.current) right.current.textContent = pad ? 'RB' : 'E'
      }
      const st = s.course.stones[s.at]
      const word = s.phase === 'windmill' ? 'Whoa!' : s.phase === 'topple' || s.phase === 'under' ? 'SPLASH!' : s.phase === 'surface' || s.phase === 'swim' ? 'Swim back' : s.phase === 'boing' ? 'Boing!' : s.phase === 'climb' || s.phase === 'shake' ? 'Back on the rock' : s.phase === 'hop' ? 'Hop!' : s.phase === 'turn' ? (s.mode === 'catch' ? 'Turning round' : 'Now back home!') : s.phase === 'done' ? 'Made it!' : st.name ?? STONES[st.kind].name
      if (word !== lastName && name.current) { name.current.textContent = word; lastName = word }
      // The stone line: done, here, to go.
      const k = progress(s)
      const key = `${Math.round(k * 40)}`
      if (key !== lastDots && dots.current) {
        lastDots = key
        const kids = dots.current.children
        for (let i = 0; i < kids.length; i++) {
          const at = i / Math.max(1, kids.length - 1)
          ;(kids[i] as HTMLElement).dataset.state = at < k - 0.02 ? 'done' : at <= k + 0.04 ? 'here' : 'todo'
        }
      }
    }
    loop()
    return () => cancelAnimationFrame(raf)
  }, [on, courseKey])

  if (!on) return null
  const s = crosser.state
  // One dot per stone along the safe line (both ways on Shale Master), big ones for the rocks.
  const line: boolean[] = []
  if (s) {
    let st = s.course.stones[s.course.first]
    line.push(true)
    for (let g = 0; g < 80 && st.i !== s.course.last; g++) { st = s.course.stones[st.next[0]]; line.push(st.checkpoint) }
    if (s.course.thereAndBack) line.push(...line.slice(0, -1).reverse())
  }
  return (
    <>
      <div className="creek-line" ref={dots} aria-hidden="true">
        {line.map((big, i) => <i key={i} data-big={big} data-state="todo" />)}
        <b className="creek-flag" />
      </div>
      <div className="creek-meter" ref={wrap} data-tone="green" aria-label="Balance">
        <span className="creek-key creek-key-l" ref={left}>{lastInputWasPad() ? 'LB' : 'Q'}</span>
        <svg viewBox="0 0 240 132" width="240" height="132" aria-hidden="true">
          {BANDS.map(([c, a, b], i) => <path key={i} d={arc(a * SPAN, b * SPAN)} stroke={c} strokeWidth="16" fill="none" strokeLinecap={i === 0 || i === 4 ? 'round' : 'butt'} />)}
          <g ref={needle}>
            <line x1={CX} y1={CY} x2={CX} y2={CY - R + 22} stroke="#fff" strokeWidth="4" strokeLinecap="round" />
            <line x1={CX - 16} y1={CY - R + 44} x2={CX + 16} y2={CY - R + 44} stroke="#fff" strokeWidth="4" strokeLinecap="round" />
            <circle cx={CX} cy={CY - R + 16} r="10" fill="#ffd9b3" stroke="#fff" strokeWidth="3" />
          </g>
          <circle cx={CX} cy={CY} r="7" fill="#fff" />
        </svg>
        <span className="creek-key creek-key-r" ref={right}>{lastInputWasPad() ? 'RB' : 'E'}</span>
        <span className="creek-stone" ref={name} />
      </div>
    </>
  )
}
