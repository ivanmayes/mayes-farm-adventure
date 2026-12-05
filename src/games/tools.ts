/**
 * Ready-made tools for the games to hand the player (aim.ts). A game can use one
 * as is, or spread it and change what it needs: { ...stones(), ammo: 10 }.
 */
import type { Tool } from './aim'
import { launch, type ProjectileEvent, type Projectile } from './projectiles'
import { sfx } from '../audio/sfx'

type OnEvent = (e: ProjectileEvent, p: Projectile) => void

/** A handful of creek stones: throw overhand, charge for distance, they skip on flat water. */
export const stones = (onEvent?: OnEvent): Tool => ({
  id: 'stones', name: 'Stones', speed: 20, minSpeed: 8, chargeTime: 0.7, gravity: 9.81, arc: true, loft: 6, cooldown: 0.5,
  clip: { aim: 'Pistol_Aim_Neutral', fire: 'OverhandThrow' },
  fire: (shot) => {
    sfx.whoosh(shot.power)
    launch({ kind: 'stone', pos: shot.origin, vel: shot.velocity, skip: true, bounce: 0.25, onEvent })
  },
})

/** A slingshot: fast, flat pellets, no charge. */
export const slingshot = (onEvent?: OnEvent): Tool => ({
  id: 'slingshot', name: 'Slingshot', speed: 38, gravity: 9.81, arc: true, loft: 1, cooldown: 0.45,
  clip: { aim: 'Pistol_Aim_Neutral', fire: 'Pistol_Shoot' },
  fire: (shot) => {
    sfx.whoosh(0.3)
    launch({ kind: 'pellet', pos: shot.origin, vel: shot.velocity, bounce: 0.2, life: 4, onEvent })
  },
})

/** A foam dart blaster: very flat, slow-ish darts that bounce off things. */
export const blaster = (onEvent?: OnEvent): Tool => ({
  id: 'blaster', name: 'Foam blaster', speed: 30, gravity: 4, arc: false, cooldown: 0.3,
  clip: { aim: 'Pistol_Aim_Neutral', fire: 'Pistol_Shoot' },
  fire: (shot) => {
    sfx.pop()
    launch({ kind: 'dart', pos: shot.origin, vel: shot.velocity, gravity: 4, bounce: 0.4, life: 4, onEvent })
  },
})
