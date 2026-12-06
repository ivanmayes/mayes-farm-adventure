import { useEffect, useState } from 'react'
import { DERBY_ID, fishingPrompt, useFishingHud } from '../games/fishing/fishing'
import { MODES, SPECIES } from '../games/fishing/species'
import { useActivityHud } from '../games/activities'
import { useWorld } from '../world/store'

/**
 * The fishing panel, top left while you hold the rod (src/games/fishing/):
 * the mode, what to press now, the line tension while a fish fights (a marked
 * danger notch near the top, and it shakes in there, so colour isn't the only
 * cue), what just happened, and in free fishing the journal of best sizes.
 */
export function FishingPanel() {
  const h = useFishingHud()
  const pad = useWorld((s) => !!s.gamepad)
  const derby = useActivityHud((s) => s.id === DERBY_ID)
  const message = useMessage(h.message, h.messageUntil)
  if (!h.rod) return null
  const fight = h.state === 'fight'
  const danger = h.tension >= 0.85
  return (
    <section className="fishing" aria-label="Fishing">
      <div className="minigame-name">Fishing · <span className={`fishing-mode is-${h.mode}`}>{MODES[h.mode].name}</span></div>
      <div className="fishing-prompt">{fishingPrompt(h.state, pad, h.mode)}</div>
      {fight && (
        <div className={`fishing-tension ${danger ? 'is-danger' : ''}`} role="meter" aria-label="Line tension" aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(h.tension * 100)}>
          <div className="fishing-tension-notch" />
          <div className="fishing-tension-fill" style={{ width: `${Math.min(100, h.tension * 100)}%` }} />
        </div>
      )}
      {message && <div className="fishing-message" role="status">{message}</div>}
      {!derby && h.state === 'idle' && (
        <ul className="fishing-journal" aria-label={`Fishing journal, ${MODES[h.mode].name}`}>
          <li className="fishing-journal-title">Best sizes · {MODES[h.mode].name}</li>
          {SPECIES.map((s) => {
            const e = h.journal[s.id]
            return (
              <li key={s.id} title={`Bites best: ${s.best}`}>
                <span>{e ? s.name : '???'}</span>
                <span className="fishing-journal-best">{e ? `${e.best} in · ×${e.count}` : s.best}</span>
              </li>
            )
          })}
        </ul>
      )}
    </section>
  )
}

/** The message while it's fresh; re-renders once when it expires. */
function useMessage(text: string, until: number) {
  const [, tick] = useState(0)
  useEffect(() => {
    const left = until - performance.now()
    if (left <= 0) return
    const t = setTimeout(() => tick((n) => n + 1), left + 20)
    return () => clearTimeout(t)
  }, [text, until])
  return until > performance.now() ? text : ''
}
