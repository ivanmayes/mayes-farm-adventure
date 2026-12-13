/**
 * The climbing HUD (Ivan, 2026-12-07: make the grip and the way up clear; 2026-12-13: the kids still
 * couldn't tell what to do, what the holds meant or how to win).
 * - A grip ring that rides beside the climber: full and cream, orange then red and pulsing as it runs
 *   out, with what to do about it (Rest, Chalk).
 * - A height bar on the right: the route from the start to the top, its rest ledges, and you.
 * - A tag on the hold the green ring is on: what it is and what it does to your grip.
 * - The 3 stars across the top: reach the top, no falls, beat the star time, live.
 * - The coach card (games/climbing/coach.ts): the lesson on a first climb and one-time tips. The rest
 *   of the screen dims around what it points at.
 * Data: games/climbing/climbHud.ts (climbLive is written by the 3D side every frame and read here by
 * this HUD's own animation loop, so nothing re-renders 60 times a second).
 */
import { Fragment, useEffect, useRef, type ReactNode } from 'react'
import { climbLive, useClimbHud } from '../games/climbing/climbHud'
import { useClimbCoach, type CoachStep } from '../games/climbing/coach'
import { climber } from '../games/climbing/climber'
import type { HoldType } from '../games/climbing/routes'
import { useWorld } from '../world/store'
import { PadGlyph } from './hud/MapScreen'

const R = 26
const C = 2 * Math.PI * R

/** What the hold tag says: its name, what it does, and how hard on the hands (1 easy .. 3 tiring). */
export const HOLD_INFO: Record<HoldType, { name: string; note: string; effort: 0 | 1 | 2 | 3 }> = {
  jug: { name: 'Jug', note: 'big and easy', effort: 1 },
  pocket: { name: 'Pocket', note: 'finger hole', effort: 2 },
  crimp: { name: 'Crimp', note: 'tiny, tires you', effort: 3 },
  ledge: { name: 'Ledge', note: 'rest here', effort: 0 },
  loose: { name: 'Loose block', note: 'wobbly', effort: 2 },
  top: { name: 'The top!', note: 'grab it to finish', effort: 0 },
}

function tagFor(i: number, jump: boolean) {
  const h = climber.route?.holds[i]
  if (!h) return null
  const info = HOLD_INFO[h.type]
  const climberLevel = climber.state?.level === 'climber'
  const note = jump ? 'too far to reach' : h.type === 'loose' && climberLevel ? 'breaks fast!' : info.note
  return { kind: jump ? 'jump' : h.type, name: jump ? 'Jump!' : info.name, note: h.fossil && !climber.state?.fossils.has(i) ? `${note} · fossil!` : note, effort: jump ? 3 : info.effort }
}

