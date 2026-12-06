import { useEffect, useState } from 'react'
import { useActivityHud, formatValue, dismissResult } from '../games/activities'
import './hud/games.css'

/**
 * Mini-game HUD (src/games/activities.ts): the panel top left while a game runs
 * (name, clock, score, best), the big countdown, short callouts ("+10",
 * "Gate 3/8") and the results card at the end.
 */
export function ActivityPanel() {
  const h = useActivityHud()
  const spec = { scoring: h.scoring, units: h.units }
  return (
    <>
      {h.phase && (
        <section className="minigame" aria-label={h.name}>
          <div className="minigame-name">{h.name}</div>
          <div className="minigame-row">
            <span className="minigame-clock">
              {h.timeLeft !== null && h.scoring === 'points' ? formatClock(h.timeLeft) : formatClock(h.clock)}
            </span>
            {h.scoring === 'points' && <span className="minigame-score">{formatValue(spec, h.score)}</span>}
          </div>
          {h.status && <div className="minigame-status">{h.status}</div>}
          {h.best !== null && <div className="minigame-best">Best {formatValue(spec, h.best)}</div>}
        </section>
      )}
      {h.phase === 'countdown' && h.countdown > 0 && <div className="minigame-countdown" key={h.countdown}>{h.countdown}</div>}
      <Callout text={h.callout} at={h.calloutAt} />
      {h.result && <ResultCard />}
    </>
  )
}

function formatClock(s: number) {
  const m = Math.floor(s / 60)
  const sec = s - m * 60
  return m ? `${m}:${sec.toFixed(1).padStart(4, '0')}` : `${sec.toFixed(1)}`
}

function Callout({ text, at }: { text: string; at: number }) {
  const [shown, setShown] = useState('')
  useEffect(() => {
    if (!text) return setShown('')
    setShown(text)
    const t = setTimeout(() => setShown(''), 1100)
    return () => clearTimeout(t)
  }, [text, at])
  return shown ? <div className="minigame-callout" key={at}>{shown}</div> : null
}

function ResultCard() {
  const r = useActivityHud((s) => s.result)!
  // Two plain selectors: an object selector makes a new object every read, and React loops forever.
  const scoring = useActivityHud((s) => s.scoring)
  const units = useActivityHud((s) => s.units)
  const spec = { scoring, units }
  useEffect(() => {
    const t = setTimeout(dismissResult, 7000)
    return () => clearTimeout(t)
  }, [r])
  return (
    <section className={`minigame-result ${r.newBest ? 'is-best' : ''}`} role="status" onClick={dismissResult}>
      <div className="minigame-name">{r.name}</div>
      <div className="minigame-result-value">{r.completed ? formatValue(spec, r.value) : 'Not finished'}</div>
      {r.newBest ? <div className="minigame-result-best">New best!</div>
        : r.best !== null && <div className="minigame-best">Best {formatValue(spec, r.best)}</div>}
      <div className="minigame-result-hint">{r.blurb}</div>
    </section>
  )
}
