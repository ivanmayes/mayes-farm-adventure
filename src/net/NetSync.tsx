/**
 * The per-frame side of the shared farm (plan U4-U6), mounted inside <Physics>:
 *  - sends this device's state 30 times a second (character, the vehicle it drives, its drone);
 *  - asks the room for a vehicle's seat when you get in and gives it back (with where you
 *    left it) when you get out;
 *  - moves vehicles other people drive along their states;
 *  - keeps the clock, season and weather the same on every device.
 * Does nothing while playing alone.
 */
import { useEffect, useRef } from 'react'
import { useFrame } from '@react-three/fiber'
import * as THREE from 'three'
import { SEND_HZ, type PlayerId, type PlayerState, type VehicleState } from './protocol'
import { isConnected, myId, onNet, sendNet, nameOf, startNet } from './connection'
import { serverNow } from './clock'
import { remotes } from './remotes'
import { useNet } from './roster'
import { lerpAngle, nlerpQuat, samplePos, type Quat, type Vec3 } from './snapshots'
import { player } from '../player/motor'
import { playerView } from '../player/Player'
import { garage } from '../vehicles/garage'
import type { VehicleSim } from '../vehicles/sim'
import { pilot } from '../games/drone/pilot'
import { playerRequests } from '../games/playerApi'
import { useTime, type Season } from '../world/time'
import { setWeather, useWeather, WEATHER_KINDS, type WeatherKind } from '../world/sky'
import { hud } from '../ui/hud/hudStore'
import { registerGameState, TEST_MODE } from '../debug/testHooks'
import { useWorld } from '../world/store'
import { remoteView } from './RemotePlayers'
import { installLobby, tickLobby, useLobbyHud } from './lobby'

const r2 = (n: number) => Math.round(n * 100) / 100
const r4 = (n: number) => Math.round(n * 1e4) / 1e4
const tmpV = new THREE.Vector3()
const tmpQ = new THREE.Quaternion()

export function vehicleState(v: VehicleSim, i: number): VehicleState {
  const t = v.body.translation(), q = v.body.rotation(), lv = v.body.linvel()
  return { i, p: [r2(t.x), r2(t.y), r2(t.z)], q: [r4(q.x), r4(q.y), r4(q.z), r4(q.w)], v: [r2(lv.x), r2(lv.y), r2(lv.z)], st: r2(v.steer), sp: r2(v.speed) }
}

/** This device's state now. */
function localState(t: number): PlayerState {
  const m = player.motor
  const root = playerView.root
  const v = garage.driving
  const ride = garage.riding
  const p = root?.visible !== false && root ? root.getWorldPosition(tmpV) : m ? tmpV.copy(m.pos) : tmpV.set(0, 0, 0)
  const vel = v ? v.body.linvel() : ride ? (ride.remote ? ride.remoteVel : ride.body.linvel()) : m ? m.actualVel : { x: 0, y: 0, z: 0 }
  const s: PlayerState = {
    t,
    p: [r2(p.x), r2(p.y), r2(p.z)],
    v: [r2(vel.x), r2(vel.y), r2(vel.z)],
    y: r4(root?.rotation.y ?? 0),
    c: playerView.clip,
    cs: r2(playerView.rate),
    m: v ? 'drive' : ride ? 'ride' : pilot.active ? 'drone' : 'foot',
  }
  if (v) s.veh = vehicleState(v, garage.sims.indexOf(v))
  if (ride) s.rd = garage.sims.indexOf(ride)
  const inside = v ?? ride
  if (inside) {
    const l = tmpV.set(s.p[0], s.p[1], s.p[2]).sub(inside.pos).applyQuaternion(inside.drawnQuat(tmpQ).invert())
    s.rp = [r2(l.x), r2(l.y), r2(l.z)]
  }
  const d = pilot.active ? pilot.sim : null
  if (d) s.dr = { p: [r2(d.pos.x), r2(d.pos.y), r2(d.pos.z)], r: [r4(d.yaw), r4(d.pitch), r4(d.roll)] }
  return s
}

/** The world keeper runs the clock and the weather for everyone: the player who joined first. */
export function isWorldKeeper() {
  const { players, me } = useNet.getState()
  const ids = Object.keys(players).sort((a, b) => Number(a.slice(1)) - Number(b.slice(1)))
  return ids[0] === me
}

