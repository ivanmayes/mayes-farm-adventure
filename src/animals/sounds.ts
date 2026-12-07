/**
 * The animals' own sounds: each verb and sense key has a voice (a fox's
 * pounce, an eagle's wing beat, a whinny, a bellow, a bear's sniff), and
 * hooves clop in time with the horse and bull. All procedural (audio/sfx.ts).
 */
import { sfx } from '../audio/sfx'
import { onGameEvent } from '../games/events'
import { eagleFlight } from './eagle'
import { footfallJuice } from './juice'
import type { AvatarFrame } from './AnimalAvatar'

let started = false
/** Subscribe once (Games.tsx mounts it). */
export function startAnimalSounds(): () => void {
  if (started) return () => {}
  started = true
  const offs = [
    onGameEvent('animal:jump', ({ id }) => {
      if (id === 'fox' || id === 'bear') sfx.pounce(id === 'bear' ? 0.9 : 0.5)
      else if (id === 'bull') sfx.bellow(0.8)
      else if (id === 'horse') sfx.clop(0.9)
      else if (id === 'snake') sfx.hiss(0.6)
    }),
    onGameEvent('animal:land', ({ id }) => {
      if (id === 'horse' || id === 'bull') sfx.clop(1)
    }),
    onGameEvent('animal:sense', ({ id }) => {
      if (id === 'horse') sfx.whinny()
      else if (id === 'bull') sfx.bellow()
      else if (id === 'bear') sfx.sniff()
      else if (id === 'fox') sfx.bark(0.6)
      else if (id === 'eagle') sfx.scream(0.8)
      else if (id === 'snake') sfx.hiss()
    }),
  ]
  return () => {
    offs.forEach((off) => off())
    started = false
  }
}

let stride = 0, flaps = -1
/** Every frame while you're an animal: hooves in time with the gait, the eagle's wing beats. */
export function animalFootsteps(dt: number, f: AvatarFrame) {
  if (f.id === 'eagle') {
    if (flaps >= 0 && eagleFlight.flaps !== flaps) sfx.flap()
    flaps = eagleFlight.flaps
    return
  }
  flaps = -1
  if (f.id === 'snake' || !f.grounded || f.swimming || f.speed < 0.4) return
  // About one footfall per 0.9 m walking, a galloping beat every 1.6 m.
  stride += f.speed * dt / (f.speed > 6 ? 1.6 : 0.9)
  if (stride >= 1) {
    stride -= 1
    if (f.id === 'horse' || f.id === 'bull') sfx.clop(Math.min(1, 0.3 + f.speed / 14))
    if (f.speed > 2.5) footfallJuice(f)
  }
}
