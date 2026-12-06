/**
 * Plants make way for you: grass and ferns lie down around the character and
 * along the line from the camera to it, so a fox in long grass or a bear in the
 * ferns stays in sight. One shared uniform, filled once a frame by the first
 * plant layer to draw (Grass or Understory), and a GLSL helper both shaders use.
 */
import * as THREE from 'three'
import { player } from '../player/motor'

/** x, z of the character, its clearing radius (m), and the clock time it was set at. */
export const plantClear = { uClear: { value: new THREE.Vector4(1e9, 1e9, 1, -1) } }

/** Clearing radius by body size: wider for a horse than a snake. */
export function updatePlantClear(time: number) {
  const u = plantClear.uClear.value
  if (u.w === time) return
  const m = player.motor
  u.set(m ? m.pos.x : 1e9, m ? m.pos.z : 1e9, m ? Math.max(0.7, m.body.radius * 2.2) : 1, time)
}

/**
 * GLSL: how tall a plant at wxz may stand, 1 = full height, down to 0.2 right
 * around the character and in a narrow lane to the camera. Also returns the
 * push direction (away from the character) in `away`.
 */
export const PLANT_CLEAR_GLSL = /* glsl */ `
uniform vec4 uClear;
float plantClear(vec2 wxz, out vec2 away) {
  vec2 a = uClear.xy;
  vec2 b = cameraPosition.xz;
  vec2 ab = b - a;
  float len2 = max(dot(ab, ab), 1e-4);
  float t = clamp(dot(wxz - a, ab) / len2, 0.0, 1.0);
  float lane = length(wxz - (a + ab * t));
  // The lane: blades between you and the camera, fading out right at the camera.
  float inLane = (1.0 - smoothstep(0.3, 0.8, lane)) * smoothstep(0.0, 0.15, t) * (1.0 - smoothstep(0.85, 1.0, t));
  float r = length(wxz - a);
  float around = 1.0 - smoothstep(uClear.z * 0.6, uClear.z * 1.4, r);
  away = r > 1e-3 ? (wxz - a) / r * around : vec2(0.0);
  return 1.0 - 0.8 * max(inLane, around);
}
`
