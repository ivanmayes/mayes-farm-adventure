import { useEffect, useRef } from 'react'
import { useFrame, useThree } from '@react-three/fiber'
import { attachInput, gamepadName, readInput, type InputFrame } from './input'
import { useWorld, world } from '../world/store'
import { toggleMap, openPause } from '../ui/hud/hudStore'
import { activeRun, useActivityHud } from '../games/activities'
import { crosser } from '../games/creek/crosser'

/** On the creek stones only these do anything: hop, quit / pause, the map and the builder view. */
const CROSSING_ACTIONS = new Set(['jump', 'reset', 'start', 'map', 'debug'])

/** This frame's input, read once by InputPump and shared by the player and cameras. */
export let frameInput: InputFrame = {
  moveX: 0, moveY: 0, lookX: 0, lookY: 0, up: false, down: false, low: false, sprint: false, steady: false, zoom: 0, actions: new Set(), gamepad: false,
  throttle: 0, brake: 0, steer: 0, handbrake: false, horn: false, aim: false, fireHeld: false, letGo: false, leanL: false, leanR: false,
}

/**
 * Reads every input device once per frame (before anything else runs) and
 * handles the global actions: reset, tour, free camera, debug view.
 */
export function InputPump() {
  const gl = useThree((s) => s.gl)
  useEffect(() => attachInput(gl.domElement), [gl])

  const padCheck = useRef(0)
  useFrame((_, dt) => {
    frameInput = readInput(Math.min(dt, 0.1))
    const a = frameInput.actions
    // Crossing the creek, Q / E and the bumpers lean: they mustn't also zoom, fly, emote,
    // switch characters or the camera (src/games/creek).
    if (crosser.on) {
      for (const k of [...a]) if (!CROSSING_ACTIONS.has(k)) a.delete(k)
      frameInput.zoom = 0
    }
    const s = world()
    // Start: in a vehicle, a mini game or on a start card it does what it always did
    // (recover, quit, close: the 'reset' action); anywhere else it opens the pause menu.
    if (a.has('start')) {
      if (s.driving || activeRun() || useActivityHud.getState().briefing) a.add('reset')
      else openPause()
    }
    // While driving, R / Start recovers the vehicle instead (src/vehicles/Vehicles.tsx);
    // in a mini game or on its start card it only quits / closes (src/games/Games.tsx), it doesn't respawn you.
    if (a.has('reset') && !s.driving && !activeRun() && !useActivityHud.getState().briefing) s.reset()
    if (a.has('tour')) s.setMode(s.mode === 'tour' ? 'walk' : 'tour')
    if (a.has('freeCam')) s.setMode(s.mode === 'free' ? 'walk' : 'free')
    if (a.has('debug')) s.toggleDebug()
    if (a.has('nextCharacter')) s.nextCharacter()
    if (a.has('map')) toggleMap()
    // Any movement during the tour hands control back to the character.
    if (s.mode === 'tour' && (frameInput.moveX || frameInput.moveY || frameInput.throttle || a.has('jump'))) s.setMode('walk')
    padCheck.current += dt
    if (padCheck.current > 0.5) {
      padCheck.current = 0
      const name = gamepadName()
      if (name !== s.gamepad) useWorld.setState({ gamepad: name })
    }
  }, -10)
  return null
}
