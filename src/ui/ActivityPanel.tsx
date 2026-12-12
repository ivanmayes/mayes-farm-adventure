import { useEffect, useState } from 'react'
import { useActivityHud, formatValue, dismissResult, playAgain, quitActivity, briefingSpec, bestFor, bestsByLevel, boardFor, setCardLevel, confirmBriefing, closeBriefing, cycleCardOption, groupMembers, openBriefing, playsTogether, QUIT_CONTROL, type GameControl } from '../games/activities'
import { others, useNet } from '../net/roster'
import { LOBBY_JOIN_S } from '../net/protocol'
import { Icon } from './hud/Icon'
import { BOUNCE_CONTROLS } from '../games/trampoline/controls'
import { FISHING_CONTROLS, useFishingHud } from '../games/fishing/fishing'
import { FishingPanel, FishingStage } from './FishingPanel'
import { DEEP_CONTROLS, MOLE_CONTROLS } from '../games/mole/controls'
import { useRockHud } from '../games/rocks/rocks'
import { ROCK_CONTROLS, HEAVE_CONTROLS } from '../games/rocks/controls'
import { gameTimeout } from '../debug/clock'
import { ordinal, type ScoreRow } from '../games/scoreboard'
import { playerName } from '../games/players'
import { confettiPieces, useCelebration } from '../games/celebrate'
import { useWorld } from '../world/store'
import { animalControls, ANIMALS_BUTTON, BACK_TO_YOU, GET_OFF } from '../animals/controls'
import { becomeHuman, openPicker } from '../animals/state'
import { isAnimalId } from '../animals/animals'
import { PadGlyph } from './hud/MapScreen'
import { player } from '../player/motor'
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
  const animal = useWorld((s) => (s.mode === 'walk' ? s.animal : null))
  const fishing = useFishingHud((s) => s.rod)
  const moleMode = useWorld((s) => s.mole)
  const rocks = useRockHud((s) => s.holding)
  const spec = { scoring: h.scoring, units: h.units, decimals: h.decimals }
  return (
    <>
      <div className="minigame-col">
      {h.phase && (
        <section className="minigame" aria-label={h.name}>
          <div className="minigame-name">{h.name}{h.levelName && <span className="minigame-level"> · {h.levelName}</span>}</div>
          {!h.scoreless && (
            <div className="minigame-row">
              <span className="minigame-clock">
                {h.timeLeft !== null && h.scoring === 'points' ? formatClock(h.timeLeft) : formatClock(h.clock)}
              </span>
              {h.scoring === 'points' && <span className="minigame-score">{formatValue(spec, h.score)}</span>}
            </div>
          )}
          {h.status && <div className="minigame-status">{h.status}</div>}
          {h.meter && (
            <div className={`minigame-meter${h.meter.hot ? ' is-hot' : ''}${h.meter.fill >= 1 ? ' is-full' : ''}`} aria-label={h.meter.label}>
              <div className="minigame-meter-fill" style={{ transform: `scaleX(${Math.min(1, Math.max(0, h.meter.fill))})` }} />
              <span className="minigame-meter-label">{h.meter.label}</span>
            </div>
          )}
          {h.mission && (
            <div className={`minigame-mission${h.mission.done >= h.mission.total ? ' is-done' : ''}`} key={h.mission.done >= h.mission.total ? 'done' : 'todo'}>
              <span className="minigame-mission-mark">{h.mission.done >= h.mission.total ? '✓' : '★'}</span>
              {h.mission.text} <strong>{Math.min(h.mission.done, h.mission.total)}/{h.mission.total}</strong>
            </div>
          )}
          {h.chase && <div className={`minigame-chase${h.chaseWon ? ' is-won' : ''}`} key={h.chaseWon ? 'won' : 'chase'}>{h.chase}</div>}
          {!h.scoreless && (h.best !== null || h.levelName) && (
            <div className="minigame-best">
              {h.levelName ? `${h.levelName} best ` : 'Best '}{h.best !== null ? formatValue(spec, h.best) : '–'}
            </div>
          )}
        </section>
      )}
      <FishingPanel />
      </div>
      <FishingStage />
      {h.phase === 'countdown' && h.countdown > 0 && <div className="minigame-countdown" key={h.countdown}>{h.countdown}</div>}
      <Callout text={h.callout} at={h.calloutAt} />
      <GameKeys controls={h.controls.length ? h.controls : moleMode === 'deep' ? DEEP_CONTROLS : moleMode ? MOLE_CONTROLS : bouncing ? BOUNCE_CONTROLS : rocks === 'flat' ? ROCK_CONTROLS : rocks === 'big' ? HEAVE_CONTROLS : isAnimalId(animal) ? animalControls(animal) : fishing ? FISHING_CONTROLS : []} />
      {h.result && <ResultCard />}
      <Confetti />
      {h.briefing && <StartCard key={h.briefing} />}
    </>
  )
}

