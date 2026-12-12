/**
 * The link to the shared farm's room (server/room.ts) over one WebSocket at /mp.
 *
 * Joins by itself when the page is served by the game's own dev / preview server (it answers
 * /mp/ok), except in ?test pages without `mp` in the URL, or with #solo in the hash. Played
 * from anywhere else it stays alone and nothing here runs. Reconnects by itself.
 */
import { MP_PATH, type ClientMsg, type PlayerId, type ServerMsg } from './protocol'
import { roomClock } from './clock'
import { takenCharacters, useNet } from './roster'
import { remoteBuffer, remotes } from './remotes'
import { CHARACTERS, characterById } from '../player/characters'
import { characterGate, useWorld } from '../world/store'
import { hud } from '../ui/hud/hudStore'

type Listener = (msg: ServerMsg) => void
const listeners = new Set<Listener>()
let ws: WebSocket | null = null
let started = false
let retry = 0
let pingTimer: ReturnType<typeof setInterval> | null = null

/** Whether this page should try to join a room at all. */
export function mpWanted() {
  if (typeof location === 'undefined') return false
  const q = new URLSearchParams(location.search)
  if (location.hash.includes('solo')) return false
  if (q.has('test') && !q.has('mp')) return false
  return true
}

/** Called for every message from the room (after the roster is updated). */
export function onNet(fn: Listener) {
  listeners.add(fn)
  return () => void listeners.delete(fn)
}

export function sendNet(msg: ClientMsg) {
  if (ws?.readyState === WebSocket.OPEN) ws.send(JSON.stringify(msg))
}

export const isConnected = () => useNet.getState().connected
export const myId = () => useNet.getState().me
export const nameOf = (id: PlayerId) => {
  const p = useNet.getState().players[id]
  return p?.character ? characterById(p.character).name : 'Someone'
}

const toast = (title: string, detail = '') => hud().toast({ tone: 'info', title, detail })

function handle(msg: ServerMsg) {
  const net = useNet.getState()
  switch (msg.k) {
    case 'welcome':
      roomClock.seed(msg.now, Date.now())
      useNet.setState({
        connected: true, me: msg.id,
        players: Object.fromEntries(msg.players.map((p) => [p.id, p])),
        seats: msg.seats, riders: msg.riders ?? {}, lobbies: Object.fromEntries(msg.lobbies.map((l) => [l.id, l])),
      })
      characterGate.claim = (character) => sendNet({ k: 'claim', character })
      characterGate.taken = () => takenCharacters()
      break
    case 'join':
      useNet.setState({ players: { ...net.players, [msg.player.id]: msg.player } })
      break
    case 'leave': {
      const name = nameOf(msg.id)
      const players = { ...net.players }
      delete players[msg.id]
      useNet.setState({ players })
      remotes.delete(msg.id)
      if (msg.id !== net.me) toast(`${name} left the farm`)
      break
    }
    case 'claimed': {
      const before = net.players[msg.id]
      useNet.setState({ players: { ...net.players, [msg.id]: { id: msg.id, character: msg.character } } })
      if (msg.id === net.me) {
        characterGate.apply(msg.character)
        if (msg.wanted && msg.wanted !== msg.character) {
          toast(`${characterById(msg.wanted).name} is taken`, `You're playing ${characterById(msg.character).name}`)
        }
      } else if (!before?.character) toast(`${characterById(msg.character).name} joined the farm`)
      break
    }
    case 'state':
      remoteBuffer(msg.id).push(msg.s)
      break
    case 'seats':
      {
      // A passenger climbed in beside you: say so on the driver's screen.
      const mine = Object.entries(msg.seats).find(([, w]) => w === net.me)?.[0]
      const rider = mine !== undefined ? msg.riders?.[Number(mine)] : undefined
      if (rider && rider !== net.me && net.riders[Number(mine)] !== rider) toast(`${nameOf(rider)} hopped in`, 'Riding with you')
      useNet.setState({ seats: msg.seats, riders: msg.riders ?? {} })
    }
      break
    case 'lobby':
      useNet.setState({ lobbies: { ...net.lobbies, [msg.lobby.id]: msg.lobby } })
      break
    case 'pong':
      roomClock.add(msg.t, msg.now, Date.now())
      break
    default:
      break
  }
  for (const fn of listeners) fn(msg)
}

function open(url: string) {
  ws = new WebSocket(url)
  ws.onopen = () => {
    retry = 0
    sendNet({ k: 'hello', want: useWorld.getState().character, order: CHARACTERS.map((c) => c.id) })
    // A few quick pings to settle the clock, then every 2 s.
    for (let i = 0; i < 5; i++) setTimeout(() => sendNet({ k: 'ping', t: Date.now() }), 50 + i * 120)
    pingTimer = setInterval(() => sendNet({ k: 'ping', t: Date.now() }), 2000)
  }
  ws.onmessage = (e) => {
    try {
      handle(JSON.parse(String(e.data)) as ServerMsg)
    } catch (err) {
      console.warn('[mp] bad message', err)
    }
  }
  ws.onclose = () => {
    if (pingTimer) clearInterval(pingTimer)
    pingTimer = null
    const was = useNet.getState().connected
    ws = null
    remotes.clear()
    characterGate.claim = null
    characterGate.taken = () => new Set()
    useNet.setState({ connected: false, players: {}, seats: {}, riders: {}, lobbies: {} })
    for (const fn of listeners) fn({ k: 'leave', id: '*' })
    if (was) toast('Lost the shared farm', 'Trying again...')
    retry = Math.min(retry + 1, 5)
    setTimeout(() => open(url), retry * 1000)
  }
}

/** Joins the shared farm if this page is served by a room host. Safe to call more than once. */
export async function startNet() {
  if (started || !mpWanted()) return
  started = true
  try {
    const r = await fetch(`${location.origin}${MP_PATH}/ok`, { cache: 'no-store' })
    if (!r.ok || (await r.text()) !== 'farm') return
  } catch {
    return
  }
  const proto = location.protocol === 'https:' ? 'wss:' : 'ws:'
  open(`${proto}//${location.host}${MP_PATH}`)
}
