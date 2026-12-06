import { useWorld } from '../world/store'
import { ANIMALS, ANIMAL_ORDER } from '../animals/animals'
import { closePicker, pickEntry } from '../animals/state'
import './hud/animals.css'

/**
 * The animal picker (B, or d-pad down): six animals and "Me". Number keys pick
 * straight away; the stick or d-pad left / right moves, A / Space picks, B / Q closes.
 */
export function AnimalPicker() {
  const index = useWorld((s) => s.animalPicker)
  const current = useWorld((s) => s.animal)
  const pad = useWorld((s) => !!s.gamepad)
  if (index === null) return null
  const entries = [...ANIMAL_ORDER.map((id) => ({ id, name: ANIMALS[id].name, blurb: ANIMALS[id].blurb })), { id: 'me', name: 'Me', blurb: 'Back to being you.' }]
  const hi = entries[index]
  return (
    <section className="animal-picker" aria-label="Be an animal">
      <div className="animal-picker-title">Be an animal</div>
      <ol className="animal-picker-list">
        {entries.map((e, i) => (
          <li key={e.id}>
            <button type="button" className={`animal-picker-item ${i === index ? 'is-on' : ''} ${(current ?? 'me') === e.id ? 'is-current' : ''}`}
              onClick={() => pickEntry(i)}>
              {!pad && <kbd className="keycap">{i + 1}</kbd>}
              <span>{e.name}</span>
            </button>
          </li>
        ))}
      </ol>
      <div className="animal-picker-blurb">{hi.blurb}</div>
      <div className="animal-picker-hint">
        {pad ? <><kbd className="keycap">A</kbd> pick · <kbd className="keycap">B</kbd> close</> : <><kbd className="keycap">1-7</kbd> pick · <kbd className="keycap">B</kbd> close</>}
        <button type="button" className="animal-picker-close" onClick={closePicker} aria-label="Close">×</button>
      </div>
    </section>
  )
}