/**
 * The keys for what you're doing, bottom left: the running game's (quit last,
 * and clickable) or the trampoline's while you bounce. Gamepad names when one is in use.
 */
/** Strip entries you can also click or tap: quitting a game, and changing back or picking an animal in free play. */
const STRIP_BUTTONS: Record<string, () => void> = {
  'quit game': quitActivity,
  [BACK_TO_YOU]: becomeHuman,
  [GET_OFF]: becomeHuman,
  [ANIMALS_BUTTON]: openPicker,
}

function GameKeys({ controls }: { controls: GameControl[] }) {
  const pad = useWorld((s) => !!s.gamepad)
  if (!controls.length) return null
  return (
    <section className="minigame-keys" aria-label="Game controls">
      {controls.map((c) => {
        const k = <kbd className="keycap">{pad ? c.pad : c.key}</kbd>
        const click = STRIP_BUTTONS[c.label]
        return click
          ? <button key={c.label} type="button" className={`minigame-key${c.label === "quit game" ? " is-quit" : ""}`} onClick={click}>{k}{c.label}</button>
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
  useActivityHud((s) => s.cardTick) // redraw when X changes the option row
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
  const levels = spec.difficulty && !spec.scoreless ? bestsByLevel(spec) : null
  const length = spec.duration === undefined ? null
    : spec.scoring === 'points' ? `${formatDuration(spec.duration)} to score` : `${formatDuration(spec.duration)} limit`
  const win = spec.scoring === 'time' ? 'Fastest time is your best' : spec.units === 'm' ? 'Furthest is your best' : 'Most points is your best'
  const controls = [...(spec.controls ?? []), QUIT_CONTROL]
  const tabs = spec.group ? groupMembers(spec.group.id) : []
  const score = spec.scoreless ? ['Just for fun: no score'] : levels ? [length, win] : [length, win, best !== null ? `Your best: ${formatValue(spec, best)}` : 'No best yet']
  return (
    <div className="minigame-card-backdrop">
      <section className="minigame-card" role="dialog" aria-modal="true" aria-labelledby="minigame-card-title">
        {tabs.length > 1 && (
          <div className="minigame-card-tabs" role="tablist" aria-label={spec.group!.name}>
            <kbd className="keycap">{pad ? 'LB' : '←'}</kbd>
            {tabs.map((t) => (
              <button key={t.id} type="button" role="tab" aria-selected={t === spec} className={`minigame-card-tab${t === spec ? ' is-on' : ''}`}
                onClick={() => openBriefing(t.id)}>{t.group!.tab}</button>
            ))}
            <kbd className="keycap">{pad ? 'RB' : '→'}</kbd>
          </div>
        )}
        <h2 id="minigame-card-title" className="minigame-card-title">{spec.name}</h2>
        {playsTogether(spec) && <TogetherBadge race={spec.multiplayer === 'race'} />}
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
        {levels ? (
          <div className="minigame-card-block minigame-board" role="radiogroup" aria-label={spec.difficulty!.label}>
            <h3>
              <span>{spec.difficulty!.label}</span>
              <span className="minigame-board-keys"><kbd className="keycap">X</kbd><kbd className="keycap">{pad ? 'D-pad' : '↑↓'}</kbd>change</span>
            </h3>
            {levels.map((l) => {
              const rows = boardFor(spec, l.level)
              const top = rows[0]
              return (
                <div key={l.level} className={`minigame-board-level-wrap${l.current ? ' is-on' : ''}`}>
                  <button type="button" role="radio" aria-checked={l.current}
                    className={`minigame-board-row${l.current ? ' is-on' : ''}`} onClick={() => setCardLevel(l.level!)}>
                    <span className="minigame-board-level">{l.name}</span>
                    <span className="minigame-board-best">
                      {top ? <>{formatValue(spec, top.value)}<span className="minigame-board-holder"> {top.name}</span></> : 'no record yet'}
                    </span>
                  </button>
                  {l.current && rows.length > 1 && <BoardRows rows={rows.slice(1, 3)} start={2} spec={spec} />}
                </div>
              )
            })}
          </div>
        ) : !spec.scoreless && !spec.difficulty ? (
          <div className="minigame-card-block minigame-board">
            <h3><span>Farm records</span></h3>
            {boardFor(spec, null).length ? <BoardRows rows={boardFor(spec, null).slice(0, 3)} start={1} spec={spec} /> : <p>No records yet. Be the first!</p>}
          </div>
        ) : spec.difficulty && spec.scoreless ? (
          <button type="button" className="minigame-card-option" onClick={() => cycleCardOption()}>
            <kbd className="keycap">X</kbd>{spec.difficulty.label}: <strong>{spec.difficulty.levels.find((l) => l.id === spec.difficulty!.current())?.name}</strong>
          </button>
        ) : null}
        {!levels && spec.cardOption && (
          <button type="button" className="minigame-card-option" onClick={() => cycleCardOption()}>
            <kbd className="keycap">X</kbd>{spec.cardOption.label}: <strong>{spec.cardOption.value()}</strong>
          </button>
        )}
        <div className="minigame-card-score">{score.filter(Boolean).join(' · ')}</div>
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

/** On a game you can play with others: says so, and who on the farm could join. */
function TogetherBadge({ race }: { race: boolean }) {
  const n = useNet((s) => (s.connected ? others(s).length : 0))
  const how = n > 0
    ? `${n === 1 ? '1 other player is' : `${n} other players are`} on the farm. Start, and anyone who presses E at this ring in the next ${LOBBY_JOIN_S} seconds races with you.`
    : race ? 'When others join the farm, they can race you here, each on their own ride.' : 'When others join the farm, they can race you here, each with their own drone.'
  return (
    <p className="minigame-card-together">
      <span className="minigame-card-together-tag"><Icon name="users" size={14} />Play together</span>
      <span>{how}</span>
    </p>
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
    return gameTimeout(() => setShown(''), 1100)
  }, [text, at])
  return shown ? <div className="minigame-callout" key={at}>{shown}</div> : null
}

function ResultCard() {
  const r = useActivityHud((s) => s.result)!
  // Two plain selectors: an object selector makes a new object every read, and React loops forever.
  const scoring = useActivityHud((s) => s.scoring)
  const units = useActivityHud((s) => s.units)
  const decimals = useActivityHud((s) => s.decimals)
  const spec = { scoring, units, decimals }
  const pad = useWorld((s) => !!s.gamepad)
  useEffect(() => {
    return gameTimeout(dismissResult, r.unlocked.length ? 11000 : r.rank ? 9000 : 7000)
  }, [r])
  const medal = r.rank && r.rank <= 3 ? ` is-medal-${r.rank}` : ''
  const lv = r.levelName ? `${r.levelName} ` : ''
  const headline = !r.completed || !r.rank ? null
    : r.record ? `New farm record${r.levelName ? ` on ${r.levelName}` : ''}!`
    : r.personalBest ? `${ordinal(r.rank)} place${r.levelName ? ` on ${r.levelName}` : ''}!`
    : null
  return (
    <section className={`minigame-result ${r.newBest || r.record ? 'is-best' : ''} ${r.badge ? 'has-medal' : ''}`} role="status" onClick={dismissResult}>
      {r.badge && <div className={`minigame-result-medal is-${r.badge}`} aria-label={`${r.badge} medal`}><span>{r.badge === 'gold' ? '1' : r.badge === 'silver' ? '2' : '3'}</span></div>}
      <div className="minigame-name">{r.name}{r.levelName && <span className="minigame-level"> · {r.levelName}</span>}</div>
      <div className="minigame-result-value">{r.completed ? formatValue(spec, r.value) : 'Not finished'}</div>
      {r.note && <div className="minigame-result-note">{r.note}</div>}
      {headline ? <div className={`minigame-result-rank${medal}`}>{r.rank && r.rank <= 3 && <span className="minigame-medal" aria-hidden="true">{r.rank}</span>}{headline}</div>
        : r.personalBest && r.completed ? <div className="minigame-result-best">New {lv}best for {r.player}!</div>
        : r.best !== null && <div className="minigame-best">{lv ? `${lv}record` : 'Record'} {formatValue(spec, r.best)}</div>}
      {r.completed && r.board.length > 0 && <BoardRows rows={r.board.slice(0, 3)} start={1} spec={spec} you={r.player} />}
      {r.unlocked.map((u, i) => (
        <div key={u.id} className="minigame-unlock" style={{ animationDelay: `${700 + i * 250}ms` }}>
          <span className="minigame-unlock-tag">Unlocked!</span>{u.name}
        </div>
      ))}
      {r.stats.length > 0 && (
        <dl className="minigame-stats">
          {r.stats.map((t, i) => (
            <div key={t.label} className="minigame-stat" style={{ animationDelay: `${300 + i * 110}ms` }}>
              <dt>{t.label}</dt>
              <dd>{t.value}</dd>
            </div>
          ))}
        </dl>
      )}
      <div className="minigame-result-actions">
        <button className="minigame-again" onClick={(e) => { e.stopPropagation(); const p = player.motor?.pos; playAgain(p ? { x: p.x, z: p.z } : undefined) }}>
          {r.retry && (pad ? <PadGlyph b="Y" /> : <kbd className="keycap">E</kbd>)} Go again
        </button>
        <button className="minigame-done" onClick={(e) => { e.stopPropagation(); dismissResult() }}>Done</button>
      </div>
      <div className="minigame-result-hint">{r.blurb}</div>
    </section>
  )
}

type Fmt = Parameters<typeof formatValue>[0]
/** A few rows of a family board: place, name, score; your row lit. */
export function BoardRows({ rows, start, spec, you = playerName() }: { rows: ScoreRow[]; start: number; spec: Fmt; you?: string }) {
  return (
    <ol className="minigame-places" start={start}>
      {rows.map((row, i) => (
        <li key={row.name} className={`minigame-place${row.name === you ? ' is-you' : ''}`} style={{ animationDelay: `${120 + i * 90}ms` }}>
          <span className="minigame-place-n">{start + i}</span>
          <span className="minigame-place-name">{row.name}</span>
          <span className="minigame-place-value">{formatValue(spec, row.value)}</span>
        </li>
      ))}
    </ol>
  )
}

/** Paper confetti raining over the results card for a new best, a podium place or a farm record. */
function Confetti() {
  const c = useCelebration()
  const [on, setOn] = useState(false)
  useEffect(() => {
    if (!c.kind || !c.n) return
    setOn(true)
    return gameTimeout(() => setOn(false), 3200)
  }, [c.n, c.kind])
  if (!on || !c.kind) return null
  return (
    <div className={`minigame-confetti is-${c.kind}`} aria-hidden="true" key={c.n}>
      {confettiPieces(c.kind, c.n).map((p) => (
        <i key={p.i} style={{
          left: `${p.x}%`, width: p.w, height: p.w * 0.45, background: p.colour,
          animationDuration: `${p.dur}s`, animationDelay: `${p.delay}s`,
          ['--drift' as string]: `${p.drift}vw`, ['--spin' as string]: `${p.spin}deg`,
        }} />
      ))}
    </div>
  )
}
