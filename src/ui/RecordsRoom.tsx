import { useEffect, useRef, useState } from 'react'
import { create } from 'zustand'
import { boardFor, formatValue, levelOf, scoredActivities, type ActivitySpec } from '../games/activities'
import { BOARD_SIZE, OLD_RECORD, lastPlayed } from '../games/scoreboard'
import { playerName } from '../games/players'
import { UNLOCKS, unlockedBy } from '../games/unlocks'
import { readPad, heldNow, BTN } from './hud/mapPad'
import { useWorld } from '../world/store'
import { sfx } from '../audio/sfx'
import './hud/games.css'

/**
 * The Records room: every game's family board on every level, in one place.
 * K (or D-pad right on the map) opens it. Up / down (D-pad, stick, arrows) picks
 * a game, LB / RB or left / right a level, B / Esc / K closes. It opens on the
 * game played last, on the level it was played on.
 */
export const useRecords = create<{ open: boolean }>(() => ({ open: false }))

export function openRecords(open = !useRecords.getState().open) {
  if (open && typeof document !== 'undefined' && document.pointerLockElement) document.exitPointerLock()
  useRecords.setState({ open })
  useWorld.setState({ uiBlocking: open })
}

/** Games in a steady order: by place, then group tab order, then name. */
function gameList(): ActivitySpec[] {
  return scoredActivities().sort((a, b) =>
    (a.place ?? '').localeCompare(b.place ?? '') || (a.group?.order ?? 0) - (b.group?.order ?? 0) || a.name.localeCompare(b.name))
}

const when = (at: number) => {
  if (!at) return ''
  const d = new Date(at), now = new Date()
  const days = Math.round((new Date(now.toDateString()).getTime() - new Date(d.toDateString()).getTime()) / 86_400_000)
  return days <= 0 ? 'today' : days === 1 ? 'yesterday' : d.toLocaleDateString(undefined, { month: 'short', day: 'numeric' })
}

export function RecordsRoom() {
  const open = useRecords((s) => s.open)
  return open ? <Room /> : null
}

