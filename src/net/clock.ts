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

  /**
   * The offset actually used: it eases toward `offset` (at most 0.1 ms per ms) instead of
   * jumping when a better sample arrives, so things drawn on the room clock don't hop. A big
   * change (over 50 ms: the first samples, a sleep) jumps.
   */
  private shown = NaN
  private shownAt = 0
  private ease(local: number) {
    const d = this.offset - this.shown
    if (!Number.isFinite(this.shown) || Math.abs(d) > 50) this.shown = this.offset
    else if (d) {
      const step = Math.max(0, local - this.shownAt) * 0.1
      this.shown += Math.max(-step, Math.min(step, d))
    }
    this.shownAt = Math.max(this.shownAt, local)
  }

  toRoom(local: number) {
    this.ease(local)
    return local + this.shown
  }
  toLocal(room: number) {
    this.ease(room - this.shown)
    return room - this.shown
  }
}

export const roomClock = new RoomClock()
export const serverNow = () => roomClock.toRoom(Date.now())
