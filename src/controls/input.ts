/**
 * One place for every input device: keyboard, mouse, gamepad and the touch
 * HUD. Per-frame code calls readInput() once and gets a device-agnostic
 * snapshot, plus one-shot actions (jump, toggle fly, ...) since the last frame.
 */
import { world } from '../world/store'
import { gameNow } from '../debug/clock'
import { settings } from '../ui/hud/settings'

export type Action =
  | 'jump' // also "fly up" tap; double-tap toggles flying
  | 'toggleFly'
  | 'doubleTap' // the jump double-tap that toggled flying (F and pad Y don't send it)
  | 'toggleWalk'
  | 'toggleCrouch'
  | 'reset'
  | 'tour'
  | 'freeCam'
  | 'debug'
  | 'nextCharacter'
  | 'interact' // get in / out of a vehicle
  | 'driveMode' // 2WD / 4WD
  | 'lights'
  | 'fire' // left click (pointer locked) / RT: throw, shoot, cast (src/games/aim.ts)
  | 'map' // full map on / off
  | 'start' // pad Start: pause menu, or quit / recover / close where that's what Start does (src/controls/frameInput.ts)
  | 'seatDrop' // trampoline: land sitting (Q, pad B); an animal's sense
  | 'animalPicker' // open / close the animal picker (B, pad d-pad down)
  | 'tabPrev' // start card: previous tab (ArrowLeft, pad LB)
  | 'tabNext' // start card: next tab (ArrowRight, pad RB)
  | 'levelUp' // start card: harder level on the score board (ArrowDown, pad D-pad down)
  | 'levelDown' // start card: easier level (ArrowUp, pad D-pad up)
  | 'swingPump' // tree swing: pump (Space, pad RT)
  | 'swingRelease' // tree swing: let go / kick (Enter, pad A)
  | 'again' // a results card: play again (Enter, pad A)
  | 'lastGate' // race: back to the last gate you passed (Backspace, pad D-pad down)
  | 'climbLeft' // climbing: left hand (Q, pad LT)
  | 'climbRight' // climbing: right hand (E, pad RT)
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
  /** Held: an animal's low verb only (C / Ctrl, pad X or d-pad down). Unlike down, not Q / pad B, which are the animal's sense. */
  low: boolean
  sprint: boolean
  /** Held: steady a scope (hold your breath): Shift, or L3 on a pad (LT is aim there). */
  steady: boolean
  /** Scroll / bumpers: positive zooms out. */
  zoom: number
  actions: Set<Action>
  /** True when the last input came from a gamepad (for HUD hints). */
  gamepad: boolean
  /** Driving: 0..1 gas and brake (analog triggers on a pad), steering -1..1, handbrake. */
  throttle: number
  brake: number
  steer: number
  handbrake: boolean
  /** Driving: the horn (N, pad L3). */
  horn: boolean
  /** Held: aim (right mouse / LT) and fire (left mouse / RT), for tools (src/games/aim.ts). */
  aim: boolean
  fireHeld: boolean
  /** Held: let go of the rock (climbing: Backspace, pad B). */
  letGo: boolean
  /** Held: lean left / right on a creek stone (Q / E, pad LB / RB). */
  leanL: boolean
  leanR: boolean
}

const keys = new Set<string>()
const pending = new Set<Action>()
let lookDX = 0
let lookDY = 0
let wheel = 0
let lastSpace = 0
let usingPad = false
let mouseFire = false
let mouseAim = false
/** Pad triggers last frame (analog), for climbing's press-a-hand edges. */
let prevLT = 0, prevRT = 0

/** Double-tap window for Space / A to toggle flying, like Minecraft creative. */
const DOUBLE_TAP_MS = 300