export function ClimbHud() {
  const on = useClimbHud((s) => s.on)
  const height = useClimbHud((s) => s.height)
  const rests = useClimbHud((s) => s.rests)
  const step = useClimbCoach((s) => s.step)
  const ring = useRef<HTMLDivElement>(null)
  const arc = useRef<SVGCircleElement>(null)
  const label = useRef<HTMLSpanElement>(null)
  const you = useRef<HTMLDivElement>(null)
  const fill = useRef<HTMLDivElement>(null)
  const metres = useRef<HTMLSpanElement>(null)
  const bar = useRef<HTMLElement>(null)
  const tag = useRef<HTMLDivElement>(null)
  const tagName = useRef<HTMLSpanElement>(null)
  const tagNote = useRef<HTMLSpanElement>(null)
  const tagPips = useRef<HTMLSpanElement>(null)
  const stars = useRef<HTMLDivElement>(null)
  const starTop = useRef<HTMLDivElement>(null)
  const starFall = useRef<HTMLDivElement>(null)
  const starTime = useRef<HTMLDivElement>(null)
  const starTimeText = useRef<HTMLSpanElement>(null)
  const dim = useRef<HTMLDivElement>(null)
  const spot = useRef<HTMLDivElement>(null)
  const line = useRef<SVGLineElement>(null)
  const card = useRef<HTMLDivElement>(null)
  const stepRef = useRef<CoachStep | null>(step)
  stepRef.current = step

  useEffect(() => {
    if (!on) return
    let raf = 0
    let lastWord = ''
    let lastTag = ''
    let lastTime = ''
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

      // The hold tag, just above the green ring.
      const t = tag.current
      if (t) {
        const info = L.tagHold >= 0 ? tagFor(L.tagHold, L.tagJump) : null
        t.style.opacity = info ? '1' : '0'
        if (info) {
          t.style.transform = `translate(${Math.round(L.tagX)}px, ${Math.round(L.tagY - 26)}px) translate(-50%, -100%)`
          const key = `${info.kind}|${info.name}|${info.note}`
          if (key !== lastTag) {
            lastTag = key
            t.dataset.kind = info.kind
            if (tagName.current) tagName.current.textContent = info.name
            if (tagNote.current) tagNote.current.textContent = info.note
            if (tagPips.current) tagPips.current.dataset.effort = String(info.effort)
          }
        }
      }

      // The 3 stars.
      if (starTop.current) starTop.current.dataset.state = L.done ? 'got' : 'todo'
      if (starFall.current) starFall.current.dataset.state = L.falls > 0 ? 'lost' : L.done ? 'got' : 'todo'
      if (starTime.current && starTimeText.current) {
        const left = L.par - L.time
        starTime.current.dataset.state = left < 0 ? 'lost' : L.done ? 'got' : left < 10 ? 'hurry' : 'todo'
        const txt = left < 0 ? 'Too slow' : `Star time ${Math.ceil(left)} s`
        if (txt !== lastTime) { starTimeText.current.textContent = txt; lastTime = txt }
      }

      // The coach's spotlight: where its card points.
      const st = stepRef.current
      // rx, ry: the spotlight's half size (a circle on the wall, a rounded box round a HUD part).
      let px = 0, py = 0, rx = 0, ry = 0, show = false, box = false
      if (st) {
        const k = st.target.kind
        if ((k === 'hold' || k === 'aim') && L.coachOn) { px = L.coachX; py = L.coachY; rx = ry = 36; show = true }
        else if (k === 'grip' && L.visible) { px = L.x; py = L.y; rx = ry = 44; show = true }
        else if ((k === 'height' || k === 'stars') && (k === 'height' ? bar.current : stars.current)) {
          const b = (k === 'height' ? bar.current! : stars.current!).getBoundingClientRect()
          px = b.left + b.width / 2; py = b.top + b.height / 2; rx = b.width / 2 + 10; ry = b.height / 2 + 10; show = true; box = true
        }
      }
      if (dim.current) {
        dim.current.style.opacity = st?.freeze ? '1' : '0'
        dim.current.style.setProperty('--x', `${Math.round(show ? px : -999)}px`)
        dim.current.style.setProperty('--y', `${Math.round(show ? py : -999)}px`)
        // The ellipse that fits round the box, a little bigger.
        dim.current.style.setProperty('--rx', `${Math.round(Math.max(rx, 1) * (box ? 1.45 : 1.1))}px`)
        dim.current.style.setProperty('--ry', `${Math.round(Math.max(ry, 1) * (box ? 1.45 : 1.1))}px`)
      }
      if (spot.current) {
        const sp = spot.current
        sp.style.opacity = show ? '1' : '0'
        sp.style.transform = `translate(${Math.round(px)}px, ${Math.round(py)}px) translate(-50%, -50%)`
        sp.style.width = `${Math.round(rx * 2)}px`
        sp.style.height = `${Math.round(ry * 2)}px`
        sp.style.borderRadius = box ? '18px' : '50%'
      }
      if (line.current) {
        const c = card.current?.getBoundingClientRect()
        line.current.style.opacity = show && c ? '1' : '0'
        if (show && c) {
          // From the card's edge nearest the target to the spotlight's rim.
          const cx = Math.max(c.left + 24, Math.min(c.right - 24, px)), cy = py < c.top ? c.top : c.bottom
          const dx = px - cx, dy = py - cy, d = Math.hypot(dx, dy) || 1
          const ux = dx / d, uy = dy / d
          const rim = box ? Math.min(Math.abs(ux) > 1e-3 ? rx / Math.abs(ux) : Infinity, Math.abs(uy) > 1e-3 ? ry / Math.abs(uy) : Infinity) : rx
          const ex = px - ux * (rim + 6), ey = py - uy * (rim + 6)
          line.current.setAttribute('x1', String(Math.round(cx))); line.current.setAttribute('y1', String(Math.round(cy)))
          line.current.setAttribute('x2', String(Math.round(ex))); line.current.setAttribute('y2', String(Math.round(ey)))
        }
      }
    }
    loop()
    return () => cancelAnimationFrame(raf)
  }, [on, height])

  if (!on) return null
  return (
    <>
      <div className="climb-coach-dim" ref={dim} aria-hidden="true" />
      <div className="climb-grip" ref={ring} aria-label="Grip" data-tone="ok">
        <svg viewBox="0 0 64 64" width="64" height="64" aria-hidden="true">
          <circle className="climb-grip-track" cx="32" cy="32" r={R} />
          <circle className="climb-grip-arc" ref={arc} cx="32" cy="32" r={R} strokeDasharray={C} transform="rotate(-90 32 32)" />
        </svg>
        <span className="climb-grip-word" ref={label}>100</span>
      </div>
      <div className="climb-tag" ref={tag} aria-live="polite">
        <span className="climb-tag-name" ref={tagName} />
        <span className="climb-tag-note" ref={tagNote} />
        <span className="climb-tag-pips" ref={tagPips} aria-hidden="true"><i /><i /><i /></span>
      </div>
      <div className="climb-stars" ref={stars} aria-label="Three stars">
        <div className="climb-star" ref={starTop} data-state="todo"><b>★</b><span>Reach the top</span></div>
        <div className="climb-star" ref={starFall} data-state="todo"><b>★</b><span>No falls</span></div>
        <div className="climb-star" ref={starTime} data-state="todo"><b>★</b><span ref={starTimeText}>Star time</span></div>
      </div>
      <aside className="climb-height" ref={bar} aria-label="Height on the route">
        <span className="climb-height-top">Top · {Math.round(height)} m</span>
        <div className="climb-height-track">
          <div className="climb-height-fill" ref={fill} />
          {rests.map((y, i) => (
            <span key={i} className="climb-height-rest" style={{ bottom: `${(y / Math.max(1, height)) * 100}%` }} title="Rest ledge" />
          ))}
          <div className="climb-height-you" ref={you}><span ref={metres}>0 m</span></div>
        </div>
        <span className="climb-height-foot">Start</span>
      </aside>
      <div className="climb-coach-spot" ref={spot} aria-hidden="true" />
      <svg className="climb-coach-line" aria-hidden="true"><line ref={line} x1="0" y1="0" x2="0" y2="0" /></svg>
      {step && <CoachCard step={step} cardRef={card} />}
    </>
  )
}

