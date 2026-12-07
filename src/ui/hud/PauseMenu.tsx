import { Fragment, useEffect, useRef, useState } from 'react'
import { useWorld } from '../../world/store'
import { usePause, closePause, toggleMap } from './hudStore'
import { useSettings, DEFAULTS, type Settings } from './settings'
import { BTN, heldNow, readPad } from './mapPad'
import { lastInputWasPad } from '../../controls/input'
import { PadGlyph } from './MapScreen'
import { Icon } from './Icon'
import { openRecords } from '../RecordsRoom'
import { juiceSettings, setJuiceStrength, setReducedMotion } from '../../games/fx'
import { WALK_KEYS, PAD_KEYS, DRIVE_KEYS, DRIVE_PAD_KEYS } from '../Hud'

/**
 * Pause menu (Esc, pad Start). The world stops while it's open.
 * Works with mouse, keyboard (arrows, Enter, Esc) and a pad (d-pad or stick to move,
 * left / right to change a setting, A to choose, B to go back, Start to resume).
 */
export function PauseMenu() {
  const page = usePause((s) => s.page)
  const root = useRef<HTMLDivElement>(null)
  const [pad, setPad] = useState(() => lastInputWasPad())
  const padRef = useRef(pad)
  padRef.current = pad

  const back = () => {
    if (usePause.getState().page !== 'main') usePause.setState({ page: 'main' })
    else closePause()
  }

  // Focus the first item whenever the page changes, so keys and the pad start somewhere.
  // On a sub page that's its first row; back on the menu it's the item you came from.
  const lastPage = useRef(page)
  useEffect(() => {
    const r = root.current
    const el = page !== 'main'
      ? r?.querySelector<HTMLElement>('.pause-page [data-nav]')
      : r?.querySelector<HTMLElement>(`[data-page="${lastPage.current}"]`) ?? r?.querySelector<HTMLElement>('[data-nav]')
    el?.focus({ preventScroll: true })
    lastPage.current = page
  }, [page])

  // Keyboard: Esc goes back; arrows move between items; left / right change a setting.
  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      setPad(false)
      if (e.code === 'Escape') { e.preventDefault(); back(); return }
      if (e.code === 'ArrowDown' || e.code === 'ArrowUp') { e.preventDefault(); move(e.code === 'ArrowDown' ? 1 : -1) }
    }
    window.addEventListener('keydown', key)
    return () => window.removeEventListener('keydown', key)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  const move = (dir: 1 | -1) => {
    const items = [...(root.current?.querySelectorAll<HTMLElement>('[data-nav]') ?? [])]
    if (!items.length) return
    const i = items.indexOf(document.activeElement as HTMLElement)
    const next = items[(i + dir + items.length) % items.length] ?? items[0]
    next.focus()
    next.scrollIntoView({ block: 'nearest' })
  }
  const nudge = (dir: 1 | -1) => {
    const el = document.activeElement as HTMLElement | null
    el?.dispatchEvent(new CustomEvent('nudge', { detail: dir }))
  }

  // Pad: its own loop, since the game's input is paused.
  useEffect(() => {
    const prev = heldNow()
    let raf = 0
    let repeatAt = 0
    let lastDir = 0
    const loop = (now: number) => {
      raf = requestAnimationFrame(loop)
      const f = readPad(prev)
      if (!f) return
      if (f.active && !padRef.current) setPad(true)
      const P = f.pressed
      if (P.has(BTN.START)) { closePause(); return }
      if (P.has(BTN.B)) { back(); return }
      if (P.has(BTN.A)) (document.activeElement as HTMLElement | null)?.click()
      // Up / down with the d-pad or the stick (repeats while held).
      const v = P.has(BTN.DOWN) ? 1 : P.has(BTN.UP) ? -1 : 0
      const sv = f.ly > 0.6 ? 1 : f.ly < -0.6 ? -1 : 0
      if (v) move(v as 1 | -1)
      else if (sv && (sv !== lastDir || now > repeatAt)) { move(sv as 1 | -1); repeatAt = now + (sv === lastDir ? 140 : 380) }
      lastDir = sv
      const h = P.has(BTN.RIGHT) ? 1 : P.has(BTN.LEFT) ? -1 : 0
      if (h) nudge(h as 1 | -1)
      const sh = f.lx > 0.7 ? 1 : f.lx < -0.7 ? -1 : 0
      if (sh && !h && now > repeatAt) { nudge(sh as 1 | -1); repeatAt = now + 220 }
    }
    raf = requestAnimationFrame(loop)
    return () => cancelAnimationFrame(raf)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  const respawn = () => { closePause(); useWorld.getState().reset() }

  return (
    <div className="pause" role="dialog" aria-modal="true" aria-label="Paused" ref={root} onPointerMove={() => pad && setPad(false)}>
      <nav className="pause-menu" aria-label="Menu">
        <h2 className="pause-title">Paused</h2>
        <button data-nav className="pause-item" onClick={closePause}><Icon name="play" size={18} /> Keep playing</button>
        <button data-nav className="pause-item" onClick={() => { closePause(); toggleMap(true) }}><Icon name="map" size={18} /> Map</button>
        <button data-nav data-page="controls" className={`pause-item ${page === 'controls' ? 'on' : ''}`} onClick={() => usePause.setState({ page: 'controls' })}><Icon name="keyboard" size={18} /> Controls</button>
        <button data-nav data-page="settings" className={`pause-item ${page === 'settings' ? 'on' : ''}`} onClick={() => usePause.setState({ page: 'settings' })}><Icon name="settings" size={18} /> Settings</button>
        <button data-nav className="pause-item" onClick={() => { closePause(); openRecords(true) }}><Icon name="trophy" size={18} /> Records</button>
        <button data-nav className="pause-item" onClick={respawn}><Icon name="house" size={18} /> Back to the house</button>
      </nav>

      {page === 'controls' && <ControlsPage />}
      {page === 'settings' && <SettingsPage />}

      <footer className="pause-keys" aria-hidden>
        {pad ? (
          <>
            <span><PadGlyph b="A" /> choose</span>
            <span><PadGlyph b="B" /> back</span>
            <span><PadGlyph b="Start" /> resume</span>
          </>
        ) : (
          <>
            <span><kbd>↑ ↓</kbd> move</span>
            <span><kbd>← →</kbd> change</span>
            <span><kbd>Enter</kbd> choose</span>
            <span><kbd>Esc</kbd> back</span>
          </>
        )}
      </footer>
    </div>
  )
}

function KeyList({ title, rows }: { title: string; rows: [string, string][] }) {
  return (
    <section className="pause-keylist">
      <h3>{title}</h3>
      <dl>
        {rows.map(([k, v]) => (
          <Fragment key={k}>
            <dt>{k}</dt>
            <dd>{v}</dd>
          </Fragment>
        ))}
      </dl>
    </section>
  )
}

function ControlsPage() {
  const driving = useWorld((s) => s.driving)
  return (
    <section className="pause-page pause-page--wide" aria-label="Controls">
      {/* One focusable stop so the pad and keys can land here and scroll. */}
      <div data-nav tabIndex={0} className="pause-scroll">
        <div className="pause-cols">
          <KeyList title="Keyboard and mouse" rows={driving ? DRIVE_KEYS : WALK_KEYS} />
          <KeyList title="Controller" rows={driving ? DRIVE_PAD_KEYS : PAD_KEYS} />
        </div>
      </div>
    </section>
  )
}

type Choice<T> = { label: string; value: T }

/** A setting row: one focus stop; left / right (keys, d-pad, stick) or a click picks a choice. */
function Row<T>({ label, value, choices, onChange }: { label: string; value: T; choices: Choice<T>[]; onChange: (v: T) => void }) {
  const el = useRef<HTMLDivElement>(null)
  const i = Math.max(0, choices.findIndex((c) => c.value === value))
  const step = (d: number) => onChange(choices[Math.min(choices.length - 1, Math.max(0, i + d))].value)
  useEffect(() => {
    const n = el.current!
    const on = (e: Event) => step((e as CustomEvent<number>).detail)
    n.addEventListener('nudge', on)
    return () => n.removeEventListener('nudge', on)
  })
  return (
    <div
      ref={el}
      data-nav
      tabIndex={0}
      role="radiogroup"
      aria-label={label}
      className="set-row"
      onKeyDown={(e) => {
        if (e.code === 'ArrowLeft') { e.preventDefault(); step(-1) }
        else if (e.code === 'ArrowRight') { e.preventDefault(); step(1) }
      }}
    >
      <span className="set-label">{label}</span>
      <span className="set-choices">
        {choices.map((c, j) => (
          <button key={c.label} tabIndex={-1} role="radio" aria-checked={j === i} className={j === i ? 'on' : ''} onClick={() => onChange(c.value)}>
            {c.label}
          </button>
        ))}
      </span>
    </div>
  )
}

/** A 0-10 level as a row of steps (volume). */
function Level({ label, value, onChange }: { label: string; value: number; onChange: (v: number) => void }) {
  const choices = Array.from({ length: 11 }, (_, k) => ({ label: String(k), value: k / 10 }))
  const el = useRef<HTMLDivElement>(null)
  const v = Math.round(value * 10)
  const step = (d: number) => onChange(Math.min(10, Math.max(0, v + d)) / 10)
  useEffect(() => {
    const n = el.current!
    const on = (e: Event) => step((e as CustomEvent<number>).detail)
    n.addEventListener('nudge', on)
    return () => n.removeEventListener('nudge', on)
  })
  return (
    <div
      ref={el}
      data-nav
      tabIndex={0}
      role="slider"
      aria-label={label}
      aria-valuemin={0}
      aria-valuemax={10}
      aria-valuenow={v}
      className="set-row"
      onKeyDown={(e) => {
        if (e.code === 'ArrowLeft') { e.preventDefault(); step(-1) }
        else if (e.code === 'ArrowRight') { e.preventDefault(); step(1) }
      }}
    >
      <span className="set-label">{label}</span>
      <span className="set-level">
        {choices.slice(1).map((c, k) => (
          <button key={c.label} tabIndex={-1} aria-label={`${label} ${k + 1}`} className={k < v ? 'on' : ''} onClick={() => onChange(c.value)} />
        ))}
        <span className="set-level-num">{v}</span>
      </span>
    </div>
  )
}

function SettingsPage() {
  const s = useSettings()
  // Game effects live in the juice kit (src/games/fx.ts), which saves them itself.
  const [juice, setJuice] = useState({ ...juiceSettings })
  const setStrength = (v: number) => { setJuiceStrength(v); setJuice({ ...juiceSettings }) }
  const setCalm = (v: boolean) => { setReducedMotion(v); setJuice({ ...juiceSettings }) }
  const set = (p: Partial<Settings>) => s.set(p)
  const onOff: Choice<boolean>[] = [{ label: 'On', value: true }, { label: 'Off', value: false }]
  return (
    <section className="pause-page" aria-label="Settings">
      <h3>Screen</h3>
      <Row label="HUD size" value={s.hudScale} onChange={(v) => set({ hudScale: v })}
        choices={[{ label: 'Small', value: 0.85 }, { label: 'Normal', value: 1 }, { label: 'Big', value: 1.15 }, { label: 'Huge', value: 1.3 }]} />
      <Row label="Minimap" value={s.minimapNorthUp} onChange={(v) => set({ minimapNorthUp: v })}
        choices={[{ label: 'Turns with you', value: false }, { label: 'North up', value: true }]} />
      <Row label="Compass" value={s.compass} onChange={(v) => set({ compass: v })} choices={onOff} />
      <Row label="Route line" value={s.routeLine} onChange={(v) => set({ routeLine: v })} choices={onOff} />
      <h3>Looking around</h3>
      <Row label="Look speed" value={s.lookSpeed} onChange={(v) => set({ lookSpeed: v })}
        choices={[{ label: 'Slow', value: 0.6 }, { label: 'Normal', value: 1 }, { label: 'Fast', value: 1.4 }, { label: 'Faster', value: 1.8 }]} />
      <Row label="Up and down" value={s.invertY} onChange={(v) => set({ invertY: v })}
        choices={[{ label: 'Normal', value: false }, { label: 'Flipped', value: true }]} />
      <h3>Game effects</h3>
      <Row label="Shakes and flashes" value={juice.strength} onChange={setStrength}
        choices={[{ label: 'Off', value: 0 }, { label: 'Gentle', value: 0.5 }, { label: 'Normal', value: 1 }, { label: 'Big', value: 1.5 }]} />
      <Row label="Calm motion" value={juice.reducedMotion} onChange={setCalm} choices={[{ label: 'Off', value: false }, { label: 'On', value: true }]} />
      <h3>Sound</h3>
      <Level label="Volume" value={s.volume} onChange={(v) => set({ volume: v })} />
      <Level label="Outdoors" value={s.ambience} onChange={(v) => set({ ambience: v })} />
      <Level label="Game sounds" value={s.effects} onChange={(v) => set({ effects: v })} />
      <button data-nav className="link pause-reset" onClick={() => { s.set(DEFAULTS); setStrength(1); setCalm(false) }}>Put everything back</button>
    </section>
  )
}