const MOVE_KEYS = ['KeyW', 'KeyA', 'KeyS', 'KeyD', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Space', 'KeyE', 'KeyQ', 'KeyC']

function tapJump(now: number) {
  pending.add('jump')
  if (now - lastSpace < DOUBLE_TAP_MS) {
    pending.add('toggleFly')
    pending.add('doubleTap')
    lastSpace = 0
  } else {
    lastSpace = now
  }
}

export function attachInput(canvas: HTMLCanvasElement) {
  const down = (e: KeyboardEvent) => {
    if ((e.target as HTMLElement)?.tagName === 'INPUT') return
    usingPad = false
    // The full map takes the keyboard while it's open (it handles its own keys).
    if (world().uiBlocking) { keys.clear(); return }
    // Tab opens the map (handled by the HUD); keep the browser from moving focus.
    if (e.code === 'Tab') { e.preventDefault(); return }
    if (MOVE_KEYS.includes(e.code)) e.preventDefault()
    if (e.repeat) {
      keys.add(e.code)
      return
    }
    keys.add(e.code)
    switch (e.code) {
      case 'Space': tapJump(gameNow()); pending.add('swingPump'); break
      case 'Enter': case 'NumpadEnter': pending.add('swingRelease'); pending.add('again'); break
      case 'ArrowLeft': pending.add('tabPrev'); break
      case 'ArrowRight': pending.add('tabNext'); break
      case 'ArrowUp': pending.add('levelDown'); break
      case 'ArrowDown': pending.add('levelUp'); break
      case 'KeyF': pending.add('toggleFly'); break
      case 'KeyZ': pending.add('toggleWalk'); break
      case 'KeyC': pending.add('toggleCrouch'); break
      case 'KeyR': pending.add('reset'); break
      case 'KeyT': pending.add('tour'); break
      case 'KeyV': pending.add('freeCam'); break
      case 'KeyG': pending.add('debug'); break
      case 'KeyP': pending.add('nextCharacter'); break
      case 'KeyE': pending.add('interact'); pending.add('climbRight'); break
      case 'KeyX': pending.add('driveMode'); break
      case 'KeyL': pending.add('lights'); break
      case 'KeyQ': pending.add('seatDrop'); pending.add('climbLeft'); break
      case 'KeyB': pending.add('animalPicker'); break
      case 'Backspace': pending.add('lastGate'); break
    }
    const digit = e.code.match(/^Digit([1-9])$/)
    if (digit) pending.add(`emote${Number(digit[1])}`)
  }
  const up = (e: KeyboardEvent) => keys.delete(e.code)
  const blur = () => { keys.clear(); mouseFire = mouseAim = false; held = 0 }

  // Mouse: click locks the pointer for mouse-look; dragging also works (touch, or no lock).
  let dragging = false
  let lastX = 0, lastY = 0
  // Mouse buttons come from e.buttons on every pointer event: a second button pressed while
  // one is held (left click while aiming with the right) arrives as a pointermove, not a
  // pointerdown, so reading only pointerdown dropped shots while the view was moving.
  let held = 0
  const buttons = (e: PointerEvent) => {
    if (e.pointerType !== 'mouse') return
    const now = e.buttons
    const pressed = now & ~held
    if (pressed & 1) {
      // The first click only locks the pointer for mouse-look (unless you're already aiming).
      if (document.pointerLockElement !== canvas && !(now & 2)) canvas.requestPointerLock?.()
      else { pending.add('fire'); mouseFire = true }
    }
    if (!(now & 1)) mouseFire = false
    mouseAim = !!(now & 2)
    held = now
  }
  const onDown = (e: PointerEvent) => {
    buttons(e)
    dragging = true
    lastX = e.clientX
    lastY = e.clientY
  }
  const onMove = (e: PointerEvent) => {
    if (e.buttons !== held) buttons(e)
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
  const onUp = (e: PointerEvent) => {
    dragging = false
    buttons(e)
  }
  const noMenu = (e: Event) => e.preventDefault()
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
  canvas.addEventListener('contextmenu', noMenu)
  return () => {
    canvas.removeEventListener('contextmenu', noMenu)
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
  if (a === 'jump') tapJump(gameNow())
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

/** True when the last input came from a gamepad (for button hints). */
export function lastInputWasPad() {
  return usingPad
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
    low: k.has('KeyC') || k.has('ControlLeft'),
    sprint: k.has('ShiftLeft') || k.has('ShiftRight'),
    steady: k.has('ShiftLeft') || k.has('ShiftRight'),
    zoom: wheel,
    actions: new Set(pending),
    gamepad: usingPad,
    throttle: 0,
    brake: 0,
    steer: 0,
    handbrake: k.has('Space'),
    horn: k.has('KeyN'),
    aim: mouseAim,
    fireHeld: mouseFire,
    letGo: k.has('Backspace'),
    leanL: k.has('KeyQ'),
    leanR: k.has('KeyE'),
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
  f.throttle = f.moveY > 0 ? 1 : 0
  f.brake = f.moveY < 0 ? 1 : 0
  f.steer = Math.sign(f.moveX)

  // Touch joystick + buttons from the HUD.
  const s = world()
  if (s.touchMove.x || s.touchMove.y) {
    f.moveX = s.touchMove.x
    f.moveY = s.touchMove.y
  }
  if (s.touchLift > 0) f.up = true
  if (s.touchLift < 0) f.down = true
  if (s.touchMove.x || s.touchMove.y) {
    f.throttle = Math.max(0, s.touchMove.y)
    f.brake = Math.max(0, -s.touchMove.y)
    f.steer = s.touchMove.x
  }

  const pad = firstPad()
  if (s.uiBlocking) {
    // Map open: it reads the pad itself (src/ui/hud/mapPad.ts); nothing moves underneath.
    const b = pad ? pad.buttons.map((x) => x.pressed) : []
    if (pad && b.some(Boolean)) usingPad = true
    prevButtons = b
    return { ...f, moveX: 0, moveY: 0, lookX: 0, lookY: 0, up: false, down: false, low: false, sprint: false, steady: false, zoom: 0, throttle: 0, brake: 0, steer: 0, handbrake: false, horn: false, letGo: false, leanL: false, leanR: false }
  }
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
      f.steer = lx
      f.throttle = Math.max(0, -ly)
      f.brake = Math.max(0, ly)
    }
    // Driving: right trigger gas, left trigger brake / reverse, A handbrake.
    const rt = pad.buttons[PAD.RT]?.value ?? 0, lt = pad.buttons[PAD.LT]?.value ?? 0
    if (rt > 0.05) f.throttle = Math.max(f.throttle, rt)
    if (lt > 0.05) f.brake = Math.max(f.brake, lt)
    if (b[PAD.A]) f.handbrake = true
    if (b[PAD.L3]) f.horn = true
    // Tools: LT aims, RT fires (on foot; in a vehicle they're the pedals).
    if (lt > 0.4) f.aim = true
    if (rt > 0.4) f.fireHeld = true
    if (rt > 0.4 && !prevButtons[PAD.RT]) { f.actions.add('fire'); f.actions.add('swingPump') }
    if (lt > 0.5 && prevLT <= 0.5) f.actions.add('climbLeft')
    if (rt > 0.5 && prevRT <= 0.5) f.actions.add('climbRight')
    prevLT = lt
    prevRT = rt
    if (b[PAD.B]) f.letGo = true
    // Right stick: ~3 rad/s at full tilt, with a curve for fine aiming.
    const curve = (v: number) => Math.sign(v) * v * v
    f.lookX += curve(rx) * 3.2 * dt
    f.lookY += curve(ry) * 2.4 * dt
    if (b[PAD.A]) f.up = true
    if (b[PAD.B] || b[PAD.DOWN]) f.down = true
    if (b[PAD.X] || b[PAD.DOWN]) f.low = true
    if (b[PAD.L3] || b[PAD.LT] || (pad.buttons[PAD.LT]?.value ?? 0) > 0.4) f.sprint = true
    if (b[PAD.L3]) f.steady = true
    if (b[PAD.LB]) f.leanL = true
    if (b[PAD.RB]) f.leanR = true
    if (b[PAD.LB]) f.zoom -= dt * 8
    if (b[PAD.RB]) f.zoom += dt * 8
    if (pressed(PAD.A)) { tapJumpInto(f); f.actions.add('swingRelease'); f.actions.add('again') }
    if (pressed(PAD.LB)) f.actions.add('tabPrev')
    if (pressed(PAD.RB)) f.actions.add('tabNext')
    // Y gets in and out of vehicles next to you, and toggles flying anywhere else.
    if (pressed(PAD.Y)) { f.actions.add('interact'); f.actions.add('toggleFly') }
    if (pressed(PAD.X)) { f.actions.add('toggleCrouch'); f.actions.add('driveMode') }
    if (pressed(PAD.B)) { f.actions.add('lights'); f.actions.add('seatDrop') }
    if (pressed(PAD.R3)) f.actions.add('toggleWalk')
    if (pressed(PAD.START)) f.actions.add('start')
    if (pressed(PAD.SELECT)) f.actions.add('map')
    // D-pad down: the animal picker, a harder level on a start card, or a race's last gate (the player sorts out which;
    // still "down" when flying).
    if (pressed(PAD.UP)) { f.actions.add('emote1'); f.actions.add('levelDown') }
    if (pressed(PAD.DOWN)) { f.actions.add('animalPicker'); f.actions.add('levelUp'); f.actions.add('lastGate') }
    if (pressed(PAD.LEFT)) f.actions.add('emote2')
    if (pressed(PAD.RIGHT)) f.actions.add('emote3')
    prevButtons = b
  } else {
    prevButtons = []
  }
  // Look speed and invert from the pause menu's settings.
  const st = settings()
  f.lookX *= st.lookSpeed
  f.lookY *= st.lookSpeed * (st.invertY ? -1 : 1)
  return f
}

/**
 * Shake the controller (if it can): `strong` the big low motor, `weak` the small
 * buzzy one, both 0..1, for `ms`. Quietly does nothing without a pad or support.
 */
export function rumble(strong: number, weak: number, ms = 120) {
  if (!usingPad) return
  const pad = firstPad() as (Gamepad & { vibrationActuator?: { playEffect?: (t: string, p: object) => Promise<unknown> } }) | null
  const act = pad?.vibrationActuator
  if (!act?.playEffect) return
  void act.playEffect('dual-rumble', {
    duration: ms, startDelay: 0,
    strongMagnitude: Math.min(1, Math.max(0, strong)), weakMagnitude: Math.min(1, Math.max(0, weak)),
  }).catch(() => {})
}

function tapJumpInto(f: InputFrame) {
  const now = gameNow()
  f.actions.add('jump')
  if (now - lastSpace < DOUBLE_TAP_MS) {
    f.actions.add('toggleFly')
    f.actions.add('doubleTap')
    lastSpace = 0
  } else {
    lastSpace = now
  }
}
