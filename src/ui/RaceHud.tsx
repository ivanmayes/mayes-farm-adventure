/**
 * The race HUD, top centre under the compass while a race runs: a pip per gate on this lap
 * (next one gold), a strip showing how far round you and your best run's ghost are, and a
 * big split at each gate (green ahead of your best, red behind). Data: games/race/raceHud.ts.
 */
import { useEffect, useState } from 'react'
import { useRaceHud } from '../games/race/raceHud'

const FLASH_MS = 1800

export function RaceHud() {
  const on = useRaceHud((s) => s.on)
  const perLap = useRaceHud((s) => s.perLap)
  const laps = useRaceHud((s) => s.laps)
  const lap = useRaceHud((s) => s.lap)
  const next = useRaceHud((s) => s.next)
  const you = useRaceHud((s) => s.you)
  const ghost = useRaceHud((s) => s.ghost)
  if (!on) return <RaceFlash />
  return (
    <>
      <section className="race-hud" aria-label="Race progress">
        <div className="race-pips">
          {laps > 1 && <span className="race-lap">Lap {Math.min(lap + 1, laps)}/{laps}</span>}
          {Array.from({ length: perLap }, (_, i) => (
            <span key={i} className={`race-pip ${i < next ? 'is-done' : i === next ? 'is-next' : ''}`} />
          ))}
        </div>
        <div className="race-track" role="presentation">
          <div className="race-fill" style={{ width: `${you * 100}%` }} />
          {ghost !== null && <span className="race-dot is-ghost" style={{ left: `${ghost * 100}%` }} title="Your best" />}
          <span className="race-dot is-you" style={{ left: `${you * 100}%` }} />
        </div>
      </section>
      <RaceFlash />
    </>
  )
}

/** The split at the last gate, for a moment. */
function RaceFlash() {
  const f = useRaceHud((s) => s.flash)
  const [, tick] = useState(0)
  useEffect(() => {
    if (!f) return
    const id = window.setTimeout(() => tick((n) => n + 1), FLASH_MS + 50)
    return () => window.clearTimeout(id)
  }, [f])
  if (!f || performance.now() - f.at > FLASH_MS) return null
  return (
    <div className={`race-flash is-${f.tone}`} key={f.at} role="status">
      <div className="race-flash-label">{f.label}</div>
      <div className="race-flash-value">{f.value}</div>
    </div>
  )
}
