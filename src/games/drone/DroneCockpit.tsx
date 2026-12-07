import { useEffect, useRef } from 'react'
import { droneHud } from './hudState'
import './drone-hud.css'

/**
 * The drone's cockpit, bottom centre while you fly: speed, height, the boost
 * battery (blue, and bright while an orb's boost lasts) and the clean-ring streak,
 * plus an arrow at the screen edge pointing to the next ring when it's off screen.
 * Reads droneHud (written by Drone.tsx) on its own animation frame and writes the
 * DOM directly, so it never re-renders React.
 */
export function DroneHud() {
  const root = useRef<HTMLDivElement>(null)
  const speed = useRef<HTMLSpanElement>(null)
  const height = useRef<HTMLSpanElement>(null)
  const fill = useRef<HTMLDivElement>(null)
  const streak = useRef<HTMLDivElement>(null)
  const arrow = useRef<HTMLDivElement>(null)
  const arrowDist = useRef<HTMLSpanElement>(null)
  useEffect(() => {
    let raf = 0
    let was = false
    const frame = () => {
      raf = requestAnimationFrame(frame)
      const h = droneHud
      if (h.active !== was) {
        was = h.active
        document.body.classList.toggle('drone-piloting', h.active)
        if (root.current) root.current.hidden = !h.active
      }
      if (!h.active) return
      if (speed.current) speed.current.textContent = String(Math.round(h.speed))
      if (height.current) height.current.textContent = h.height < 10 ? h.height.toFixed(1) : String(Math.round(h.height))
      if (fill.current) {
        fill.current.style.width = `${Math.round((h.turbo > 0 || h.gold ? 1 : h.battery) * 100)}%`
        fill.current.className = `drone-hud__fill${h.gold ? ' is-gold' : h.turbo > 0 ? ' is-turbo' : h.boosting ? ' is-on' : h.battery < 0.15 ? ' is-low' : ''}`
      }
      if (streak.current) {
        streak.current.hidden = h.streak < 2
        streak.current.textContent = `Perfect x${h.streak}`
      }
      const a = arrow.current
      if (a) {
        a.hidden = !h.arrow
        if (h.arrow) {
          // On an ellipse just inside the screen edge, pointing out.
          const x = 50 + Math.cos(h.arrow.angle) * 44, y = 50 - Math.sin(h.arrow.angle) * 40
          a.style.left = `${x}%`
          a.style.top = `${y}%`
          a.style.setProperty('--turn', `${-h.arrow.angle}rad`)
          if (arrowDist.current) arrowDist.current.textContent = `${Math.round(h.arrow.dist)} m`
        }
      }
    }
    raf = requestAnimationFrame(frame)
    return () => { cancelAnimationFrame(raf); document.body.classList.remove('drone-piloting') }
  }, [])
  return (
    <div ref={root} className="drone-hud" hidden>
      <div className="drone-hud__cluster">
        <div className="drone-hud__gauge"><span ref={speed}>0</span><small>m/s</small></div>
        <div className="drone-hud__battery" aria-label="boost battery">
          <div ref={fill} className="drone-hud__fill" />
          <small>boost</small>
        </div>
        <div className="drone-hud__gauge"><span ref={height}>0</span><small>m up</small></div>
      </div>
      <div ref={streak} className="drone-hud__streak" hidden />
      <div ref={arrow} className="drone-hud__arrow" hidden>
        <div className="drone-hud__chevron" />
        <span ref={arrowDist} />
      </div>
    </div>
  )
}
