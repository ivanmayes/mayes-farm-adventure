---
title: Local multiplayer foundation - play together on the home Wi-Fi - Plan
type: feat
date: 2026-12-09
artifact_contract: ce-unified-plan/v1
product_contract_source: ce-plan-bootstrap
execution: code
---

# Local multiplayer foundation - play together on the home Wi-Fi - Plan

## Goal Capsule

- **Objective:** everyone at home can be in the same farm at once, each on their own computer or tablet, each as a different family character, walking, riding and racing together with movement that feels as instant as playing alone.
- **Means:** a small room server that runs inside the Vite dev/preview server on Ivan's Mac (WebSocket on `/mp`), a client net layer in `src/net/` (connection, clock sync, roster, snapshot interpolation), remote avatars, remote vehicles and drones, a shared clock and weather, and a race lobby that turns the drone time trials and the vehicle races into head-to-head races.
- **Authority:** Ivan's request in the project thread (2026-12-08: local only, one person per player, as low latency as possible, multiplayer drone and vehicle racing later) and his go-ahead on the scope summary (2026-12-09, `/lfg`) > this plan > CLAUDE.md, `docs/mini-games.md` and existing code.
- **Stop conditions:** stop and report if single-player play changes in any way when nobody else is connected, or if the existing e2e specs for races, drones, vehicles or the character fail.
- **Execution profile:** branch `multiplayer-foundation` off `github/main` a62ee2a, pushed to GitHub, pull request for Ivan. No merge to main until he says so.

---

## Product Contract

### Summary

Run the game on the Mac with `npm run dev -- --host` (or `npm run preview -- --host`) and open it on other devices on the home network. Each device joins one shared farm automatically, gets a family character nobody else is using, and sees everyone else walking, swimming, flying, driving and piloting drones. Vehicles have one driver at a time. Time of day and weather are the same for everyone. At a drone or race start ring, one player starts a race and everyone nearby can join it for a shared countdown and a placings card at the end.

### Problem Frame

The kids each play their own copy of the farm today. The whole game was built for one player: one motor, one camera, bests in one browser's `localStorage`. Ivan wants them in the same farm, on separate devices at home, without lag, and wants drone and vehicle racing to be the first games played against each other. Earlier mini games deliberately skipped pass-the-controller modes because "real multiplayer comes later"; this plan is that later, at foundation level.

### Requirements

**Joining**

- R1. When the page is served by the game's own dev or preview server, it joins the shared farm by itself. A page opened from a plain static host (no room server) plays alone exactly as today. `?test` pages stay alone unless the URL also has `mp`.
- R2. Leaving (closing the tab, losing Wi-Fi) removes that player from everyone else's farm within 3 seconds. A dropped connection retries by itself and rejoins with the same character when it is still free.
- R3. The HUD shows who is in the farm (a small names list) and a toast when someone joins or leaves.

**One person per player**

- R4. Each character (Explorer, Cora, Roland, Amirah and the others) can be claimed by one device at a time. The room server decides.
- R5. A device that asks for a character already in use is given the first free one, with a toast saying so. The character picker (P, the Player menu) skips characters other people are using and marks them as taken.

**Moving together**

- R6. Your own character, vehicle and drone are simulated on your own device with no network wait.
- R7. Everyone else's character is drawn from a short buffer of recent states (about 100 ms behind) so it moves smoothly with no stutter, with their animation (walk, jog, sprint, swim, jump, fly, sit, drive) and facing. Briefly late updates are covered by extrapolation for up to 250 ms.
- R8. You bump into other players' characters and into vehicles other people drive instead of passing through them.
- R9. Each device sends its state 30 times a second. On the home network the time from one device moving to it showing on another stays under about 150 ms.

**Vehicles and drones**

- R10. A vehicle has one driver at a time. Getting in asks the room server; a vehicle someone else is driving shows "Cora is driving" instead of "Get in".
- R11. The driver's device simulates the vehicle. Everyone else sees it move with the same smoothing as players. When the driver gets out, the vehicle stays where it was left on every screen.
- R12. Someone else's drone is drawn where they are flying it.

