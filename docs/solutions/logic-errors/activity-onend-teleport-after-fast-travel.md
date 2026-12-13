---
title: A mini game's onEnd that teleports the player snaps them back after fast travel or respawn
module: mini games (src/games)
date: 2026-12-13
problem_type: logic_error
component: games
severity: medium
symptoms:
  - Fast-travelling away from Cross the Creek mid-crossing lands you at the map spot, then teleports you back to the creek bank a moment later
  - The same happens after a respawn during the crossing
root_cause: logic_error
resolution_type: code_fix
tags: [activities, onEnd, fast-travel, respawn, leaveRadius, crosser, climber, teleport]
---

## Problem

Games that take over the character's body (climbing's `climber`, Cross the Creek's `crosser`)
put the player back on a bank in their teardown. Cross the Creek's `onEnd` called
`endCrossing()` with no guard, and `endCrossing()` teleported the player to the start bank.

## Symptoms

Fast travel (or a respawn) during a crossing: the player arrives at the chosen spot, then
"Left the game" shows and they are teleported back to the creek.

## What Didn't Work

The build assumed that map travel ends the running activity. It does not. Found in code review,
not in play: the e2e and `check:creek` only covered finishing and quitting.

## Solution

Fast travel and respawn never call `cancelActivity()`. The Player travel and reset effects
(`src/player/Player.tsx`) only call each game's drop function (`dropClimber()`,
`dropCrosser()`), which forgets the body binding and turns the collider back on without moving
the player. The run stays active until `tickActivities` in `src/games/activities.ts` sees the
player outside the game's `leaveRadius` and cancels it. That runs the game's `onEnd`, after
the drop, with the player already somewhere else.

So any teardown that moves the player must do nothing once the body was already dropped:

```ts
// src/games/creek/crosser.ts
export function endCrossing() {
  if (!crosser.on) return   // already dropped by fast travel / respawn
  ...
  m.teleport(...)
}
```

Climbing already had this guard, in its `onEnd` in `src/games/climbing/climbingGames.ts`
(`if (climber.on && ...) endClimb('foot')`).

## Why This Works

`dropX()` and `onEnd` are two exits from the same binding, and they can both run: drop first,
then onEnd. When the teardown checks the binding's own `on` flag, only the first exit to run
moves the player.

## Prevention

- When a new game binds the body (collider off, scripted position), put the `on` guard in the
  teardown that teleports, and add its `dropX()` next to `dropClimber()`/`dropCrosser()` in
  both Player.tsx effects.
- Test the leave path, not only finish and quit: start the game, drop the binding, teleport the
  motor far away, tick `tickActivities` until the run ends, and assert the player stayed put.
  `tools/check-creek.ts` ("fast travel mid-crossing: you stay where you went") does this.
