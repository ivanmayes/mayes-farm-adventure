/**
 * The hawk: stay above ground too long and it comes circling in, its shadow
 * closing on the mole. Dive and it gives up; let the shadow reach you and it
 * swoops (takes a couple of Worm Hunt worms, and you dive). No damage, no fail.
 */
export const HAWK = {
  /** Seconds above ground before it shows up. */
  after: 4,
  startDist: 25,
  /** How fast the circle tightens, m/s, and how fast it goes round, rad/s. */
  closeIn: 3.2,
  spin: 0.15,
  /** Height it circles at, metres above the mole. */
  alt: 8,
  /** It swoops when its shadow is this close. */
  reach: 1.2,
  leaveTime: 3,
}

export type HawkState = 'away' | 'circling' | 'swoop' | 'leaving'

export class Hawk {
  state: HawkState = 'away'
  /** Bird position (the shadow is under it). */
  x = 0
  z = 0
  alt = HAWK.alt
  /** Angle and distance from the mole while circling. */
  private angle = 0
  private dist = HAWK.startDist
  private t = 0
  swoops = 0
  /** Seconds up before it comes, and how fast it closes in: the level sets these (level.ts). */
  after = HAWK.after
  closeIn = HAWK.closeIn
  /** Where round the mole it starts circling (radians, as atan2(dx, dz)); the game points it where the camera looks. */
  startAngle = 0

  /** Returns true on the frame it swoops onto the mole. */
  step(dt: number, mole: { x: number; z: number; under: boolean; upFor: number }): boolean {
    this.t += dt
    switch (this.state) {
      case 'away':
        if (!mole.under && mole.upFor > this.after) {
          this.state = 'circling'
          this.angle = this.startAngle
          this.dist = HAWK.startDist
          this.t = 0
        }
        break
      case 'circling':
        if (mole.under) { this.leave(); break }
        this.angle += HAWK.spin * dt
        this.dist = Math.max(0, this.dist - this.closeIn * dt)
        this.alt = HAWK.alt * (0.4 + 0.6 * (this.dist / HAWK.startDist))
        if (this.dist < HAWK.reach) {
          this.state = 'swoop'
          this.t = 0
        }
        break
      case 'swoop':
        // A quick dive down onto the mole.
        this.alt = Math.max(0.6, this.alt - 30 * dt)
        this.dist = 0
        if (this.alt <= 0.6 || this.t > 0.5) {
          this.swoops++
          this.leave()
          this.place(mole)
          return true
        }
        break
      case 'leaving':
        this.alt += 9 * dt
        this.dist += 10 * dt
        if (this.t > HAWK.leaveTime) this.state = 'away'
        break
    }
    this.place(mole)
    return false
  }

  private place(mole: { x: number; z: number }) {
    this.x = mole.x + Math.sin(this.angle) * this.dist
    this.z = mole.z + Math.cos(this.angle) * this.dist
  }

  private leave() {
    this.state = 'leaving'
    this.t = 0
  }

  reset() {
    this.state = 'away'
    this.alt = HAWK.alt
    this.dist = HAWK.startDist
  }

  /** 0 when it starts circling, 1 when it's about to swoop (0 unless circling). */
  get closeness() {
    return this.state === 'circling' ? 1 - this.dist / HAWK.startDist : 0
  }

  /** Seen in the sky (and its shadow on the ground)? */
  get visible() {
    return this.state !== 'away'
  }
}