**Shared world**

- R13. Time of day, season and weather are the same for everyone. Changing them on any device (the [ ] keys, the Y key, the pause menu) changes them for all.

**Racing together**

- R14. At any drone time trial start ring (Hay Field Hop, Creek Tunnel, Bluff Line) or race course ring, starting a race while other players are in the farm opens a shared lobby for 10 seconds: everyone gets a "Cora started Creek Tunnel - go to the start ring to join" toast, and anyone who steps into the ring and presses E joins.
- R15. All racers in a lobby start on the same countdown, timed by the room server's clock so the "Go" lands on every screen at the same moment.
- R16. On the race courses, every racer picks their own ride (on foot or a vehicle). Two racers can't take the same vehicle; a racer whose chosen vehicle is taken gets the next free ride of that kind or goes on foot, and starts on their own grid slot beside the start line.
- R17. At the end everyone sees placings (1st, 2nd, ...) with times; a racer who quits or does not finish within 60 s of the winner shows as "did not finish". Personal bests, medals and score boards still work as in single player for each racer.

**Converting more games later**

- R18. `docs/multiplayer.md` explains the parts and has a checklist for making another mini game multiplayer; `docs/mini-games.md` links it.

### Success Criteria

- Two browser windows on one machine, and two devices on the home Wi-Fi, see each other walk around the farmstead smoothly.
- With nobody else connected, every existing e2e spec and `check:*` tool behaves as before.
- A head-to-head drone race and a head-to-head vehicle race can be run start to finish with placings.

### Scope Boundaries

- Home network only. No internet play, accounts, matchmaking, encryption or cheating protection.
- No split-screen on one screen.
- Wild animals, farm animals and chickens are not synced; each screen's animals wander on their own.
- Mini games other than drone time trials and the race courses stay single-player (the start card works as today for everyone).
- Players who become an animal (playable animals) are seen by others as their human character in v1.
- No voice or text chat.

#### Deferred to Follow-Up Work

- WebRTC unreliable data channels if Wi-Fi packet loss ever causes visible hitches (the transport is behind one interface so it can be swapped).
- Remote players shown in their animal bodies.
- Drone Balloon Pop and the other mini games as multiplayer.
- Shared score boards across devices (bests stay per device).
- Syncing wildlife.

---

## Planning Contract

### Key Technical Decisions

