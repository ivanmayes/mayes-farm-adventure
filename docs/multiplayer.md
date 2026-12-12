# Playing together (the shared farm)

Everyone at home can be in the same farm at once, each on their own computer or tablet on the
home Wi-Fi. Plan: `docs/plans/2026-12-09-001-feat-local-multiplayer-foundation-plan.md`.

## How to play together

1. On the Mac: `npm run dev -- --host` (or `npm run build && npm run preview -- --host`).
2. Vite prints a `Network:` address, like `http://192.168.1.20:5173/`. Open it on the other
   devices (or `http://<mac-name>.local:5173/`). The Mac's own browser joins too.
3. Each device joins the shared farm by itself and gets its own character. If the one it wants
   is taken, it gets the first free one and a toast says so. The players list under the clock
   shows who is here.

Playing alone needs nothing: a page served from anywhere without the room (or with `#solo` in
the address) plays exactly as before. `?test` pages stay alone unless the URL also has `mp`.

## The parts

| Part | Where | Job |
| --- | --- | --- |
| Messages | `src/net/protocol.ts` | Every message, shared by the game and the server. JSON, short keys. |
| Room | `server/room.ts` | Who is here, who is which character, who drives which vehicle, the clock and weather, race lobbies. Pure (no sockets). |
| Host | `server/vitePlugin.ts` | WebSocket at `/mp` on the dev / preview server, plus `/mp/ok` so pages can tell a room is there. |
| Connection | `src/net/connection.ts` | Joins, reconnects, keeps the roster (`src/net/roster.ts`). |
| Clock | `src/net/clock.ts` | The room's clock on this device (ping / pong, best round trip wins). |
| Snapshots | `src/net/snapshots.ts`, `remotes.ts` | Recent states of every other player; drawn 100 ms behind, extrapolated up to 250 ms. |
| Sync | `src/net/NetSync.tsx` | Sends this device's state 30 times a second, takes and gives back vehicle seats, moves vehicles others drive, shares the clock and weather. |
| Others | `src/net/RemotePlayers.tsx` | Their characters (animation, facing, name tag, a capsule to bump into) and their drones. |
| Racing together | `src/net/lobby.ts`, `src/ui/hud/LobbyHud.tsx` | Lobbies, one countdown for everyone, placings. |

## Racing together

- Starting a race course or a drone time trial while someone else is in the farm opens a
  lobby for 30 seconds instead of starting at once.
- Everyone else gets a pulsing invite at the top of the screen. Press **J**, **D-pad right**
  on a pad, or tap the invite to join from wherever you are; the race puts you on the start
  line (race courses take the first ride nobody else picked). Pressing E at the start ring
  still joins too.
- Once everyone in the farm has joined, the window closes 2 seconds later. Then one countdown,
  the same "Go" on every screen, and placings at the end.

## Smooth driving together

- Each device drives its own vehicle with no network wait. Vehicles are drawn between physics
  steps (`VehicleSim.updateDraw`), so they move smoothly at any frame rate, and the state sent
  to others is that drawn pose.
- Driving or flying fast, a device sends 60 states a second instead of 30, and others draw a
  driver 60 ms behind instead of 100 ms (`DRIVE_INTERP_DELAY_MS`).
- Other drivers' cars follow a curve through their states using their velocities, and any hop
  when a guess meets the next real state fades out over about a tenth of a second
  (`Smoother`, `src/net/remoteVehicles.ts`). The room clock eases toward better estimates.
- Another driver's car can't be pushed on your screen, so cars pass through each other rather
  than shoving you hard. People and the world still bump into it.

## Who decides what

- **Your device** decides everything it controls: your character, the vehicle you drive, your
  drone. It simulates them with no network wait and tells everyone else.
- **The room** decides what two devices could fight over: character claims, vehicle seats, the
  clock / season / weather, and lobbies.
- The **world keeper** (the device that joined first) runs the clock and the random weather and
  tells everyone every 5 s. A change made on any device ([ ] keys, Y, U, the menu) goes to all.
- Vehicles: getting in asks the room for the seat. While someone else drives, your copy of that
  vehicle is kinematic and follows their states (`VehicleSim.remote`); you can't get in. When
  they get out, it stays where they left it.

## Not shared (yet)

- Wild animals, farm animals and chickens wander on their own on each screen.
- Someone who is an animal (the animal picker) shows to others as their human character.
- A vehicle that goes home after a race (or is towed) moves only on the device that did it,
  until someone drives it.
- Bests, medals and score boards stay on each device.
- Mini games other than the race courses and the drone time trials are single player.

## Making another game multiplayer (checklist)

1. Decide what it is: **racing** (everyone does the same thing, best time or score wins) or
   **shared** (players affect the same things: targets, balls, eggs).
2. Racing: set `multiplayer: 'race'` or `'drone'` on its `ActivitySpec`, or add a new kind to
   `RaceKind` in `protocol.ts` and handle it in `lobby.ts`. The lobby starts every racer's own
   run on one countdown and collects times; nothing else in the game changes. If racers would
   stand on the same spot, give them grid slots like `raceGrid` in `src/games/race/race.ts`.
   A points game needs placings sorted the other way: add `scoring` to the lobby.
3. Shared: the room must own the shared things (who popped which balloon). Add messages to
   `protocol.ts`, the rule to `server/room.ts` (pure, with a case in `tools/check-multiplayer.ts`),
   and apply the room's answers in the game. Never let two devices both decide.
4. Anything a player rides or holds that others should see: add it to `PlayerState` and draw it
   in `RemotePlayers.tsx`.
5. Test with two pages: `tests/e2e/multiplayer.spec.ts` shows how (`openTogether`, `settle`).

## Checks

- `npm run check:multiplayer`: room rules, snapshots, clock (Node, a second).
- `tests/e2e/multiplayer.spec.ts`: two pages walk together, share a vehicle, race a drone
  course and a race course (about 5 minutes each in software WebGL).

## Why WebSocket and not WebRTC

On a home network a WebSocket round trip is a few milliseconds. TCP only hurts when packets are
lost, which shows as a brief hitch that the snapshot buffer mostly hides. WebRTC would need
signalling and ICE and has more iPad quirks. All sends go through `sendNet`, so an unreliable
WebRTC channel can replace the socket for `state` messages later if Wi-Fi ever makes it worth it.
