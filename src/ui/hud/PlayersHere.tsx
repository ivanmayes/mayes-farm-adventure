/** Who's in the shared farm: a small list under the clock (only while someone else is here). */
import { useNet } from '../../net/roster'
import { characterById } from '../../player/characters'
import './net.css'

export function PlayersHere() {
  const list = useNet((s) => Object.values(s.players).filter((p) => p.character).map((p) => `${p.id === s.me ? '1' : '0'}${p.character}`).join(','))
  const entries = list ? list.split(',') : []
  if (entries.length < 2) return null
  return (
    <ul className="players-here" aria-label="Playing now">
      {entries.map((e) => {
        const me = e[0] === '1'
        const name = characterById(e.slice(1)).name
        return <li key={e} className={me ? 'me' : ''}>{name}{me ? ' (you)' : ''}</li>
      })}
    </ul>
  )
}
