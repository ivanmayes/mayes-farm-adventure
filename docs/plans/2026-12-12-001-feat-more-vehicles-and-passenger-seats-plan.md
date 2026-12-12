# More vehicles and passenger seats

Ivan, 2026-12-12 (voice): add a motorcycle and a few more vehicles so there is a real assortment;
let a passenger climb in the other side of the bigger vehicles and ride along; every new model
goes through the Blender thread before it is released.

## Passenger seats (built on branch `passenger-seats`, on top of PR 1)

- Two-seaters: UTV, old truck, red pickup, flatbed (and the golf cart below). Not the ATV, the
  tractor (one seat in the cab), the dirt bike or the mower.
- `VehicleSpec.passenger = { seat, exit }`: the driver's seat mirrored to the other side.
- Only in the shared farm. Playing alone, E always takes the wheel, as before.
- E next to a two-seater someone else drives: you climb in beside them (if that seat is free).
- E next to a free two-seater: the seat on the side you walked up to. A kid can climb in the
  passenger side and wait; whoever gets in the driver's side drives.
- E again: out on your own side. R / Start does nothing for a passenger (it's the driver's
  recover).
- The passenger gets the chase camera, the engine note (guessed from how the vehicle speeds up)
  and the minimap, but no dashboard, horn or lights.
- Room (`server/room.ts`): `riders` next to `seats`; one seat per player (taking either frees the
  other); a taken passenger seat sends `seat-denied` with `ride: true`; leaving frees it. The driver
  gets a "<name> hopped in" toast.
- Drawing: in a vehicle, a player's state carries `rp`, their position in the vehicle's frame, so
  every screen sits them on the vehicle where that screen draws it. A passenger never trails behind.
- Tests: `npm run check:multiplayer` (riders case), `tests/e2e/multiplayer.spec.ts` "a passenger
  rides along".

Later: a dirt bike pillion seat, kids in the truck bed, sliding across to the driver's seat.

## New vehicles (models first, in the Blender thread)

| Ride | Why it fits | Feel | Seats |
| --- | --- | --- | --- |
| Dirt bike (`dirtbike`) | The motorcycle Ivan asked for; trails, creek gravel, the race courses | Light (~110 kg + rider), quick, best jumper; leans into turns; low wade depth | 1 |
| Golf cart (`golfcart`) | Easy two-seater for the little ones, quiet electric hum, roof | Slow (~7 m/s), very stable, no 4WD | 2 |
| Riding mower (`mower`) | Every farm yard has one; leads to a "mow the yard" stripes game | Very slow (~3.5 m/s), tight turns, blade on/off leaves mown stripes | 1 |
| Skid steer (`skidsteer`) | Farm work toy: tank steering, lift the bucket, push bales | Slow, turns on the spot, bucket up/down on the tractor's loader keys | 1 |

Dirt bike physics: Rapier's ray-cast vehicle needs wheel pairs, so the bike uses two pairs of rays
close together (x about ±0.1 m), drawn as one front and one rear wheel, plus a righting torque in
`sim.ts` that holds the roll at a lean target (steer x speed). The body and rider lean visually.
The rider sits astride (the horse-riding leg pose in Player.tsx).

Status (2026-12-12): all four built. Blender models came in as Mac main 893336f (b51d975); the
specs, physics, voices, parking spots and model hookup are on branch `passenger-seats` (PR 2).

- Parking: golf cart (-196.5, -540), skid steer (-201, -540) and dirt bike (-205.5, -540) on past
  the tractor facing north; the mower by the yard beside the side-by-side (-136.5, -538) facing south.
- Dirt bike: rays in pairs at x = ±0.18 (`drawX: 0`, the second of each pair `hidden`); a righting
  torque in `sim.ts` and a nose-up limiter past ~10 degrees (it looped over backwards on full
  throttle without it); `VehicleSim.lean` from speed x yaw rate, drawn by rolling the model and
  the rider (`toDrawn`, `drawnQuat`); the fork steers with the front wheel in it; the rider sits astride.
- Skid steer: `spec.skid`, the sides push against each other and the yaw follows the stick.
- X on the mower and skid steer is the tool (`spec.tool`): deck down ("BLADES ON") / bucket up.
- Golf cart: electric (quiet voice, no exhaust) and a passenger seat.
- Checks: `npm run check:vehicles -- rides`; e2e "the dirt bike" and "the riding mower".

Not yet: race rides for the new kinds, mown stripes and a mowing game, the bucket carrying things,
the tool position shown to others in the shared farm.

## Blender contract (scripts/blender/props/vehicles.py, same as the others)

- Root `<kind>`, wheels `<kind>_wheel_front` / `<kind>_wheel_rear` (hub face +x, mirrored on the
  left in code); meshes ending `_lamp`, `_brake`, `_glass` get the lamp, brake-light and glass treatment.
- Chassis frame x right, y up, z forward, origin = physics body origin, real sizes.
- Dirt bike: also `dirtbike_fork` (fork, front fender, handlebars) with its pivot on the steering
  head, so code can steer it; one wheel each end.
- Mower: also `mower_deck` (cutting deck) so code can lower it.
- Skid steer: also `skidsteer_arms` (lift arms + bucket) with its pivot at the arm hinge.
- Golf cart: a bench wide enough for two, seats at x = ±0.3; a roof on four posts.
- Existing two-seaters: check the bench reads as two seats at the passenger spots
  (UTV x = +0.32, trucks x = +0.42) and add a grab handle on the passenger side.
