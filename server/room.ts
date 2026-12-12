/**
 * The shared farm's room: who is here, who is which character, who sits in which vehicle,
 * the shared clock and weather, and race lobbies. Everything else (moving, driving, flying)
 * is owned by each device and only relayed (docs/multiplayer.md, plan KTD2).
 *
 * Pure: no sockets. The Vite plugin (server/vitePlugin.ts) feeds it connects, messages and
 * closes; tools/check-multiplayer.ts drives it directly.
 */
import {
  DNF_AFTER_S, LOBBY_COUNTDOWN_S, LOBBY_JOIN_S, firstFree,
  type ClientMsg, type Lobby, type PlayerId, type PlayerInfo, type ServerMsg, type VehicleState, type WorldShared,
} from '../src/net/protocol.ts'

/** Where a message goes: one player, everyone, or everyone but one. */
export type Send = (to: { only: PlayerId } | { all: true } | { except: PlayerId }, msg: ServerMsg) => void

/** Done lobbies are forgotten after this long, ms. */
const LOBBY_KEEP_MS = 30_000

export class Room {
  readonly players = new Map<PlayerId, PlayerInfo>()
  /** Vehicle index -> driver. */
  readonly seats = new Map<number, PlayerId>()
  /** Vehicle index -> passenger (the two-seaters: UTV, trucks). */
  readonly riders = new Map<number, PlayerId>()
  /** Where each vehicle was last left (so a newcomer puts it there too). */
  readonly parked = new Map<number, VehicleState>()
  readonly lobbies = new Map<string, Lobby>()
  world: WorldShared | null = null
  private order: string[] = []
  private nextLobby = 1
  private readonly now: () => number
  private readonly send: Send

  constructor(send: Send, now: () => number = () => Date.now()) {
    this.send = send
    this.now = now
  }

  private taken(except?: PlayerId) {
    const s = new Set<string>()
    for (const p of this.players.values()) if (p.id !== except && p.character) s.add(p.character)
    return s
  }

  private seatsObj() {
    return Object.fromEntries(this.seats) as Record<number, PlayerId>
  }

  private ridersObj() {
    return Object.fromEntries(this.riders) as Record<number, PlayerId>
  }

  private seatsMsg(parked?: { i: number; pose: VehicleState }): ServerMsg {
    return { k: 'seats', seats: this.seatsObj(), riders: this.ridersObj(), parked }
  }

  /** One seat per player: frees every seat (driver's or passenger's) `id` holds, except one. */
  private leaveSeats(id: PlayerId, keep?: { vehicle: number; ride: boolean }) {
    for (const [v, w] of this.seats) if (w === id && !(keep && !keep.ride && keep.vehicle === v)) this.seats.delete(v)
    for (const [v, w] of this.riders) if (w === id && !(keep && keep.ride && keep.vehicle === v)) this.riders.delete(v)
  }

  /** A device opened the socket: it is not a player until it says hello. */
  connect(id: PlayerId) {
    void id
  }

  close(id: PlayerId) {
    if (!this.players.delete(id)) return
    const before = this.seats.size + this.riders.size
    this.leaveSeats(id)
    this.send({ all: true }, { k: 'leave', id })
    if (this.seats.size + this.riders.size !== before) this.send({ all: true }, this.seatsMsg())
    for (const lobby of this.lobbies.values()) {
      const r = lobby.racers.find((x) => x.id === id)
      if (r && !lobby.done && r.time === null) {
        r.time = -1
        this.settle(lobby)
      }
    }
  }

