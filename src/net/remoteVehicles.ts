/**
 * Vehicles other people drive, moved along their states once a frame. Called from every place
 * that draws them (Vehicles.tsx through vehicleHooks, NetSync, RemotePlayers): the first call in
 * a frame does the work, so the car and its driver are always drawn from the same pose.
 */
import { isConnected, myId } from './connection'
import { serverNow } from './clock'
import { remotes } from './remotes'
import { useNet } from './roster'
import { Smoother, delayFor, lerp3, lerpAngle, nlerpQuat, samplePosCurve, type Quat, type Vec3 } from './snapshots'
import type { PlayerId } from './protocol'
import { garage } from '../vehicles/garage'

const smoothers = new Map<number, { who: PlayerId; s: Smoother }>()
let lastElapsed = -1

/** Who drives vehicle i, if it's someone else. */
export function driverOf(i: number): PlayerId | null {
  const who = useNet.getState().seats[i]
  return who && who !== myId() ? who : null
}

/** `elapsed`: the frame's clock in seconds (the same for every useFrame in a frame). */
export function syncRemoteVehicles(elapsed: number) {
  if (elapsed === lastElapsed) return
  const dt = lastElapsed < 0 ? 0 : Math.min(0.1, Math.max(0, elapsed - lastElapsed))
  lastElapsed = elapsed
  if (!isConnected()) return
  const now = serverNow()
  for (const [id, buf] of remotes) {
    const br = buf.bracket(now, delayFor(buf.newest))
    if (!br?.b.veh) continue
    const a = br.a.veh ?? br.b.veh, b = br.b.veh
    if (a.i !== b.i) continue
    const v = garage.sims[b.i]
    if (!v || driverOf(b.i) !== id) continue
    if (!v.remote) v.setRemote(true)
    let sm = smoothers.get(b.i)
    if (!sm || sm.who !== id) smoothers.set(b.i, (sm = { who: id, s: new Smoother() }))
    const vel = lerp3(a.v as Vec3, b.v as Vec3, br.ahead > 0 ? 1 : br.k)
    const raw = samplePosCurve(br, a.p as Vec3, b.p as Vec3, a.v as Vec3, b.v as Vec3)
    const p = sm.s.step(raw, vel, dt)
    const q = nlerpQuat(a.q as Quat, b.q as Quat, br.k)
    v.follow(p, q, a.sp + (b.sp - a.sp) * br.k, lerpAngle(a.st, b.st, br.k), dt)
  }
}