function Room() {
  const games = useRef(gameList()).current
  const [gi, setGi] = useState(() => {
    const last = lastPlayed()
    const i = games.findIndex((g) => g.id === last?.id)
    return i < 0 ? 0 : i
  })
  const game = games[gi]
  const levels = game?.difficulty?.levels ?? [{ id: null as unknown as string, name: '' }]
  const [li, setLi] = useState(() => {
    const last = lastPlayed()
    const g = games[gi]
    const want = last?.id === g?.id ? last?.level : g ? levelOf(g) : null
    const i = (g?.difficulty?.levels ?? []).findIndex((l) => l.id === want)
    return i < 0 ? 0 : i
  })
  const level = game?.difficulty ? levels[Math.min(li, levels.length - 1)].id : null
  const pad = useWorld((s) => !!s.gamepad)
  const me = playerName()
  const list = useRef<HTMLOListElement>(null)

  const moveGame = (d: number) => {
    if (!games.length) return
    const ng = (gi + d + games.length) % games.length
    setGi(ng)
    // Keep the level by name where the next game has it, else its current level.
    const nl = games[ng].difficulty?.levels ?? []
    const keep = nl.findIndex((l) => l.id === level)
    const cur = nl.findIndex((l) => l.id === levelOf(games[ng]))
    setLi(keep >= 0 ? keep : Math.max(0, cur))
    sfx.tick()
  }
  const moveLevel = (d: number) => {
    if (levels.length < 2) return
    setLi((i) => (i + d + levels.length) % levels.length)
    sfx.tick()
  }
  const step = useRef({ moveGame, moveLevel })
  step.current = { moveGame, moveLevel }

  useEffect(() => {
    list.current?.querySelector('.is-on')?.scrollIntoView({ block: 'nearest' })
  }, [gi])

  // Keyboard.
  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      if (e.code === 'Escape' || e.code === 'KeyK' || e.code === 'Tab') { e.preventDefault(); openRecords(false); return }
      if (e.code === 'ArrowUp' || e.code === 'KeyW') step.current.moveGame(-1)
      else if (e.code === 'ArrowDown' || e.code === 'KeyS') step.current.moveGame(1)
      else if (e.code === 'ArrowLeft' || e.code === 'KeyA' || e.code === 'KeyQ') step.current.moveLevel(-1)
      else if (e.code === 'ArrowRight' || e.code === 'KeyD' || e.code === 'KeyE') step.current.moveLevel(1)
      else return
      e.preventDefault()
    }
    window.addEventListener('keydown', key)
    return () => window.removeEventListener('keydown', key)
  }, [])

  // Gamepad: the game's input is paused while the room is open, so poll it here.
  useEffect(() => {
    const prev = heldNow()
    let stickY = 0, stickX = 0, raf = 0
    const loop = () => {
      raf = requestAnimationFrame(loop)
      const f = readPad(prev)
      if (!f) return
      const P = f.pressed
      if (P.has(BTN.B) || P.has(BTN.START) || P.has(BTN.SELECT)) { openRecords(false); return }
      const sy = f.ly > 0.6 ? 1 : f.ly < -0.6 ? -1 : 0
      const sx = f.lx > 0.6 ? 1 : f.lx < -0.6 ? -1 : 0
      const g = (P.has(BTN.DOWN) ? 1 : 0) - (P.has(BTN.UP) ? 1 : 0) + (sy !== stickY ? sy : 0)
      const l = (P.has(BTN.RB) || P.has(BTN.RIGHT) ? 1 : 0) - (P.has(BTN.LB) || P.has(BTN.LEFT) ? 1 : 0) + (sx !== stickX ? sx : 0)
      stickY = sy
      stickX = sx
      if (g) step.current.moveGame(Math.sign(g))
      if (l) step.current.moveLevel(Math.sign(l))
    }
    raf = requestAnimationFrame(loop)
    return () => cancelAnimationFrame(raf)
  }, [])

  const rows = game ? boardFor(game, level) : []
  return (
    <div className="records-backdrop" onClick={(e) => { if (e.target === e.currentTarget) openRecords(false) }}>
      <section className="records" role="dialog" aria-modal="true" aria-labelledby="records-title">
        <header className="records-head">
          <h2 id="records-title">Records</h2>
          <span className="records-keys">
            <kbd className="keycap">{pad ? 'D-pad ↕' : '↑↓'}</kbd>game
            <kbd className="keycap">{pad ? 'LB RB' : '←→'}</kbd>level
            <kbd className="keycap">{pad ? 'B' : 'Esc'}</kbd>close
          </span>
        </header>
        {!games.length ? <p className="records-empty">No games yet.</p> : (
          <div className="records-body">
            <ol className="records-games" ref={list} aria-label="Games">
              {games.map((g, i) => {
                const top = boardFor(g, g.difficulty ? (g.difficulty.levels.find((l) => l.id === level)?.id ?? levelOf(g)) : null)[0]
                return (
                  <li key={g.id}>
                    <button type="button" className={`records-game${i === gi ? ' is-on' : ''}`} aria-current={i === gi}
                      onClick={() => step.current.moveGame(i - gi)}>
                      <span className="records-game-name">{g.name}</span>
                      <span className="records-game-top">{top ? top.name : '–'}</span>
                    </button>
                  </li>
                )
              })}
            </ol>
            <div className="records-board">
              <h3 className="records-board-title">{game.name}</h3>
              {game.difficulty && (
                <div className="records-levels" role="tablist" aria-label={game.difficulty.label}>
                  {game.difficulty.levels.map((l, i) => (
                    <button key={l.id} type="button" role="tab" aria-selected={l.id === level}
                      className={`minigame-card-tab${l.id === level ? ' is-on' : ''}`} onClick={() => { setLi(i); sfx.tick() }}>{l.name}</button>
                  ))}
                </div>
              )}
              {rows.length ? (
                <ol className="minigame-places records-places" key={`${game.id}@${level}`}>
                  {rows.map((r, i) => (
                    <li key={r.name} className={`minigame-place${r.name === me ? ' is-you' : ''}`} style={{ animationDelay: `${i * 70}ms` }}>
                      <span className="minigame-place-n">{i + 1}</span>
                      <span className="minigame-place-name">{r.name}</span>
                      <span className="minigame-place-value">{formatValue(game, r.value)}<small>{r.name === OLD_RECORD ? '' : when(r.at)}</small></span>
                    </li>
                  ))}
                  {Array.from({ length: BOARD_SIZE - rows.length }, (_, i) => (
                    <li key={`empty${i}`} className="minigame-place is-empty"><span className="minigame-place-n">{rows.length + i + 1}</span><span className="minigame-place-name">open spot</span><span /></li>
                  ))}
                </ol>
              ) : <p className="records-empty">No records yet on {game.difficulty ? levels[li]?.name : 'this game'}. Be the first!</p>}
              <p className="records-blurb">{game.blurb}</p>
            </div>
          </div>
        )}
        <footer className="records-unlocks" aria-label={`${me}'s unlocks`}>
          <span className="records-unlocks-who">{me}</span>
          {(() => {
            // Too many prizes to list now: how many are won, what was won last, and the next few to go for.
            const mine = unlockedBy(me)
            const got = UNLOCKS.filter((u) => mine.includes(u.id))
            const next = UNLOCKS.filter((u) => !mine.includes(u.id)).slice(0, 4)
            return (
              <>
                <span className="records-unlock is-got">{got.length} of {UNLOCKS.length} prizes won</span>
                {got.slice(-2).map((u) => <span key={u.id} className="records-unlock is-got">{u.name}</span>)}
                {next.map((u) => <span key={u.id} className="records-unlock" title={u.name}>🔒 {u.name}: {u.how}</span>)}
                <span className="records-unlock" title="Dressing room">{pad ? 'Wear them: Start, then Dressing room' : 'All prizes: press O'}</span>
              </>
            )
          })()}
        </footer>
      </section>
    </div>
  )
}
