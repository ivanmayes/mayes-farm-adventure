/** Racing together: the "waiting for racers" line and the placings card (src/net/lobby.ts). */
import { useEffect } from 'react'
import { dismissPlacings, useLobbyHud } from '../../net/lobby'
import './net.css'

const PLACE = ['1st', '2nd', '3rd', '4th', '5th', '6th', '7th', '8th']
const fmt = (s: number) => (s >= 60 ? `${Math.floor(s / 60)}:${(s % 60).toFixed(2).padStart(5, '0')}` : `${s.toFixed(2)} s`)

export function LobbyHud() {
  const waiting = useLobbyHud((s) => s.waiting)
  const placings = useLobbyHud((s) => s.placings)
  useEffect(() => {
    if (!placings) return
    const t = window.setTimeout(dismissPlacings, 15_000)
    return () => window.clearTimeout(t)
  }, [placings])
  return (
    <>
      {waiting && (
        <div className="lobby-waiting" role="status">
          <strong>{waiting.name}</strong>
          <span>Starts in {waiting.secondsLeft} s · waiting for racers</span>
          <span className="lobby-racers">{waiting.racers.join(' · ')}</span>
        </div>
      )}
      {placings && (
        <section className="lobby-placings" aria-label="Race results">
          <h2>{placings.name}</h2>
          <ol>
            {placings.rows.map((r) => (
              <li key={r.name} className={`${r.me ? 'me' : ''} ${r.place === 1 ? 'winner' : ''}`}>
                <span className="place">{r.place ? PLACE[r.place - 1] : '-'}</span>
                <span className="who">{r.name}</span>
                <span className="time">{r.time !== null ? fmt(r.time) : 'did not finish'}</span>
              </li>
            ))}
          </ol>
          <button onClick={dismissPlacings}>Close</button>
        </section>
      )}
    </>
  )
}
