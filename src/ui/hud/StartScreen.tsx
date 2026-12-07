import { useEffect, useRef } from 'react'
import { useWorld } from '../../world/store'
import { closeTitle } from './hudStore'
import { useMenuNav } from './menuNav'
import { PlayerPicker, nudgePicker } from './PlayerPicker'
import { PadGlyph } from './MapScreen'
import { Icon } from './Icon'

/**
 * The start screen, over the live farm: pick who's playing, then Play.
 * Input is held while it's up (the character idles behind it). ?play skips it.
 */
export function StartScreen() {
  const root = useRef<HTMLDivElement>(null)
  const play = useRef<HTMLButtonElement>(null)
  const pad = useMenuNav(root, { onStart: closeTitle, onBumper: (d) => nudgePicker(root.current, d) })

  useEffect(() => {
    useWorld.setState({ uiBlocking: true })
    play.current?.focus({ preventScroll: true })
  }, [])

  return (
    <div className="start-screen" role="dialog" aria-modal="true" aria-label="Farm Adventure" ref={root}>
      <div className="start-panel">
        <h1 className="start-name">Farm Adventure</h1>
        <button ref={play} data-nav className="start-play" onClick={closeTitle}>
          <Icon name="play" size={22} /> Play
        </button>
        <section className="start-players">
          <h2>Who's playing?</h2>
          <PlayerPicker />
        </section>
      </div>
      <footer className="pause-keys" aria-hidden>
        {pad ? (
          <>
            <span><PadGlyph b="A" /> choose</span>
            <span><PadGlyph b="LB" /><PadGlyph b="RB" /> player</span>
            <span><PadGlyph b="Start" /> play</span>
          </>
        ) : (
          <>
            <span><kbd>↑ ↓</kbd> move</span>
            <span><kbd>← →</kbd> player</span>
            <span><kbd>Enter</kbd> choose</span>
          </>
        )}
      </footer>
    </div>
  )
}