/** {reach}, {stick} and {chalk} in a coach line, as the key you'd press now. */
function CoachText({ text }: { text: string }) {
  const pad = useWorld((s) => !!s.gamepad)
  const keys: Record<string, ReactNode> = {
    reach: pad ? <PadGlyph b="A" /> : <kbd className="keycap">Space</kbd>,
    stick: pad ? <kbd className="keycap">L stick</kbd> : <kbd className="keycap">WASD</kbd>,
    chalk: pad ? <PadGlyph b="X" /> : <kbd className="keycap">C</kbd>,
  }
  return <>{text.split(/(\{\w+\})/).map((p, i) => { const m = /^\{(\w+)\}$/.exec(p); return <Fragment key={i}>{m && keys[m[1]] ? keys[m[1]] : p}</Fragment> })}</>
}

function CoachCard({ step, cardRef }: { step: CoachStep; cardRef: React.RefObject<HTMLDivElement | null> }) {
  // Up top when it points low (the grip ring, the wall below), else low on the screen.
  const where = step.target.kind === 'stars' ? 'low' : 'mid'
  return (
    <div className={`climb-coach climb-coach--${where}${step.freeze ? ' is-frozen' : ''}`} ref={cardRef} role="dialog" aria-label={step.title} key={step.id}>
      <div className="climb-coach-head">
        {step.n ? <span className="climb-coach-count">Lesson {step.n} of {step.of}</span> : <span className="climb-coach-count">Tip</span>}
        {step.freeze && <span className="climb-coach-paused">Clock stopped</span>}
      </div>
      <h3 className="climb-coach-title">{step.title}</h3>
      <p className="climb-coach-text"><CoachText text={step.text} /></p>
      {step.n ? <div className="climb-coach-dots" aria-hidden="true">{Array.from({ length: step.of ?? 0 }, (_, i) => <i key={i} className={i < step.n! ? 'is-on' : ''} />)}</div> : null}
    </div>
  )
}
