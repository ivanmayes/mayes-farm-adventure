/**
 * One place for every input device: keyboard, mouse, gamepad and the touch
 * HUD. Per-frame code calls readInput() once and gets a device-agnostic
 * snapshot, plus one-shot actions (jump, toggle fly, ...) since the last frame.
 */
import { world } from '../world/store'

export type Action =
  | 'jump' // also "fly up" tap; double-tap toggles flying
  | 'toggleFly'
  | 'toggleWalk'
  | 'toggleCrouch'
  | 'reset'
  | 'tour'
  | 'freeCam'
  | 'debug'
  | 'nextCharacter'
  | `emote${number}`

export interface InputFrame {
  /** Movement, -1..1. y is forward. Analog on a stick, 0/1 on keys. */
  moveX: number
  moveY: number
  /** Camera look delta this frame, in radians. */
  lookX: number
  lookY: number
  /** Held: up/down for flying and swimming, sprint/boost. */
  up: boolean
  down: boolean
  sprint: boolean
  /** Scroll / bumpers: positive zooms out. */
  zoom: number
  actions: Set<Action>
  /** True when the last input came from a gamepad (for HUD hints). */
  gamepad: boolean
}

const keys = new Set<string>()
const pending = new Set<Action>()
let lookDX = 0
let lookDY = 0
let wheel = 0
let lastSpace = 0
let usingPad = false

/** Double-tap window for Space / A to toggle flying, like Minecraft creative. */
const DOUBLE_TAP_MS = 300

