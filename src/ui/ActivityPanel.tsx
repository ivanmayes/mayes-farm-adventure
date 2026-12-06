import { useEffect, useState } from 'react'
import { useActivityHud, formatValue, dismissResult, quitActivity, briefingSpec, bestFor, confirmBriefing, closeBriefing, QUIT_CONTROL, type GameControl } from '../games/activities'
import { BOUNCE_CONTROLS } from '../games/trampoline/controls'
import { FISHING_CONTROLS, useFishingHud } from '../games/fishing/fishing'
import { FishingPanel } from './FishingPanel'
import { useWorld } from '../world/store'
import './hud/games.css'

/**
 * Mini-game HUD (src/games/activities.ts): the panel top left while a game runs
 * (name, clock, score, best), the big countdown, short callouts ("+10",
 * "Gate 3/8"), the start card before a game and the results card at the end.
 * The fishing panel stacks under the game panel while you hold the rod.
 */
export function ActivityPanel() {
  const h = useActivityHud()
  const bouncing = useWorld((s) => s.bouncing && s.mode === 'walk')
  const fishing = useFishingHud((s) => s.rod)
  const spec = { scoring: h.scoring, units: h.units }
  return (
    <>
      <div className="minigame-col">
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
      <FishingPanel />
      </div>
      {h.phase === 'countdown' && h.countdown > 0 && <div className="minigame-countdown" key={h.countdown}>{h.countdown}</div>}
      <Callout text={h.callout} at={h.calloutAt} />
      <GameKeys controls={h.controls.length ? h.controls : bouncing ? BOUNCE_CONTROLS : fishing ? FISHING_CONTROLS : []} />
      {h.result && <ResultCard />}
      {h.briefing && <StartCard key={h.briefing} />}
    </>
  )
}

/**
 * The keys for what you're doing, bottom left: the running game's (quit last,
 * and clickable) or the trampoline's while you bounce. Gamepad names when one is in use.
 */
function GameKeys({ controls }: { controls: GameControl[] }) {
  const pad = useWorld((s) => !!s.gamepad)
  if (!controls.length) return null
  return (
    <section className="minigame-keys" aria-label="Game controls">
      {controls.map((c) => {
        const k = <kbd className="keycap">{pad ? c.pad : c.key}</kbd>
        return c.label === 'quit game'
          ? <button key={c.label} type="button" className="minigame-key is-quit" onClick={quitActivity}>{k}{c.label}</button>
          : <div key={c.label} className="minigame-key">{k}{c.label}</div>
      })}
    </section>
  )
}

/**
 * The card you get at a start ring before anything begins: what the game is,
 * how to win, the rules, its keys and your best. Start (E, Enter, pad A) or
 * Cancel (R, Esc, pad B); Games.tsx handles the game keys, this the Enter/Esc.
 */
function StartCard() {
  const spec = briefingSpec()
  const pad = useWorld((s) => !!s.gamepad)
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.code === 'Enter' || e.code === 'NumpadEnter') confirmBriefing()
      else if (e.code === 'Escape') closeBriefing()
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [])
  if (!spec) return null
  const best = bestFor(spec.id)
  const length = spec.duration === undefined ? null
    : spec.scoring === 'points' ? `${formatDuration(spec.duration)} to score` : `${formatDuration(spec.duration)} limit`
  const win = spec.scoring === 'time' ? 'Fastest time is your best' : 'Most points is your best'
  const controls = [...(spec.controls ?? []), QUIT_CONTROL]
  return (
    <div className="minigame-card-backdrop">
      <section className="minigame-card" role="dialog" aria-modal="true" aria-labelledby="minigame-card-title">
        <h2 id="minigame-card-title" className="minigame-card-title">{spec.name}</h2>
        <p className="minigame-card-blurb">{spec.blurb}</p>
        {spec.goal && (
          <div className="minigame-card-block">
            <h3>How to win</h3>
            <p>{spec.goal}</p>
          </div>
        )}
        {spec.rules?.length ? (
          <div className="minigame-card-block">
            <h3>Rules</h3>
            <ul>{spec.rules.map((r) => <li key={r}>{r}</li>)}</ul>
          </div>
        ) : null}
        <div className="minigame-card-block">
          <h3>Controls</h3>
          <ul className="minigame-card-keys">
            {controls.map((c) => <li key={c.label}><kbd className="keycap">{pad ? c.pad : c.key}</kbd>{c.label}</li>)}
          </ul>
        </div>
        <div className="minigame-card-score">
          {[length, win, best !== null ? `Your best: ${formatValue(spec, best)}` : 'No best yet'].filter(Boolean).join(' · ')}
        </div>
        <div className="minigame-card-buttons">
          <button type="button" className="minigame-card-cancel" onClick={closeBriefing}>
            <kbd className="keycap">{pad ? 'B' : 'Esc'}</kbd>Cancel
          </button>
          <button type="button" className="minigame-card-start" onClick={confirmBriefing} autoFocus>
            <kbd className="keycap">{pad ? 'A' : 'E'}</kbd>Start
          </button>
        </div>
      </section>
    </div>
  )
}

function formatDuration(s: number) {
  return s >= 60 && s % 60 === 0 ? `${s / 60} minute${s === 60 ? '' : 's'}` : `${s} seconds`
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