  handle(id: PlayerId, msg: ClientMsg) {
    switch (msg.k) {
      case 'hello': {
        if (msg.order?.length) this.order = msg.order
        const character = firstFree(this.order, this.taken(id), msg.want)
        const me: PlayerInfo = { id, character }
        const isNew = !this.players.has(id)
        this.players.set(id, me)
        this.send({ only: id }, {
          k: 'welcome', id, now: this.now(), players: [...this.players.values()], seats: this.seatsObj(), riders: this.ridersObj(),
          world: this.world, lobbies: [...this.lobbies.values()].filter((l) => !l.done), parked: Object.fromEntries(this.parked),
        })
        if (isNew) this.send({ except: id }, { k: 'join', player: me })
        this.send({ all: true }, { k: 'claimed', id, character, wanted: msg.want })
        return
      }
      case 'claim': {
        const me = this.players.get(id)
        if (!me) return
        if (this.order.includes(msg.character) && !this.taken(id).has(msg.character)) me.character = msg.character
        this.send({ all: true }, { k: 'claimed', id, character: me.character, wanted: msg.character })
        return
      }
      case 'state':
        if (this.players.has(id)) this.send({ except: id }, { k: 'state', id, s: msg.s })
        return
      case 'seat': {
        if (!this.players.has(id)) return
        const who = this.seats.get(msg.vehicle)
        if (msg.take) {
          if (who && who !== id) {
            this.send({ only: id }, { k: 'seat-denied', vehicle: msg.vehicle, by: who })
            return
          }
          // One seat at a time: taking a new one frees the old (a passenger who slides over too).
          this.leaveSeats(id, { vehicle: msg.vehicle, ride: false })
          this.seats.set(msg.vehicle, id)
          this.send({ all: true }, this.seatsMsg())
        } else if (who === id) {
          this.seats.delete(msg.vehicle)
          if (msg.pose) this.parked.set(msg.vehicle, msg.pose)
          this.send({ all: true }, this.seatsMsg(msg.pose ? { i: msg.vehicle, pose: msg.pose } : undefined))
        }
        return
      }
      case 'ride': {
        if (!this.players.has(id)) return
        const who = this.riders.get(msg.vehicle)
        if (msg.take) {
          if (who && who !== id) {
            this.send({ only: id }, { k: 'seat-denied', vehicle: msg.vehicle, by: who, ride: true })
            return
          }
          this.leaveSeats(id, { vehicle: msg.vehicle, ride: true })
          this.riders.set(msg.vehicle, id)
          this.send({ all: true }, this.seatsMsg())
        } else if (who === id) {
          this.riders.delete(msg.vehicle)
          this.send({ all: true }, this.seatsMsg())
        }
        return
      }
      case 'world': {
        if (!this.players.has(id)) return
        const w: WorldShared = this.world ?? { hour: 10.5, season: 'summer', weather: 'clear', at: this.now() }
        if (typeof msg.hour === 'number' && Number.isFinite(msg.hour)) { w.hour = ((msg.hour % 24) + 24) % 24; w.at = this.now() }
        if (typeof msg.season === 'string') w.season = msg.season
        if (typeof msg.weather === 'string') w.weather = msg.weather
        this.world = w
        this.send({ all: true }, { k: 'world', world: { ...w }, by: id })
        return
      }
      case 'lobby-open': {
        if (!this.players.has(id) || this.racing(id)) return
        const now = this.now()
        // Alone in the farm: no one to wait for.
        const closesAt = this.players.size > 1 ? now + LOBBY_JOIN_S * 1000 : now
        const lobby: Lobby = {
          id: `L${this.nextLobby++}`, activity: msg.activity, kind: msg.kind, level: msg.level, host: id,
          racers: [{ id, ride: msg.ride, slot: 0, time: null }],
          closesAt, goAt: closesAt + LOBBY_COUNTDOWN_S * 1000, firstFinishAt: null, done: false,
        }
        this.lobbies.set(lobby.id, lobby)
        this.send({ all: true }, { k: 'lobby', lobby })
        return
      }
      case 'lobby-join': {
        const lobby = this.lobbies.get(msg.lobby)
        if (!lobby || lobby.done || !this.players.has(id) || this.now() >= lobby.closesAt) return
        if (lobby.racers.some((r) => r.id === id) || this.racing(id)) return
        // Race courses: two racers can't share a vehicle, so a ride already taken in this lobby
        // means going on foot (ids are race-<course>-<ride>). Drones each fly their own.
        const clash = lobby.kind === 'race' && !msg.ride.endsWith('-foot') && lobby.racers.some((r) => r.ride === msg.ride)
        const ride = clash ? msg.ride.replace(/-[^-]+$/, '-foot') : msg.ride
        lobby.racers.push({ id, ride, slot: lobby.racers.length, time: null })
        this.send({ all: true }, { k: 'lobby', lobby })
        return
      }
      case 'lobby-finish':
      case 'lobby-quit': {
        const lobby = this.lobbies.get(msg.lobby)
        const r = lobby?.racers.find((x) => x.id === id)
        if (!lobby || !r || lobby.done || r.time !== null) return
        if (msg.k === 'lobby-finish' && Number.isFinite(msg.time) && msg.time >= 0) {
          r.time = msg.time
          lobby.firstFinishAt ??= this.now()
        } else r.time = -1
        this.settle(lobby)
        return
      }
      case 'ping':
        this.send({ only: id }, { k: 'pong', t: msg.t, now: this.now() })
        return
    }
  }

  /** In a lobby that isn't over yet. */
  private racing(id: PlayerId) {
    for (const l of this.lobbies.values()) if (!l.done && l.racers.some((r) => r.id === id && r.time === null)) return true
    return false
  }

  /** Ends the lobby when nobody is still racing; tells everyone either way. */
  private settle(lobby: Lobby) {
    if (lobby.racers.every((r) => r.time !== null)) lobby.done = true
    this.send({ all: true }, { k: 'lobby', lobby })
  }

  /** Call about once a second: racers past the DNF clock are out, old lobbies are dropped. */
  tick() {
    const now = this.now()
    for (const [key, lobby] of this.lobbies) {
      if (lobby.done) {
        if (now - lobby.goAt > LOBBY_KEEP_MS && (lobby.firstFinishAt === null || now - lobby.firstFinishAt > LOBBY_KEEP_MS)) this.lobbies.delete(key)
        continue
      }
      if (lobby.firstFinishAt !== null && now > lobby.firstFinishAt + DNF_AFTER_S * 1000) {
        for (const r of lobby.racers) if (r.time === null) r.time = -1
        this.settle(lobby)
      }
    }
  }
}
