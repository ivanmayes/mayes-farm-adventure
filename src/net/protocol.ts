/**
 * The multiplayer messages, shared by the game (src/net) and the room server (server/room.ts).
 * JSON over one WebSocket at /mp on the game's own dev / preview server (docs/multiplayer.md).
 *
 * Authority (KTD2 in the plan): each device owns what it controls (its character, the vehicle
 * it drives, its drone) and broadcasts it; the room decides only what two devices could fight
 * over: who is which character, who sits in which vehicle, the clock and weather, race lobbies.
 *
 * Imports nothing, so the Node server can load it directly.
 */

export const MP_PATH = '/mp'
/** States a second each device sends. */
export const SEND_HZ = 30
/** Remote things are drawn this far behind the room clock, ms (snapshot interpolation). */
export const INTERP_DELAY_MS = 100
/** Past the newest snapshot, keep moving along its velocity for at most this long, ms. */
export const MAX_EXTRAPOLATE_MS = 250
/** Seconds a race lobby stays open for others to join. */
export const LOBBY_JOIN_S = 10
/** Seconds after the first finisher before the rest are "did not finish". */
export const DNF_AFTER_S = 60
/** Seconds from the lobby closing to "Go" (the countdown everyone sees). */
export const LOBBY_COUNTDOWN_S = 3

export type PlayerId = string

/** What a player is doing, so others can draw them right. */
/** 'ride': in a vehicle's passenger seat (see `rd`). */
export type MoveMode = 'foot' | 'drive' | 'ride' | 'drone' | 'other'

/** One device's state, ~30 times a second. Short keys: it is the bulk of the traffic. */
export interface PlayerState {
  /** Room clock time it was taken, ms. */
  t: number
  /** Character position (feet), metres. */
  p: [number, number, number]
  /** Velocity, m/s (extrapolation). */
  v: [number, number, number]
  /** Facing (model yaw), radians. */
  y: number
  /** Main animation clip name and its playback speed. */
  c: string
  cs: number
  m: MoveMode
  /** The vehicle being driven (index into the parked list) and its pose. */
  veh?: VehicleState
  /** Riding as a passenger: the vehicle's index. Others draw you on that vehicle's passenger
   *  seat as they see it, so a passenger never trails behind the truck. */
  rd?: number
  /** In a vehicle (either seat): the character's position in the vehicle's frame, so others
   *  draw it on the vehicle where they see that vehicle. */
  rp?: [number, number, number]
  /** The drone being flown. */
  dr?: { p: [number, number, number]; /** yaw, pitch, roll */ r: [number, number, number] }
}

export interface VehicleState {
  /** Index into garage.sims (the same parked list on every device). */
  i: number
  p: [number, number, number]
  q: [number, number, number, number]
  /** Linear velocity, m/s. */
  v: [number, number, number]
  /** Steer angle and wheel spin speed (for drawing the wheels). */
  st: number
  sp: number
}

export interface PlayerInfo {
  id: PlayerId
  /** Character id from src/player/characters ('' while it has none). */
  character: string
}

export interface WorldShared {
  hour: number
  season: string
  weather: string
  /** Room time the hour was set, ms: clients advance it from there at their own clock speed. */
  at: number
}

export type RaceKind = 'drone' | 'race'

export interface LobbyRacer {
  id: PlayerId
  /** The activity this racer runs: the same as the lobby's for drones; for race courses the
   *  course with their own ride (race-<course>-atv). A ride someone else took becomes -foot. */
  ride: string
  /** Grid slot: 0 is the starter. */
  slot: number
  /** Finish time in seconds, null while racing, -1 for quit / did not finish. */
  time: number | null
}

export interface Lobby {
  id: string
  /** What is raced: the course's card group for race courses (race-<course>), else the activity id. */
  activity: string
  kind: RaceKind
  /** Difficulty level the starter chose; joiners race it too. */
  level: string
  host: PlayerId
  racers: LobbyRacer[]
  /** Room time the join window closes, ms. */
  closesAt: number
  /** Room time of "Go", ms (closesAt + countdown). */
  goAt: number
  /** Room time the first racer finished (DNF clock), ms. */
  firstFinishAt: number | null
  done: boolean
}

/** Client to room. */
export type ClientMsg =
  | { k: 'hello'; want: string; /** Every character id in picker order (the room hands out the first free one). */ order: string[] }
  | { k: 'claim'; character: string }
  | { k: 'state'; s: PlayerState }
  | { k: 'seat'; vehicle: number; take: boolean; pose?: VehicleState }
  /** The passenger seat: climb in beside the driver (or wait in a parked one), or get out. */
  | { k: 'ride'; vehicle: number; take: boolean }
  | { k: 'world'; hour?: number; season?: string; weather?: string }
  | { k: 'lobby-open'; activity: string; kind: RaceKind; level: string; ride: string }
  | { k: 'lobby-join'; lobby: string; ride: string }
  | { k: 'lobby-finish'; lobby: string; time: number }
  | { k: 'lobby-quit'; lobby: string }
  | { k: 'ping'; t: number }

/** Room to client. */
export type ServerMsg =
  | { k: 'welcome'; id: PlayerId; now: number; players: PlayerInfo[]; seats: Record<number, PlayerId>; riders: Record<number, PlayerId>; world: WorldShared | null; lobbies: Lobby[]; parked: Record<number, VehicleState> }
  | { k: 'join'; player: PlayerInfo }
  | { k: 'leave'; id: PlayerId }
  | { k: 'claimed'; id: PlayerId; character: string; wanted: string }
  | { k: 'state'; id: PlayerId; s: PlayerState }
  | { k: 'seats'; seats: Record<number, PlayerId>; riders: Record<number, PlayerId>; parked?: { i: number; pose: VehicleState } }
  /** That seat is taken (`ride`: the passenger seat, else the driver's). */
  | { k: 'seat-denied'; vehicle: number; by: PlayerId; ride?: boolean }
  | { k: 'world'; world: WorldShared; by: PlayerId }
  | { k: 'lobby'; lobby: Lobby }
  | { k: 'pong'; t: number; now: number }

/** The character to give a player: the one they want if it's free, else the first free one in picker order. */
export function firstFree(order: readonly string[], taken: ReadonlySet<string>, want: string): string {
  if (want && order.includes(want) && !taken.has(want)) return want
  return order.find((c) => !taken.has(c)) ?? ''
}
