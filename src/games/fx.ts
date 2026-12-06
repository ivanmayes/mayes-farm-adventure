/**
 * Little effects any game can fire: splash rings, ripples, dust puffs and
 * confetti pops. Pooled and drawn by <Fx/>; this module is pure data.
 *   fx.splash(x, y, z, 0.6)    fx.puff(x, y, z)    fx.pop(x, y, z, '#e33')
 *   fx.mark(x, y, z, nx, ny, nz, '#fc3')   a ring on the surface where a shot landed, for a couple of seconds
 */
export type FxKind = 'splash' | 'ripple' | 'puff' | 'pop' | 'mark'

export interface FxItem {
  kind: FxKind
  x: number
  y: number
  z: number
  size: number
  age: number
  life: number
  colour: string
  /** Surface normal (marks lie flat on it). */
  nx: number
  ny: number
  nz: number
}

const items: FxItem[] = []
const MAX = 64
/** Total fired, by kind (tests read this). */
export const fxCount: Record<FxKind, number> = { splash: 0, ripple: 0, puff: 0, pop: 0, mark: 0 }

function add(kind: FxKind, x: number, y: number, z: number, size: number, life: number, colour: string, nx = 0, ny = 1, nz = 0) {
  fxCount[kind]++
  if (items.length >= MAX) items.shift()
  items.push({ kind, x, y, z, size, age: 0, life, colour, nx, ny, nz })
}

export const fx = {
  splash: (x: number, y: number, z: number, size = 0.5) => { add('splash', x, y, z, size, 0.9, '#e8f2f4'); add('ripple', x, y, z, size * 1.5, 1.6, '#e8f2f4') },
  ripple: (x: number, y: number, z: number, size = 0.4) => add('ripple', x, y, z, size, 1.2, '#e8f2f4'),
  puff: (x: number, y: number, z: number, size = 0.5, colour = '#b59a76', life = 0.7) => add('puff', x, y, z, size, life, colour),
  pop: (x: number, y: number, z: number, colour = '#f0c86a', size = 0.6) => add('pop', x, y, z, size, 0.8, colour),
  mark: (x: number, y: number, z: number, nx: number, ny: number, nz: number, colour = '#ffd23a', size = 0.25) =>
    add('mark', x, y, z, size, 2.5, colour, nx, ny, nz),
}

export function tickFx(dt: number) {
  for (const it of items) it.age += dt
  for (let i = items.length - 1; i >= 0; i--) if (items[i].age >= items[i].life) items.splice(i, 1)
}

export const liveFx = () => items
