/**
 * Racing together (plan U7). Starting a race course or a drone time trial while someone else
 * is in the farm opens a lobby on the room instead of starting at once. Everyone hears about
 * it; anyone who presses E at the same start ring in the next LOBBY_JOIN_S seconds joins.
 * When the window closes every racer's own run starts, with its countdown stretched so "Go"
 * lands at the same room time on every screen. Each device runs its race exactly as in single
 * player (bests, medals, ghosts unchanged) and reports its time; the room sends placings.
 */
import { create } from 'zustand'
import { activeRun, activitySpec, cancelActivity, groupMembers, startActivity, startGate, type ActivitySpec } from '../games/activities'
import { frameInput } from '../controls/frameInput'
import { onGameEvent } from '../games/events'
import { raceGrid } from '../games/race/race'
import { serverNow } from './clock'
import { isConnected, myId, nameOf, onNet, sendNet } from './connection'
import { others, useNet } from './roster'
import type { Lobby } from './protocol'
import { hud } from '../ui/hud/hudStore'

/** What the HUD shows: the lobby you're waiting in, and the placings of the last one you raced. */
export interface LobbyHud {
  /** A race someone else opened that you can still join, from anywhere (J, pad D-pad right, or tap). */
  invite: { id: string; name: string; host: string; secondsLeft: number; racers: number } | null
  waiting: { name: string; secondsLeft: number; racers: string[] } | null
  placings: { name: string; rows: { name: string; place: number | null; time: number | null; me: boolean }[] } | null
}
export const useLobbyHud = create<LobbyHud>(() => ({ invite: null, waiting: null, placings: null }))

/** Lobbies this device has started its run for. */
const started = new Set<string>()
/** Lobbies already announced (toast) and already shown placings for. */
const announced = new Set<string>()
const shown = new Set<string>()

/** The card group (race courses: one ring per course) or the activity itself. */
const keyOf = (spec: ActivitySpec) => spec.group?.id ?? spec.id
const nameOfKey = (l: Lobby) => {
  const spec = activitySpec(l.racers[0]?.ride ?? l.activity)
  return spec?.group?.name ?? spec?.name ?? 'a race'
}

/** The open lobby you're in (not finished), if any. */
export function myLobby(): Lobby | null {
  const me = myId()
  for (const l of Object.values(useNet.getState().lobbies)) if (!l.done && l.racers.some((r) => r.id === me)) return l
  return null
}

startGate.fn = (spec) => {
  if (!spec.multiplayer || !isConnected() || others().length === 0) return false
  const key = keyOf(spec)
  const me = myId()
  const now = serverNow()
  const open = Object.values(useNet.getState().lobbies).find((l) => !l.done && l.activity === key && now < l.closesAt)
  if (open) {
    if (!open.racers.some((r) => r.id === me)) sendNet({ k: 'lobby-join', lobby: open.id, ride: spec.id })
    return true
  }
  // Already racing in one (it started): let this start go through as a normal solo run.
  if (myLobby()) return false
  sendNet({ k: 'lobby-open', activity: key, kind: spec.multiplayer, level: spec.difficulty?.current() ?? '', ride: spec.id })
  return true
}

function announce(l: Lobby) {
  if (announced.has(l.id)) return
  announced.add(l.id)
  if (l.host === myId()) return
  hud().toast({ tone: 'goal', title: `${nameOf(l.host)} started ${nameOfKey(l)}`, detail: 'Press J (D-pad right) or tap Join to race too' })
}

function showPlacings(l: Lobby) {
  if (shown.has(l.id) || l.racers.length < 2 || !l.racers.some((r) => r.id === myId())) return
  shown.add(l.id)
  const done = l.racers.filter((r) => r.time !== null && r.time >= 0).sort((a, b) => a.time! - b.time!)
  const rows = l.racers
    .map((r) => {
      const i = done.indexOf(r)
      return { name: nameOf(r.id), place: i >= 0 ? i + 1 : null, time: i >= 0 ? r.time : null, me: r.id === myId() }
    })
    .sort((a, b) => (a.place ?? 99) - (b.place ?? 99))
  useLobbyHud.setState({ placings: { name: nameOfKey(l), rows } })
}

export function dismissPlacings() {
  useLobbyHud.setState({ placings: null })
}

