/**
 * The clock for anything timed against the player: double-tap windows, callouts,
 * cards that close themselves. Normally it is real time. In `?test` mode the
 * test hooks drive it from the stepped game clock, so a bot pressing Space twice
 * 100 ms of game time apart is a double tap (and twice 400 ms apart is not),
 * however long the steps take in real time, and a callout stays up for the same
 * game time in a recorded clip as it does in play.
 */
interface Timer { at: number; fn: () => void }

let stepped: (() => number) | null = null
const timers = new Set<Timer>()

/** Milliseconds, real or game time. */
export const gameNow = () => (stepped ? stepped() : performance.now())

/** setTimeout on the game clock. Returns a cancel function. */
export function gameTimeout(fn: () => void, ms: number): () => void {
  if (!stepped) {
    const t = setTimeout(fn, ms)
    return () => clearTimeout(t)
  }
  const timer = { at: gameNow() + ms, fn }
  timers.add(timer)
  return () => timers.delete(timer)
}

/** Test hooks only: drive the clock from the stepped game clock. */
export function driveClockFromSteps(now: () => number) {
  stepped = now
}

/** Test hooks only: run any timers that are due. Called after every step. */
export function runDueTimers() {
  const t = gameNow()
  for (const timer of [...timers]) {
    if (timer.at > t) continue
    timers.delete(timer)
    timer.fn()
  }
}
