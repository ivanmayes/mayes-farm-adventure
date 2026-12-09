/** Recent states of every other player, by id (filled by the connection, read per frame by the views). */
import type { PlayerId, PlayerState } from './protocol'
import { SnapshotBuffer } from './snapshots'

export const remotes = new Map<PlayerId, SnapshotBuffer<PlayerState>>()

export function remoteBuffer(id: PlayerId) {
  let b = remotes.get(id)
  if (!b) remotes.set(id, (b = new SnapshotBuffer<PlayerState>()))
  return b
}