/** The ride to race when joining from anywhere: the course's first ride nobody in the lobby took. */
function rideFor(l: Lobby) {
  if (l.kind !== 'race') return l.activity
  const members = groupMembers(l.activity)
  const taken = new Set(l.racers.map((r) => r.ride))
  const free = members.find((m) => !taken.has(m.id) && !m.id.endsWith('-foot')) ?? members.find((m) => m.id.endsWith('-foot')) ?? members[0]
  return free?.id ?? l.activity
}

/** Join an open lobby from wherever you are: your own game stops; the race puts you on the start line. */
export function joinLobby(id: string) {
  const l = useNet.getState().lobbies[id]
  if (!l || l.done || serverNow() >= l.closesAt || myLobby()) return
  if (activeRun()) cancelActivity()
  sendNet({ k: 'lobby-join', lobby: l.id, ride: rideFor(l) })
}

/** The open lobby someone else started that you could join. */
function openInvite(): Lobby | null {
  const me = myId()
  const now = serverNow()
  for (const l of Object.values(useNet.getState().lobbies)) if (!l.done && now < l.closesAt && l.host !== me && !l.racers.some((r) => r.id === me)) return l
  return null
}

function tickInvite() {
  const inv = myLobby() ? null : openInvite()
  const cur = useLobbyHud.getState().invite
  if (!inv) {
    if (cur) useLobbyHud.setState({ invite: null })
    return
  }
  if (frameInput.actions.has('joinRace')) joinLobby(inv.id)
  const next = { id: inv.id, name: nameOfKey(inv), host: nameOf(inv.host), secondsLeft: Math.ceil((inv.closesAt - serverNow()) / 1000), racers: inv.racers.length }
  if (!cur || cur.id !== next.id || cur.secondsLeft !== next.secondsLeft || cur.racers !== next.racers) useLobbyHud.setState({ invite: next })
}

/** Called once a frame (NetSync): start runs when their window closes, keep the HUD line fresh. */
export function tickLobby() {
  tickInvite()
  // The placings card: B (pad) or Q closes it, like other cards (Esc too, in LobbyHud.tsx).
  if (useLobbyHud.getState().placings && frameInput.actions.has('seatDrop')) dismissPlacings()
  const l = myLobby()
  if (!l) {
    if (useLobbyHud.getState().waiting) useLobbyHud.setState({ waiting: null })
    return
  }
  const now = serverNow()
  const me = l.racers.find((r) => r.id === myId())!
  if (now < l.closesAt) {
    const secondsLeft = Math.ceil((l.closesAt - now) / 1000)
    const racers = l.racers.map((r) => nameOf(r.id))
    const w = useLobbyHud.getState().waiting
    if (!w || w.secondsLeft !== secondsLeft || w.racers.join() !== racers.join()) useLobbyHud.setState({ waiting: { name: nameOfKey(l), secondsLeft, racers } })
    return
  }
  if (useLobbyHud.getState().waiting) useLobbyHud.setState({ waiting: null })
  if (started.has(l.id)) return
  started.add(l.id)
  const spec = activitySpec(me.ride)
  if (!spec) {
    sendNet({ k: 'lobby-quit', lobby: l.id })
    return
  }
  // Everyone races the starter's level.
  if (l.level && spec.difficulty && spec.difficulty.current() !== l.level) spec.difficulty.set(l.level)
  if (l.kind === 'race') raceGrid.slot = me.slot
  // The run may have been re-registered by the level change: look it up again.
  const run = activitySpec(me.ride) ?? spec
  startActivity(run.id, { countdown: Math.max(0.5, (l.goAt - now) / 1000), viaLobby: true })
}

/** The run of the lobby you're in has ended: tell the room. */
function reportEnd(id: string, value: number | null) {
  const l = myLobby()
  if (!l || !started.has(l.id)) return
  const me = l.racers.find((r) => r.id === myId())
  if (!me || me.time !== null || me.ride !== id) return
  if (value === null) sendNet({ k: 'lobby-quit', lobby: l.id })
  else sendNet({ k: 'lobby-finish', lobby: l.id, time: value })
}

/** Wires the lobby to the room and the games. Call once. */
export function installLobby() {
  const offs = [
    onNet((msg) => {
      if (msg.k === 'lobby') {
        if (!msg.lobby.done) announce(msg.lobby)
        else showPlacings(msg.lobby)
      }
      if (msg.k === 'leave' && msg.id === '*') started.clear()
    }),
    onGameEvent('activity:end', (e) => reportEnd(e.id, e.completed ? e.value : null)),
    onGameEvent('activity:cancel', (e) => reportEnd(e.id, null)),
  ]
  return () => offs.forEach((off) => off())
}