const MOVE_KEYS = ['KeyW', 'KeyA', 'KeyS', 'KeyD', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Space', 'KeyE', 'KeyQ', 'KeyC']

function tapJump(now: number) {
  pending.add('jump')
  if (now - lastSpace < DOUBLE_TAP_MS) {
    pending.add('toggleFly')
    lastSpace = 0
  } else {
    lastSpace = now
  }
}

export function attachInput(canvas: HTMLCanvasElement) {
  const down = (e: KeyboardEvent) => {
    if ((e.target as HTMLElement)?.tagName === 'INPUT') return
    usingPad = false
    if (MOVE_KEYS.includes(e.code)) e.preventDefault()
    if (e.repeat) {
      keys.add(e.code)
      return
    }
    keys.add(e.code)
    switch (e.code) {
      case 'Space': tapJump(performance.now()); break
      case 'KeyF': pending.add('toggleFly'); break
      case 'KeyZ': pending.add('toggleWalk'); break
      case 'KeyC': pending.add('toggleCrouch'); break
      case 'KeyR': pending.add('reset'); break
      case 'KeyT': pending.add('tour'); break
      case 'KeyV': pending.add('freeCam'); break
      case 'KeyG': pending.add('debug'); break
      case 'KeyP': pending.add('nextCharacter'); break
    }
    const digit = e.code.match(/^Digit([1-9])$/)
    if (digit) pending.add(`emote${Number(digit[1])}`)
  }
  const up = (e: KeyboardEvent) => keys.delete(e.code)
  const blur = () => keys.clear()

  // Mouse: click locks the pointer for mouse-look; dragging also works (touch, or no lock).
  let dragging = false
  let lastX = 0, lastY = 0
  const onDown = (e: PointerEvent) => {
    if (e.pointerType === 'mouse' && e.button === 0 && document.pointerLockElement !== canvas) {
      canvas.requestPointerLock?.()
    }
    dragging = true
    lastX = e.clientX
    lastY = e.clientY
  }
  const onMove = (e: PointerEvent) => {
    if (document.pointerLockElement === canvas) {
      lookDX += e.movementX * 0.0022
      lookDY += e.movementY * 0.0022
    } else if (dragging) {
      lookDX += (e.clientX - lastX) * 0.004
      lookDY += (e.clientY - lastY) * 0.004
      lastX = e.clientX
      lastY = e.clientY
    }
  }
  const onUp = () => (dragging = false)
  const onWheel = (e: WheelEvent) => {
    e.preventDefault()
    wheel += Math.sign(e.deltaY)
  }

  window.addEventListener('keydown', down)
  window.addEventListener('keyup', up)
  window.addEventListener('blur', blur)
  canvas.addEventListener('pointerdown', onDown)
  window.addEventListener('pointermove', onMove)
  window.addEventListener('pointerup', onUp)
  canvas.addEventListener('wheel', onWheel, { passive: false })
  return () => {
    window.removeEventListener('keydown', down)
    window.removeEventListener('keyup', up)
    window.removeEventListener('blur', blur)
    canvas.removeEventListener('pointerdown', onDown)
    window.removeEventListener('pointermove', onMove)
    window.removeEventListener('pointerup', onUp)
    canvas.removeEventListener('wheel', onWheel)
  }
}

/** Lets HUD buttons (touch) fire the same actions as keys. */
export function pushAction(a: Action) {
  if (a === 'jump') tapJump(performance.now())
  else pending.add(a)
}

// ---- Gamepad (W3C "standard" mapping: Xbox / PlayStation / Switch Pro) ----

const PAD = { A: 0, B: 1, X: 2, Y: 3, LB: 4, RB: 5, LT: 6, RT: 7, SELECT: 8, START: 9, L3: 10, R3: 11, UP: 12, DOWN: 13, LEFT: 14, RIGHT: 15 }
const DEADZONE = 0.15
let prevButtons: boolean[] = []
let padName = ''

function dz(v: number) {
  const a = Math.abs(v)
  if (a < DEADZONE) return 0
  return Math.sign(v) * ((a - DEADZONE) / (1 - DEADZONE))
}

function firstPad(): Gamepad | null {
  const pads = navigator.getGamepads?.() ?? []
  for (const p of pads) if (p && p.connected) return p
  return null
}

/** Name of the connected controller, for the HUD. Empty when none. */
export function gamepadName() {
  return padName
}

export function readInput(dt: number): InputFrame {
  const k = keys
  const f: InputFrame = {
    moveX: 0,
    moveY: 0,
    lookX: lookDX,
    lookY: lookDY,
    up: k.has('Space') || k.has('KeyE'),
    down: k.has('KeyQ') || k.has('KeyC') || k.has('ControlLeft'),
    sprint: k.has('ShiftLeft') || k.has('ShiftRight'),
    zoom: wheel,
    actions: new Set(pending),
    gamepad: usingPad,
  }
  lookDX = lookDY = wheel = 0
  pending.clear()

  if (k.has('KeyW') || k.has('ArrowUp')) f.moveY += 1
  if (k.has('KeyS') || k.has('ArrowDown')) f.moveY -= 1
  if (k.has('KeyD') || k.has('ArrowRight')) f.moveX += 1
  if (k.has('KeyA') || k.has('ArrowLeft')) f.moveX -= 1
  // Keys give 0/1 per axis; keep diagonals at full speed, not 1.41x.
  const kl = Math.hypot(f.moveX, f.moveY)
  if (kl > 1) { f.moveX /= kl; f.moveY /= kl }

  // Touch joystick + buttons from the HUD.
  const s = world()
  if (s.touchMove.x || s.touchMove.y) {
    f.moveX = s.touchMove.x
    f.moveY = s.touchMove.y
  }
  if (s.touchLift > 0) f.up = true
  if (s.touchLift < 0) f.down = true

  const pad = firstPad()
  padName = pad ? pad.id.replace(/\(.*?\)/g, '').trim() || 'Controller' : ''
  if (pad) {
    const b = pad.buttons.map((x) => x.pressed)
    const pressed = (i: number) => b[i] && !prevButtons[i]
    const lx = dz(pad.axes[0] ?? 0), ly = dz(pad.axes[1] ?? 0)
    const rx = dz(pad.axes[2] ?? 0), ry = dz(pad.axes[3] ?? 0)
    const any = lx || ly || rx || ry || b.some(Boolean)
    if (any) usingPad = true
    if (lx || ly) {
      f.moveX = lx
      f.moveY = -ly
    }
    // Right stick: ~3 rad/s at full tilt, with a curve for fine aiming.
    const curve = (v: number) => Math.sign(v) * v * v
    f.lookX += curve(rx) * 3.2 * dt
    f.lookY += curve(ry) * 2.4 * dt
    if (b[PAD.A]) f.up = true
    if (b[PAD.B] || b[PAD.DOWN]) f.down = true
    if (b[PAD.L3] || b[PAD.LT] || (pad.buttons[PAD.LT]?.value ?? 0) > 0.4) f.sprint = true
    if (b[PAD.LB]) f.zoom -= dt * 8
    if (b[PAD.RB]) f.zoom += dt * 8
    if (pressed(PAD.A)) tapJumpInto(f)
    if (pressed(PAD.Y)) f.actions.add('toggleFly')
    if (pressed(PAD.X)) f.actions.add('toggleCrouch')
    if (pressed(PAD.R3)) f.actions.add('toggleWalk')
    if (pressed(PAD.START)) f.actions.add('reset')
    if (pressed(PAD.SELECT)) f.actions.add('freeCam')
    if (pressed(PAD.UP)) f.actions.add('emote1')
    if (pressed(PAD.LEFT)) f.actions.add('emote2')
    if (pressed(PAD.RIGHT)) f.actions.add('emote3')
    prevButtons = b
  } else {
    prevButtons = []
  }
  return f
}

function tapJumpInto(f: InputFrame) {
  const now = performance.now()
  f.actions.add('jump')
  if (now - lastSpace < DOUBLE_TAP_MS) {
    f.actions.add('toggleFly')
    lastSpace = 0
  } else {
    lastSpace = now
  }
}
