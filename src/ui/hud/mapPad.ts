/**
 * Gamepad reading for the full map. The game's own input is paused while the
 * map is open (world.uiBlocking), so the map polls the pad itself.
 * Standard mapping (Xbox / PlayStation / Switch Pro).
 */
export const BTN = { A: 0, B: 1, X: 2, Y: 3, LB: 4, RB: 5, LT: 6, RT: 7, SELECT: 8, START: 9, L3: 10, R3: 11, UP: 12, DOWN: 13, LEFT: 14, RIGHT: 15 }

const DEAD = 0.18
const dz = (v: number) => (Math.abs(v) < DEAD ? 0 : Math.sign(v) * ((Math.abs(v) - DEAD) / (1 - DEAD)))

export interface PadFrame {
  /** Left stick, -1..1 (y down is positive, like the screen). */
  lx: number
  ly: number
  /** Right stick. */
  rx: number
  ry: number
  /** Triggers 0..1. */
  lt: number
  rt: number
  /** Buttons that went down this frame. */
  pressed: Set<number>
  /** Anything moved or pressed at all. */
  active: boolean
}

export function firstPad(): Gamepad | null {
  const pads = navigator.getGamepads?.() ?? []
  for (const p of pads) if (p && p.connected) return p
  return null
}

/** Reads the pad; `prev` holds last frame's buttons and is updated in place. */
export function readPad(prev: boolean[]): PadFrame | null {
  const pad = firstPad()
  if (!pad) { prev.length = 0; return null }
  const b = pad.buttons.map((x) => x.pressed)
  const pressed = new Set<number>()
  b.forEach((down, i) => { if (down && !prev[i]) pressed.add(i) })
  prev.length = 0
  prev.push(...b)
  const f: PadFrame = {
    lx: dz(pad.axes[0] ?? 0), ly: dz(pad.axes[1] ?? 0),
    rx: dz(pad.axes[2] ?? 0), ry: dz(pad.axes[3] ?? 0),
    lt: pad.buttons[BTN.LT]?.value ?? 0, rt: pad.buttons[BTN.RT]?.value ?? 0,
    pressed,
    active: false,
  }
  f.active = pressed.size > 0 || !!(f.lx || f.ly || f.rx || f.ry) || f.lt > 0.1 || f.rt > 0.1
  return f
}

/** Buttons currently held (to ignore the press that opened the map). */
export function heldNow(): boolean[] {
  return firstPad()?.buttons.map((x) => x.pressed) ?? []
}