- **KTD1. WebSocket to a room server inside the Vite server, not WebRTC.** On a home network a WebSocket round trip is a few milliseconds; the cost of TCP shows only under packet loss. WebRTC would need signalling, ICE on the LAN, and has more Safari/iPad quirks. The room server attaches to Vite's own HTTP server (`configureServer` and `configurePreviewServer`), so the same `npm run dev -- --host` that serves the game also hosts the room on the same port and nothing new has to be started. `ws` is the only new dependency (free, Node only, not bundled into the client). The client talks through a small `Transport` interface so WebRTC can replace it later.
- **KTD2. Each device is the authority for what it controls.** Your character, the vehicle you are driving and your drone run on your device and are broadcast. The room server is the authority only for things two devices could fight over: character claims, vehicle seats, the shared clock and weather, and race lobbies. This gives zero input lag for your own movement (R6) and keeps all physics where it already runs. Cheating does not matter at home.
- **KTD3. Snapshot interpolation for everything remote.** Every state carries the sender's clock converted to server time; the receiver draws remote things at `serverNow - 100 ms`, interpolating between the two snapshots around that time, and extrapolating along the last velocity for up to 250 ms when packets are late. Clock offset comes from ping/pong every 2 s (keep the lowest-round-trip sample of the last few). 30 Hz send rate.
- **KTD4. JSON messages with short keys.** Seven players x 30 Hz x ~150 bytes is ~30 KB/s, nothing on a LAN. JSON keeps the protocol readable in dev tools and testable in Node. Positions are rounded to centimetres. Revisit only if profiling says so.
- **KTD5. The room server is a pure module.** `server/room.ts` has no `ws` import: it takes "connect / message / close" calls and returns messages to send, so `tools/check-multiplayer.ts` drives it in Node. `server/vitePlugin.ts` wires it to `ws`.
- **KTD6. Remote avatars reuse the player's look, not the player's brain.** `RemotePlayers.tsx` loads the remote character's GLB, applies the same `clipsFor`, `stylize`/`toonify` and tint, and plays the clip name the owner sends (the local Player already chooses one main clip a frame). Each remote avatar has a kinematic capsule collider in the player collision group, moved to the interpolated position, so the local motor bumps into it (R8). No wildlife-style brains, no physics simulation for them.
- **KTD7. Vehicles: the driver simulates, everyone else follows.** A vehicle driven by someone else is switched to kinematic-position-based on this device and moved to the interpolated pose; wheels are drawn from the sent wheel spin and steer. When nobody drives it, it goes back to a normal parked dynamic body at the last pose received. Seat requests go to the room server; the existing get-in code waits for the grant (instant when alone).
- **KTD8. A race lobby wraps the existing single-player runs.** The race and drone code keep running their own run on each device exactly as in single player. The lobby only (a) synchronises the start: every racer's run gets the same server start time and its countdown is shortened or lengthened to land "Go" on it; (b) assigns grid slots and rides; (c) collects finish times and shows placings. That keeps bests, medals, ghosts and score boards untouched.
- **KTD9. Multiplayer is off in `?test` unless asked for.** Existing specs never connect, so screenshots and timings cannot change. The new spec opens two pages with `?test&mp` against `vite preview`.

### Sequencing

U1 (protocol + room server) and U2 (client connection, clock, roster) first; then U3 (claims) and U4 (remote avatars) which give "walk around together"; then U5 (shared clock and weather), U6 (vehicles and drones), U7 (race lobby + drone/vehicle races), U8 (tests and docs). Each unit leaves the game working alone.

### Risks

- **Vite preview has no `configurePreviewServer` HTTP server upgrade on some versions.** Mitigation: verify in this Vite version; fall back to a standalone `npm run host` Node server if needed.
- **Kinematic switching of a Rapier vehicle body** may disturb the vehicle controller. Mitigation: skip `VehicleSim.step` for remote-driven vehicles and only set the next kinematic pose; test by driving on one page and watching on the other.
- **Loading every family GLB on every device** costs memory when many people play. Acceptable for 2-4 players; models are ~0.5 MB each.
- **Countdown alignment** depends on clock sync. On a LAN the offset error is a few ms, well inside what a kid notices.

### Assumptions

- Ivan's Mac is the host and runs `npm run dev -- --host`; other devices open `http://<mac-name>.local:5173`.
- Every device has the same build (the host serves it, so this holds).

---

## Implementation Units

### U1. Protocol and room server (`src/net/protocol.ts`, `server/room.ts`, `server/vitePlugin.ts`, `vite.config.ts`)

- Message types shared by client and server: `hello {want, name}`, `welcome {id, roster, clock, world, seats, lobbies}`, `join/leave`, `claim {character}` / `claimed`, `state {t, p:[x,y,z], yaw, clip, mode, ...}` relayed to others, `seat {vehicle, take|leave}` / `seats`, `world {hour, season, weather}`, `lobby` messages (open, join, start, finish, result), `ping {t}` / `pong {t, server}`.
- Room: players map, character claims (first come), seats, world state, lobbies with a 10 s join window, result collection with a 60 s DNF timeout after the first finish. Relays `state` to everyone but the sender.
- Vite plugin: `ws` WebSocketServer `noServer`, upgrade on `/mp`, for dev and preview servers. Logs the LAN URL(s) to open on other devices.
- Tests: `tools/check-multiplayer.ts` (claims, fallback claim, seat conflicts, leave frees claims and seats, lobby join window, start time in the future, placings and DNF).

