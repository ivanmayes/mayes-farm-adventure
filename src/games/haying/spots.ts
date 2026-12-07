/**
 * Where Bale Dash happens on the real farm (pitch: haying thread, 2026-12-05). Pure data and maths,
 * no three.js or React, so the headless check can use it.
 *
 * You start on the machine shed's apron, take the dirt spur down to the gate onto the north hay
 * field (the lens south of the county road), spear the round bales lying in the field, and carry
 * them back up to a new row beside the wrapped bales by the hay shed.
 * Axes as everywhere: x east, z south, metres. Headings as the vehicles: 0 faces north, π/2 west.
 */
export type HayLevel = 'helper' | 'farmer' | 'pro'

/** The start ring: the machine shed's apron, at the top of the spur down to the field. */
export const RING = { x: 128, z: -566, radius: 3 }
/** Where the tractor is waiting when the run starts: on the spur, pointing down it at the gate. */
export const TRACTOR_START = { x: 117, z: -561, heading: Math.atan2(-(103 - 117), -(-533 - -561)) }
/** The gap where the spur meets the county road at the field's north edge. */
export const GATE = { x: 104, z: -531 }

/**
 * The bales in the field, nearest the gate first. Helper plays the first three, Farmer five,
 * Pro all seven (the last two out on the west point). `rot` turns the bale about the vertical:
 * its axis (the way a spear goes in) is (cos rot, -sin rot).
 */
export const BALES: { x: number; z: number; rot: number }[] = [
  { x: 112, z: -506, rot: 0.3 },
  { x: 150, z: -508, rot: 1.25 },
  { x: 80, z: -492, rot: 2.0 },
  { x: 176, z: -472, rot: 0.75 },
  { x: 40, z: -462, rot: 2.6 },
  { x: 120, z: -424, rot: 1.6 },
  { x: -20, z: -410, rot: 0.45 },
]

/**
 * The stack: a new row 2.9 m south of the wrapped bales by the hay shed (Props.tsx baleRow at
 * (172, -604), rot 0.1), parallel to it. Its east end is at (176, -601.5); a tree stands just
 * east of that, so the row fills from the east end and you back each bale in from the open west
 * end, the side facing the machine shed (tools/check-haying.ts checks the lane is clear).
 */
const ROW_ROT = 0.1 + Math.PI
const ROW_DIR = [Math.cos(ROW_ROT), -Math.sin(ROW_ROT)] as const
const ROW_START = [176, -601.5] as const
/** Centre to centre, end to end, like the wrapped row. */
export const SLOT_GAP = 1.35
/** Slot 0 is the east end; each slot's rot points its axis west, out along the open lane. */
export const SLOTS: { x: number; z: number; rot: number }[] = Array.from({ length: 7 }, (_, i) => ({
  x: ROW_START[0] + ROW_DIR[0] * SLOT_GAP * i,
  z: ROW_START[1] + ROW_DIR[1] * SLOT_GAP * i,
  rot: ROW_ROT,
}))

/** Bale size (Props.tsx / farmprops.glb bale): lying on its side. */
export const BALE_R = 0.75
export const BALE_HALF = 0.625

/** Where the spear's point is, and where a speared bale's centre rides, in the tractor's frame (+z forward). */
export const SPEAR_TIP: [number, number, number] = [0, 0.9, -2.95]
export const CARRY: [number, number, number] = [0, 1.55, -2.85]

export interface LevelRules {
  bales: number
  /** The spear's point must be this close to a bale's centre to pick it up, metres. */
  reach: number
  /**
   * Also picks a bale up when it is anywhere in a box behind the tractor (backed into it with the
   * fenders, not dead on with the spear): half-width in metres and the most speed it allows.
   */
  rearBox: { side: number; maxSpeed: number } | null
  /** How far the spear may be off the bale's axis, degrees (180: any way at all). */
  aim: number
  /** A carried bale this close to a free slot goes into it, metres. */
  snap: number
  /** Drops it into the slot without a button, once you're slow (Helper). */
  autoDrop: boolean
  /** The bale must lie along the row to count, degrees off (180: any way). */
  rowAim: number
  /** Top speed, m/s, as a kind limit (Helper). */
  speedCap: number | null
  /** Faster than this with a bale up and it falls off, m/s (Pro). */
  shakeOff: number | null
  /** Bales let go outside the stack stay where they land (Farmer, Pro) or go back to the spear (Helper). */
  dropAnywhere: boolean
}

export const RULES: Record<HayLevel, LevelRules> = {
  helper: { bales: 3, reach: 1.9, rearBox: { side: 2.6, maxSpeed: 6 }, aim: 180, snap: 7, autoDrop: true, rowAim: 180, speedCap: 5, shakeOff: null, dropAnywhere: false },
  farmer: { bales: 5, reach: 1.35, rearBox: { side: 1.6, maxSpeed: 2.5 }, aim: 35, snap: 3.2, autoDrop: false, rowAim: 180, speedCap: null, shakeOff: null, dropAnywhere: true },
  pro: { bales: 7, reach: 1.05, rearBox: null, aim: 18, snap: 1.8, autoDrop: false, rowAim: 25, speedCap: null, shakeOff: 7, dropAnywhere: true },
}

/** How far the bale axis (rot) is from a heading's line (either way along it), degrees 0..90. */
export function axisOff(rot: number, heading: number): number {
  // Axis (cos rot, -sin rot); the tractor faces (-sin h, -cos h).
  const dot = Math.cos(rot) * -Math.sin(heading) + -Math.sin(rot) * -Math.cos(heading)
  return (Math.acos(Math.min(1, Math.abs(dot))) * 180) / Math.PI
}

/** The bale rot that puts its axis along a heading (how a speared bale hangs). */
export const rotAlong = (heading: number) => heading + Math.PI / 2
