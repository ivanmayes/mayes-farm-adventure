/**
 * The room's clock on this device: serverNow() is the room server's Date.now(), estimated
 * from ping / pong. Of the last few samples the one with the shortest round trip wins (its
 * one-way guess is the least wrong). On a home network the error is a few milliseconds.
 */
interface Sample { rtt: number; offset: number }

export class RoomClock {
  private samples: Sample[] = []
  offset = 0
  /** Round trip of the best recent sample, ms. */
  rtt = 0

  /** A pong: the ping was sent at local `sent`, answered at room time `server`, back at local `now`. */
  add(sent: number, server: number, now: number) {
    const rtt = Math.max(0, now - sent)
    this.samples.push({ rtt, offset: server - (sent + now) / 2 })
    if (this.samples.length > 8) this.samples.shift()
    let best = this.samples[0]
    for (const s of this.samples) if (s.rtt < best.rtt) best = s
    this.offset = best.offset
    this.rtt = best.rtt
  }

  /** Before any pong: the room told us its time once (welcome). */
  seed(server: number, now: number) {
    if (!this.samples.length) this.offset = server - now
  }

  toRoom(local: number) {
    return local + this.offset
  }
  toLocal(room: number) {
    return room - this.offset
  }
}

export const roomClock = new RoomClock()
export const serverNow = () => roomClock.toRoom(Date.now())