### U2. Client connection, clock and roster (`src/net/connection.ts`, `clock.ts`, `roster.ts`, `snapshots.ts`)

- Connect when `mp` is enabled (served by the game server, not `?test` without `mp`, not `#solo`); reconnect with backoff.
- Clock offset from ping/pong; `serverNow()`.
- `useRoster` zustand store: me, players (id, name, character), seats, lobbies; toasts on join/leave.
- Snapshot buffer per remote entity: push, sample at render time (interpolate / extrapolate / hold).
- Tests: snapshot interpolation and extrapolation and clock maths in `check:multiplayer`.

### U3. Character claims (`src/world/store.ts`, character picker)

- On welcome, ask for the saved character; apply the granted one. `setCharacter` / `nextCharacter` ask the server when connected and skip taken characters; picker shows "taken by Roland".
- Test: second page asking for the same character gets another one.

### U4. Sending my state and drawing remote players (`src/net/sendLocal.ts`, `src/net/RemotePlayers.tsx`, `src/player/Player.tsx`)

- 30 Hz sampler of motor position, facing, main clip and its speed, mode (foot / driving vehicle kind / drone / swing...), drone pose.
- Player exposes the clip it chose this frame (`playerView.clip`, `playerView.facing`, `playerView.clipSpeed`) without changing what it does.
- RemotePlayers: one avatar per remote player, name tag above the head, kinematic capsule collider, drawn seated in a vehicle when driving.
- Test: e2e two pages, page B sees page A's player near A's position after A walks.

### U5. Shared clock and weather (`src/net/worldSync.ts`)

- Server holds `{hour, season, weather}`, plus the time it was set; clients advance hour locally and resync when someone changes it. Local changes (store subscriptions) are sent; received ones applied without echo.

### U6. Vehicles and drones (`src/net/vehicleSync.ts`, `src/vehicles/sim.ts`, `Vehicles.tsx`, `src/player/Player.tsx`, `src/net/RemoteDrones.tsx`)

- Seat request on get-in; "X is driving" prompt for taken vehicles.
- Driver sends vehicle pose (position, rotation, speed, steer) with its state; others mark the sim `remote = true` (kinematic, step skipped) and set the interpolated pose; on leave, last pose kept and the sim returns to dynamic.
- Remote drones drawn with the drone model at the sent pose.

### U7. Race lobby (`src/net/lobby.ts`, `src/games/race/race.ts`, `src/games/drone/droneGames.ts`, `src/games/activities.ts`, placings card)

- `activities.ts`: a hook so a spec can mark itself `multiplayer: 'race'`; starting such an activity while others are connected opens a lobby instead of starting right away; the starter and joiners all start at the lobby's server start time (countdown stretched to match).
- Race courses: grid slots beside the start pose; ride claim through seats; a taken ride falls back as R16 says.
- Finish/quit reports to the lobby; placings card in the HUD.
- Tests: `check:multiplayer` lobby logic; e2e two pages race a drone course with the test hooks finishing it.

### U8. Docs and checks (`docs/multiplayer.md`, `docs/mini-games.md`, README, `package.json`)

- How to host and join, the parts, the authority rules, the checklist for converting a game.
- `npm run check:multiplayer`; `tests/e2e/multiplayer.spec.ts`.

---

## Verification Contract

- `npm run build` passes.
- `npm run check:multiplayer` passes (room logic, snapshots, clock).
- `tests/e2e/multiplayer.spec.ts` passes: two pages join, claims differ, each sees the other move, a shared time change reaches the other page, a vehicle seat cannot be taken twice, a two-player drone race starts together and shows placings.
- Existing specs most likely to be touched pass unchanged: `character`, `vehicles`, `race`, `drone`, `skins`, `sky`, `games`.

## Definition of Done

All units built, the verification above green, docs written, pull request open for Ivan with how to try it on two devices.