/** a - b in hours, the short way round the clock (-12..12). */
export const hourDiff = (a: number, b: number) => ((((a - b) % 24) + 36) % 24) - 12

/** Applying something from the room: don't send it back. */
let applying = false

function useWorldSync() {
  useEffect(() => {
    const offNet = onNet((msg) => {
      if (msg.k === 'welcome') {
        // First in: the farm takes this device's clock and weather. Later: take the farm's.
        if (msg.world) applyWorld(msg.world.hour, msg.world.season, msg.world.weather)
        else sendWorld(true)
      } else if (msg.k === 'world' && msg.by !== myId()) {
        applyWorld(msg.world.hour, msg.world.season, msg.world.weather)
      }
    })
    // Changes made here: a jump of the clock (the [ ] keys, a menu), a new season or weather.
    const offTime = useTime.subscribe((s, prev) => {
      if (applying || !isConnected()) return
      const jump = Math.abs(hourDiff(s.hour, prev.hour)) > 0.1 // the clock's own ticks are smaller
      if (jump || s.season !== prev.season) sendWorld(jump)
    })
    const offWeather = useWeather.subscribe((s, prev) => {
      if (applying || !isConnected() || s.kind === prev.kind) return
      sendWorld(false)
    })
    return () => { offNet(); offTime(); offWeather() }
  }, [])
}

function sendWorld(withHour: boolean) {
  const t = useTime.getState()
  sendNet({ k: 'world', hour: withHour ? t.hour : undefined, season: t.season, weather: useWeather.getState().kind })
}

function applyWorld(hour: number, season: string, weather: string) {
  applying = true
  try {
    const t = useTime.getState()
    // Small drifts between devices are left alone: the clock ticks by itself on each one.
    if (Math.abs(hourDiff(hour, t.hour)) > 0.05) t.setHour(hour)
    if (season !== t.season) t.setSeason(season as Season)
    if (WEATHER_KINDS.includes(weather as WeatherKind) && weather !== useWeather.getState().kind) setWeather(weather as WeatherKind)
  } finally {
    applying = false
  }
}

/** Vehicle seats: ask when you get in, give back (with the pose) when you get out, follow other drivers. */
function useSeats() {
  useEffect(() => {
    const apply = () => {
      const { seats, riders, me } = useNet.getState()
      garage.shared = isConnected()
      garage.ridersTaken = new Set(Object.entries(riders).filter(([, w]) => w !== me).map(([i]) => Number(i)))
      garage.sims.forEach((v, i) => {
        const who = seats[i]
        const other = !!who && who !== me
        if (other && garage.driving !== v) v.setRemote(true)
        else if (!other && v.remote) {
          v.setRemote(false)
          const last = lastPose.get(i)
          if (last) v.putAt(last.p, last.q)
        }
      })
    }
    const off = onNet((msg) => {
      if (msg.k === 'welcome') {
        // Back after a dropped connection while driving: ask for the seat again.
        const mine = garage.driving ? garage.sims.indexOf(garage.driving) : -1
        if (mine >= 0) sendNet({ k: 'seat', vehicle: mine, take: true })
        const riding = garage.riding ? garage.sims.indexOf(garage.riding) : -1
        if (riding >= 0) sendNet({ k: 'ride', vehicle: riding, take: true })
        for (const [i, pose] of Object.entries(msg.parked)) {
          const v = garage.sims[Number(i)]
          if (v && garage.driving !== v) v.putAt(pose.p, pose.q)
        }
      }
      if (msg.k === 'seats' && msg.parked) lastPose.set(msg.parked.i, msg.parked.pose)
      if (msg.k === 'seat-denied' && !msg.ride && garage.driving === garage.sims[msg.vehicle]) {
        playerRequests.exit = true
        hud().toast({ tone: 'info', title: `${nameOf(msg.by)} is driving that` })
      }
      if (msg.k === 'seat-denied' && msg.ride && garage.riding === garage.sims[msg.vehicle]) {
        playerRequests.exit = true
        hud().toast({ tone: 'info', title: `${nameOf(msg.by)} is already riding there` })
      }
      if (msg.k === 'welcome' || msg.k === 'seats' || msg.k === 'leave' || msg.k === 'join') apply()
    })
    return off
  }, [])
}
const lastPose = new Map<number, VehicleState>()

