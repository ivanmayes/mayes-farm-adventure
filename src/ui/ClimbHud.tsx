/**
 * The climbing HUD (Ivan, 2026-12-07: make the grip and the way up clear). A grip ring that rides beside
 * the climber, where your eyes are anyway: full and cream, orange then red and pulsing as it runs out,
 * with what to do about it (Rest, Chalk). And a height bar on the right: the route from foot to top,
 * its rest ledges, and you. Data: games/climbing/climbHud.ts.
 */
import { useEffect, useRef } from 'react'
import { climbLive, useClimbHud } from '../games/climbing/climbHud'

const R = 26
const C = 2 * Math.PI * R

export function ClimbHud() {
  const on = useClimbHud((s) => s.on)
  const height = useClimbHud((s) => s.height)
  const rests = useClimbHud((s) => s.rests)
  const ring = useRef<HTMLDivElement>(null)
  const arc = useRef<SVGCircleElement>(null)
  const label = useRef<HTMLSpanElement>(null)
  const you = useRef<HTMLDivElement>(null)
  const fill = useRef<HTMLDivElement>(null)
  const metres = useRef<HTMLSpanElement>(null)

  useEffect(() => {
    if (!on) return
    let raf = 0
    let lastWord = ''
    const loop = () => {
      raf = requestAnimationFrame(loop)
      const L = climbLive
      const el = ring.current
      if (el) {
        el.style.opacity = L.visible ? '1' : '0'
        el.style.transform = `translate(${Math.round(L.x)}px, ${Math.round(L.y)}px) translate(-50%, -50%)`
        const g = Math.max(0, Math.min(100, L.grip))
        const tone = L.resting ? 'rest' : g < 25 ? 'low' : g < 50 ? 'mid' : 'ok'
        el.dataset.tone = tone
        if (arc.current) arc.current.style.strokeDashoffset = String(C * (1 - g / 100))
        const word = L.resting ? 'Rest' : g < 25 ? (L.chalk > 0 ? 'Chalk!' : 'Rest!') : `${Math.round(g)}`
        if (word !== lastWord && label.current) { label.current.textContent = word; lastWord = word }
      }
      const f = height > 0 ? Math.max(0, Math.min(1, L.at / height)) : 0
      if (you.current) you.current.style.bottom = `${f * 100}%`
      if (fill.current) fill.current.style.height = `${f * 100}%`
      if (metres.current) metres.current.textContent = `${Math.round(L.at)} m`
    }
    loop()
    return () => cancelAnimationFrame(raf)
  }, [on, height])

  if (!on) return null
  return (
    <>
      <div className="climb-grip" ref={ring} aria-label="Grip" data-tone="ok">
        <svg viewBox="0 0 64 64" width="64" height="64" aria-hidden="true">
          <circle className="climb-grip-track" cx="32" cy="32" r={R} />
          <circle className="climb-grip-arc" ref={arc} cx="32" cy="32" r={R} strokeDasharray={C} transform="rotate(-90 32 32)" />
        </svg>
        <span className="climb-grip-word" ref={label}>100</span>
      </div>
      <aside className="climb-height" aria-label="Height on the route">
        <span className="climb-height-top">Top</span>
        <div className="climb-height-track">
          <div className="climb-height-fill" ref={fill} />
          {rests.map((y, i) => (
            <span key={i} className="climb-height-rest" style={{ bottom: `${(y / Math.max(1, height)) * 100}%` }} title="Rest ledge" />
          ))}
          <div className="climb-height-you" ref={you}><span ref={metres}>0 m</span></div>
        </div>
        <span className="climb-height-foot">{Math.round(height)} m</span>
      </aside>
    </>
  )
}
