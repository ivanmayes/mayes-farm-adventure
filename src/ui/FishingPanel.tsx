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
  // While a fish is on or in your hands, the big centre stage shows what's happening (FishingStage).
  const staged = h.state === 'bite' || h.state === 'fight' || h.state === 'landed'
  return (
    <section className="fishing" aria-label="Fishing">
      <div className="minigame-name">Fishing · <span className={`fishing-mode is-${h.mode}`}>{MODES[h.mode].name}</span></div>
      {!staged && <div className="fishing-prompt">{fishingPrompt(h.state, pad, h.mode)}</div>}
      {message && !staged && <div className="fishing-message" role="status">{message}</div>}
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

/**
 * The big centre-screen fishing stage, so it's obvious what is happening:
 * on a bite, what to press; in the fight, a wide tension bar, how much line
 * is out, and a flashing warning when the fish runs; then the catch card.
 */
export function FishingStage() {
  const h = useFishingHud()
  const pad = useWorld((s) => !!s.gamepad)
  const derby = useActivityHud((s) => s.id === DERBY_ID)
  if (!h.rod) return null
  if (h.state === 'landed' && h.caught) return <CatchCard pad={pad} derby={derby} />
  if (h.state !== 'bite' && h.state !== 'fight') return null
  const danger = h.tension >= 0.85
  const hookKey = pad ? 'A' : 'Space'
  const reelKey = pad ? 'RT' : 'click'
  let say: string, tone = ''
  if (h.state === 'bite') {
    say = MODES[h.mode].autoHook > 0 ? 'A bite!' : `Hook it! ${hookKey}`
    tone = 'is-bite'
  } else if (h.running) {
    say = h.mode === 'helper' ? "It's running!" : "It's running! Let go!"
    tone = 'is-run'
  } else if (danger) {
    say = 'Ease off!'
    tone = 'is-danger'
  } else say = `Reel it in! Hold ${reelKey}`
  return (
    <section className={`fishing-stage ${tone}`} aria-label="Fish on the line">
      <div className="fishing-stage-say" role="status" key={tone}>{say}</div>
      {h.state === 'fight' && (
        <>
          <div className={`fishing-tension ${danger ? 'is-danger' : h.tension >= 0.65 ? 'is-warm' : ''}`} role="meter" aria-label="Line tension" aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(h.tension * 100)}>
            <div className="fishing-tension-notch" />
            <div className="fishing-tension-fill" style={{ width: `${Math.min(100, h.tension * 100)}%`, background: tensionColour(h.tension) }} />
          </div>
          <div className="fishing-stage-row">
            <span>Line tension</span>
            <span>{h.distance} m out</span>
          </div>
        </>
      )}
    </section>
  )
}

/** Green while it's easy, through yellow, to red at the snapping point. */
function tensionColour(t: number) {
  const k = Math.min(1, Math.max(0, (t - 0.4) / 0.5))
  return `hsl(${Math.round(110 - 105 * k)} ${Math.round(48 + 30 * k)}% ${Math.round(62 - 8 * k)}%)`
}

/** The catch, big: what it is, how long, how heavy, and a new best in gold. */
function CatchCard({ pad, derby }: { pad: boolean; derby: boolean }) {
  const c = useFishingHud((s) => s.caught)!
  const [a, b] = c.species.len
  const size = b > a ? (c.length - a) / (b - a) : 0.5
  const word = !c.scores ? 'Look what you found!' : size > 0.85 ? 'A monster!' : size > 0.6 ? 'A big one!' : size > 0.3 ? 'Nice catch!' : 'A little one!'
  return (
    <section className={`fishing-catch ${c.newBest ? 'is-best' : ''}`} aria-label="Your catch" role="status">
      {c.newBest && <div className="fishing-catch-ribbon">New best!</div>}
      <div className="fishing-catch-word">{word}</div>
      <div className="fishing-catch-name">{c.species.name}</div>
      <div className="fishing-catch-size">
        {c.length}<span className="fishing-catch-unit"> in</span>
        {c.weight > 0 && c.scores && <span className="fishing-catch-weight">{c.weight} lb</span>}
      </div>
      {derby && <div className="fishing-catch-note">{c.scores ? `+${Math.round(c.length)} in for the derby` : 'No derby points for that one'}</div>}
      <div className="fishing-catch-hint">{pad ? 'A' : 'Space'} to put it away</div>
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
