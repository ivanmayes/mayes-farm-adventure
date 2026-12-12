/**
 * Hosts the shared farm's room on the game's own server: `npm run dev -- --host` (or
 * `npm run preview -- --host`) on the Mac, then other devices on the home Wi-Fi open the
 * Network URL Vite prints. The WebSocket lives at /mp on the same port (docs/multiplayer.md).
 */
import type { Plugin, PreviewServer, ViteDevServer } from 'vite'
import type { IncomingMessage } from 'node:http'
import type { Duplex } from 'node:stream'
import { WebSocketServer, type WebSocket } from 'ws'
import { MP_PATH, type ClientMsg, type ServerMsg } from '../src/net/protocol.ts'
import { Room } from './room.ts'

function host(httpServer: ViteDevServer['httpServer'] | PreviewServer['httpServer'] | null) {
  if (!httpServer) return
  const wss = new WebSocketServer({ noServer: true, perMessageDeflate: false })
  const sockets = new Map<string, WebSocket>()
  const send = (ws: WebSocket, msg: ServerMsg) => {
    if (ws.readyState === ws.OPEN) ws.send(JSON.stringify(msg))
  }
  const room = new Room((to, msg) => {
    if ('only' in to) {
      const ws = sockets.get(to.only)
      if (ws) send(ws, msg)
      return
    }
    const skip = 'except' in to ? to.except : null
    const text = JSON.stringify(msg)
    for (const [id, ws] of sockets) if (id !== skip && ws.readyState === ws.OPEN) ws.send(text)
  })
  const timer = setInterval(() => room.tick(), 1000)
  timer.unref()
  let next = 1
  wss.on('connection', (ws) => {
    const id = `p${next++}`
    sockets.set(id, ws)
    // Small, frequent messages: never wait to batch them.
    ;(ws as unknown as { _socket?: { setNoDelay?: (b: boolean) => void } })._socket?.setNoDelay?.(true)
    room.connect(id)
    ws.on('message', (data) => {
      let msg: ClientMsg
      try {
        msg = JSON.parse(String(data)) as ClientMsg
      } catch {
        return
      }
      if (msg && typeof msg === 'object' && typeof msg.k === 'string') room.handle(id, msg)
    })
    ws.on('close', () => {
      sockets.delete(id)
      room.close(id)
    })
    ws.on('error', () => ws.close())
  })
  httpServer.on('upgrade', (req: IncomingMessage, socket: Duplex, head: Buffer) => {
    if (!req.url || new URL(req.url, 'http://x').pathname !== MP_PATH) return // Vite's own HMR socket
    wss.handleUpgrade(req, socket, head, (ws) => wss.emit('connection', ws, req))
  })
  httpServer.on('close', () => {
    clearInterval(timer)
    wss.close()
  })
}

/** Answers GET /mp/ok so a page can tell it is being served by a server that hosts the room. */
function probe(req: IncomingMessage, res: { statusCode: number; setHeader: (k: string, v: string) => void; end: (s?: string) => void }, next: () => void) {
  if (req.url !== `${MP_PATH}/ok`) return next()
  res.statusCode = 200
  res.setHeader('content-type', 'text/plain')
  res.end('farm')
}

export function multiplayer(): Plugin {
  return {
    name: 'farm-multiplayer',
    configureServer(server) {
      server.middlewares.use(probe)
      host(server.httpServer)
    },
    configurePreviewServer(server) {
      server.middlewares.use(probe)
      host(server.httpServer)
    },
  }
}