/** Who drives each vehicle, from the newest states (a vehicle follows its driver's device). */
function driverOf(i: number): PlayerId | null {
  const who = useNet.getState().seats[i]
  return who && who !== myId() ? who : null
}

export function NetSync() {
  useWorldSync()
  useSeats()
  useEffect(() => void startNet(), [])
  useEffect(() => installLobby(), [])
  // Tests: who's here, what this device sees of them, seats and lobbies.
  useEffect(() => registerGameState('mp', () => {
    const n = useNet.getState()
    return {
      connected: n.connected, me: n.me, character: useWorld.getState().character,
      players: Object.values(n.players).map((p) => ({ id: p.id, character: p.character })),
      remotes: Object.fromEntries([...remoteView].map(([id, r]) => [id, { position: [r2(r.x), r2(r.y), r2(r.z)], clip: r.clip, mode: r.mode }])),
      seats: n.seats,
      riders: n.riders,
      remoteVehicles: garage.sims.flatMap((v, i) => (v.remote ? [{ i, kind: v.spec.kind, position: [r2(v.pos.x), r2(v.pos.y), r2(v.pos.z)] }] : [])),
      hour: r2(useTime.getState().hour),
      lobbies: Object.values(n.lobbies),
      lobbyHud: useLobbyHud.getState(),
    }
  }), [])
  useEffect(() => {
    if (!TEST_MODE) return
    ;(window as unknown as { __mp__: unknown }).__mp__ = { pick: (id: string) => useWorld.getState().setCharacter(id) }
  }, [])
  const st = useRef({ acc: 0, lastT: 0, driving: null as VehicleSim | null, riding: null as VehicleSim | null, worldAcc: 0 })

  useFrame((_, rawDt) => {
    if (!isConnected()) {
      st.current.driving = garage.driving
      st.current.riding = garage.riding
      garage.shared = false
      return
    }
    garage.shared = true
    const s = st.current
    const dt = Math.min(rawDt, 0.1)
    tickLobby()

    // ---- Seats: getting in and out ----
    if (garage.driving !== s.driving) {
      const was = s.driving, now = garage.driving
      if (was) {
        const i = garage.sims.indexOf(was)
        if (i >= 0) sendNet({ k: 'seat', vehicle: i, take: false, pose: vehicleState(was, i) })
      }
      if (now) {
        const i = garage.sims.indexOf(now)
        if (i >= 0) sendNet({ k: 'seat', vehicle: i, take: true })
      }
      s.driving = now
    }
    if (garage.riding !== s.riding) {
      const was = s.riding, now = garage.riding
      if (was) {
        const i = garage.sims.indexOf(was)
        if (i >= 0) sendNet({ k: 'ride', vehicle: i, take: false })
      }
      if (now) {
        const i = garage.sims.indexOf(now)
        if (i >= 0) sendNet({ k: 'ride', vehicle: i, take: true })
      }
      s.riding = now
    }

    // ---- My state, 30 times a second (in game time, so tests that step time send too) ----
    s.acc += dt
    if (s.acc >= 1 / SEND_HZ) {
      s.acc = Math.min(s.acc - 1 / SEND_HZ, 1 / SEND_HZ)
      const t = Math.max(serverNow(), s.lastT + 1)
      s.lastT = t
      sendNet({ k: 'state', s: localState(t) })
    }

    // ---- The keeper tells everyone the clock now and then ----
    s.worldAcc += dt
    if (s.worldAcc > 5) {
      s.worldAcc = 0
      if (isWorldKeeper()) sendWorld(true)
    }

    // ---- Vehicles other people drive follow their states ----
    const now = serverNow()
    for (const [id, buf] of remotes) {
      const br = buf.bracket(now)
      if (!br?.b.veh) continue
      const a = br.a.veh ?? br.b.veh, b = br.b.veh
      if (a.i !== b.i) continue
      const v = garage.sims[b.i]
      if (!v || driverOf(b.i) !== id) continue
      if (!v.remote) v.setRemote(true)
      const p = samplePos(br, a.p as Vec3, b.p as Vec3, b.v as Vec3)
      const q = nlerpQuat(a.q as Quat, b.q as Quat, br.k)
      v.follow(p, q, a.sp + (b.sp - a.sp) * br.k, lerpAngle(a.st, b.st, br.k), dt)
    }
  })
  return null
}
