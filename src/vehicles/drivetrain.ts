/**
 * The engine's "voice": a pretend gearbox that turns road speed and throttle
 * into engine RPM and a gear, for the engine sound, the rev counter and the
 * little shift jolts. It doesn't change the physics (sim.ts has its own
 * constant-power engine), so the vehicle checks never see it.
 *
 *   const dt = new Drivetrain(VOICES.truck)
 *   dt.update(dt, speed, throttle, wheelSlip, topSpeed)  -> dt.rpm, dt.gear, dt.shifted
 */
import type { VehicleKind } from './specs'

export interface EngineVoice {
  idle: number
  redline: number
  /** Upshift speeds, as fractions of the vehicle's top speed (last = top gear). Empty: a CVT (the ATV, UTV). */
  gears: number[]
  /** Engine firing pulses per revolution (cylinders / 2 for a four-stroke). Sets the pitch. */
  pulses: number
  /** 0 = smooth petrol, 1 = clattery diesel. */
  diesel: number
  /** Loudness, roughly. */
  volume: number
  /** Raspiness: how much of the bright buzz is let through at high revs. */
  rasp: number
}

export const VOICES: Record<VehicleKind, EngineVoice> = {
  // Single-cylinder 700 cc four-wheeler with a belt CVT: buzzy, revs up and holds.
  atv: { idle: 1300, redline: 6800, gears: [], pulses: 1, diesel: 0, volume: 0.9, rasp: 0.9 },
  utv: { idle: 1200, redline: 6500, gears: [], pulses: 1.5, diesel: 0, volume: 0.85, rasp: 0.7 },
  // Petrol V8 pickup, 4-speed auto.
  pickup: { idle: 650, redline: 5200, gears: [0.24, 0.45, 0.7, 1], pulses: 4, diesel: 0, volume: 1, rasp: 0.45 },
  // Old green farm truck: tired straight six, 4-speed.
  truck: { idle: 600, redline: 4200, gears: [0.22, 0.42, 0.68, 1], pulses: 3, diesel: 0.15, volume: 1, rasp: 0.55 },
  // Flatbed: turbo diesel, 5 speeds.
  flatbed: { idle: 700, redline: 3600, gears: [0.16, 0.32, 0.5, 0.72, 1], pulses: 3, diesel: 0.85, volume: 1.05, rasp: 0.4 },
  // Kubota: three-cylinder diesel, slow revs, lots of gears.
  tractor: { idle: 850, redline: 2800, gears: [0.3, 0.55, 0.78, 1], pulses: 1.5, diesel: 1, volume: 1.1, rasp: 0.35 },
  // 250 cc four-stroke single, 5 speeds: revvy and raspy.
  dirtbike: { idle: 1500, redline: 10500, gears: [0.2, 0.36, 0.55, 0.76, 1], pulses: 0.5, diesel: 0, volume: 0.95, rasp: 1 },
  // Electric: a high, soft whine that follows speed, no gears, barely any idle.
  golfcart: { idle: 300, redline: 6000, gears: [], pulses: 6, diesel: 0, volume: 0.35, rasp: 0.1 },
  // Small V-twin lawn engine.
  mower: { idle: 1800, redline: 3600, gears: [], pulses: 1, diesel: 0, volume: 0.8, rasp: 0.75 },
  // Small diesel, hydrostatic drive.
  skidsteer: { idle: 900, redline: 2700, gears: [], pulses: 1.5, diesel: 0.9, volume: 1.05, rasp: 0.4 },
}

export class Drivetrain {
  readonly voice: EngineVoice
  rpm: number
  /** 0 = neutral / idle, 1.. forward gears, -1 reverse. */
  gear = 0
  /** Set for one update after a gear change: +1 up, -1 down. */
  shifted = 0
  /** 0..1, how hard the engine is working (throttle, eased). */
  load = 0
  private shiftLock = 0

  constructor(voice: EngineVoice) {
    this.voice = voice
    this.rpm = voice.idle
  }

  /** speed in m/s (negative backwards), throttle 0..1, wheelSlip m/s of wheel spin beyond road speed. */
  update(dt: number, speed: number, throttle: number, wheelSlip: number, topSpeed: number, running = true) {
    const v = this.voice
    this.shifted = 0
    this.shiftLock = Math.max(0, this.shiftLock - dt)
    this.load += (throttle - this.load) * (1 - Math.exp(-dt * 6))
    if (!running) {
      this.rpm += (0 - this.rpm) * (1 - Math.exp(-dt * 3))
      this.gear = 0
      return
    }
    const s = Math.abs(speed)
    const top = Math.max(1, topSpeed)
    // Wheels spinning in mud: the engine flares up as if the road were going faster.
    const eff = s + Math.max(0, wheelSlip) * 0.8 * this.load
    let want: number
    if (speed < -0.4) {
      this.gear = -1
      want = v.idle + (v.redline - v.idle) * Math.min(1, eff / (top * 0.3))
    } else if (!v.gears.length) {
      // CVT: revs climb quickly with the throttle, then hold while the belt does the work.
      this.gear = s > 0.3 || throttle > 0.05 ? 1 : 0
      const hold = v.idle + (v.redline - v.idle) * (0.35 + 0.4 * this.load)
      want = Math.max(v.idle + (v.redline - v.idle) * Math.min(1, eff / top) * 0.9, this.load > 0.05 ? hold * Math.min(1, 0.6 + eff / 3) : v.idle)
    } else {
      if (this.gear < 1) this.gear = s > 0.3 || throttle > 0.05 ? 1 : 0
      if (this.gear >= 1 && this.shiftLock === 0) {
        const g = this.gear
        const hi = v.gears[g - 1] * top
        const lo = g > 1 ? v.gears[g - 2] * top : 0
        // Up near the top of the gear (earlier when cruising); down well below the one under it.
        const upAt = hi * (0.72 + 0.24 * this.load)
        if (g < v.gears.length && s > upAt) { this.gear++; this.shifted = 1; this.shiftLock = 0.45 }
        else if (g > 1 && s < lo * 0.6) { this.gear--; this.shifted = -1; this.shiftLock = 0.45 }
      }
      if (s < 0.2 && throttle < 0.05) this.gear = Math.min(this.gear, 1)
      const g = Math.max(1, this.gear)
      const frac = Math.min(1.08, eff / (v.gears[g - 1] * top))
      want = v.idle + (v.redline - v.idle) * frac
      if (this.load > 0.05) want = Math.max(want, v.idle * (1.2 + this.load * 0.6))
    }
    want = Math.min(v.redline * 1.02, want)
    // Revs rise fast and fall a bit slower; a shift snaps them.
    const k = this.shifted ? 1 : 1 - Math.exp(-dt * (want > this.rpm ? 7 : 4))
    this.rpm += (want - this.rpm) * k
  }

  /** 0..1 position on the rev counter. */
  get tach() {
    return Math.max(0, Math.min(1, this.rpm / this.voice.redline))
  }

  get gearLabel() {
    if (this.gear < 0) return 'R'
    if (this.gear === 0) return 'N'
    return this.voice.gears.length ? String(this.gear) : 'D'
  }
}
