import { create } from 'zustand'
import type { Heightmap } from '../terrain/heightmap'
import { CHARACTERS, characterById } from '../player/characters'
import type { VehicleKind } from '../vehicles/specs'
import type { StuckReason } from '../vehicles/sim'

/**
 * walk: you control the character (on foot, swimming or flying).
 * free: the phase 1 spectator camera, flies through everything.
 * tour: automatic flight over the farm.
 */
export type CameraMode = 'walk' | 'free' | 'tour'

/** What the character is doing, shown in the HUD. */
export type PlayerStatus = 'idle' | 'swinging' | 'climbing' | 'walking' | 'jogging' | 'sprinting' | 'crouching' | 'jumping' | 'falling' | 'wading' | 'swimming' | 'flying' | 'emote' | 'driving' | 'riding' | 'burrowing' | 'scurrying' | 'digging'

interface WorldState {
  heightmap: Heightmap | null
  setHeightmap: (hm: Heightmap) => void

  mode: CameraMode
  setMode: (m: CameraMode) => void

  /** Base flying speed in m/s for the free camera (scroll wheel changes it). */
  speed: number
  setSpeed: (s: number) => void

  /** Bumped to ask the camera / character to go back to the start. */
  resetToken: number
  reset: () => void

  /** Touch input, written by the on-screen joystick. x: strafe, y: forward. */
  touchMove: { x: number; y: number }
  touchLift: number

  /** Character state for the HUD (written a few times a second, not every frame). */
  status: PlayerStatus
  flying: boolean
  /** On a trampoline: the HUD shows its controls. */
  bouncing: boolean
  /** Playing the mole (src/games/mole): under the ground, up on top, or in the deep dig. */
  mole: '' | 'under' | 'up' | 'deep'
  /** Show skeleton, capsule and nearby colliders. */
  debug: boolean
  toggleDebug: () => void
  gamepad: string

  /** The vehicle you're driving, if any. */
  driving: VehicleKind | null
  /** The vehicle you ride in as a passenger (shared farm), if any. */
  riding: VehicleKind | null
  /** Dashboard for the HUD, written a few times a second while driving. */
  dash: { speed: number; fourWD: boolean; lowRange: boolean; hasRange: boolean; switchable: boolean; lights: boolean; stuck: StuckReason; surface: string; gear: string; tach: number; tool: string; toolOn: boolean }
  /** "Get in" hint when you're next to a vehicle. */
  prompt: string
  /** A full-screen HUD panel (the map) has the controls; the game ignores input. */
  uiBlocking: boolean
  /** Pause menu open: the world stops (the Canvas frame loop is off). */
  paused: boolean
  /** Fast travel: bumped token plus where to go (x, z, camera yaw in degrees as in #at=). */
  travel: { token: number; x: number; z: number; yawDeg: number }
  travelTo: (x: number, z: number, yawDeg: number) => void
  /** Which playable character (id from src/player/characters). Remembered between visits; #char=<id> picks one. */
  character: string
  setCharacter: (id: string) => void
  nextCharacter: () => void
  /** The animal you are (src/animals), or null for the human. Set on change, never per frame. */
  animal: string | null
  /** The animal picker: which entry is highlighted, or null when it's closed. */
  animalPicker: number | null
}

/**
 * In the shared farm (src/net) the room decides who is which character: picking one asks the
 * room (claim), and only its answer (apply) switches. Playing alone, claim is null and picking
 * switches at once. taken() lists characters other people are playing.
 */
export const characterGate: {
  claim: ((id: string) => void) | null
  taken: () => ReadonlySet<string>
  apply: (id: string) => void
} = {
  claim: null,
  taken: () => new Set(),
  apply: (id) => {
    const character = characterById(id).id
    saveCharacter(character)
    useWorld.setState({ character })
  },
}

const CHARACTER_KEY = 'farm-adventure.character'
function initialCharacter() {
  const fromHash = location.hash.match(/char=([\w-]+)/)?.[1]
  let saved: string | null = null
  try {
    saved = localStorage.getItem(CHARACTER_KEY)
  } catch {
    /* storage blocked */
  }
  return characterById(fromHash ?? saved ?? '').id
}
function saveCharacter(id: string) {
  try {
    localStorage.setItem(CHARACTER_KEY, id)
  } catch {
    /* storage blocked */
  }
}

export const useWorld = create<WorldState>((set) => ({
  heightmap: null,
  setHeightmap: (heightmap) => set({ heightmap }),
  mode: 'walk',
  setMode: (mode) => set({ mode }),
  speed: 20,
  setSpeed: (speed) => set({ speed: Math.min(Math.max(speed, 2), 200) }),
  resetToken: 0,
  reset: () => set((s) => ({ resetToken: s.resetToken + 1, mode: 'walk' })),
  touchMove: { x: 0, y: 0 },
  touchLift: 0,
  status: 'idle',
  flying: false,
  bouncing: false,
  mole: '',
  debug: false,
  toggleDebug: () => set((s) => ({ debug: !s.debug })),
  gamepad: '',
  character: initialCharacter(),
  setCharacter: (id) => {
    const character = characterById(id).id
    if (characterGate.claim) return characterGate.claim(character)
    saveCharacter(character)
    set({ character })
  },
  nextCharacter: () => {
    const s = useWorld.getState()
    const taken = characterGate.taken()
    const i = CHARACTERS.findIndex((c) => c.id === s.character)
    // The next one nobody else is playing.
    let character = s.character
    for (let k = 1; k <= CHARACTERS.length; k++) {
      const c = CHARACTERS[(i + k) % CHARACTERS.length].id
      if (!taken.has(c)) { character = c; break }
    }
    if (character === s.character) return
    if (characterGate.claim) return characterGate.claim(character)
    saveCharacter(character)
    set({ character })
  },
  animal: null,
  animalPicker: null,
  driving: null,
  riding: null,
  dash: { speed: 0, fourWD: false, lowRange: false, hasRange: false, switchable: false, lights: false, stuck: '', surface: '', gear: 'N', tach: 0, tool: '', toolOn: false },
  prompt: '',
  uiBlocking: false,
  paused: false,
  travel: { token: 0, x: 0, z: 0, yawDeg: 0 },
  travelTo: (x, z, yawDeg) => set((s) => ({ travel: { token: s.travel.token + 1, x, z, yawDeg }, mode: 'walk' })),
}))

/** Non-reactive access for per-frame code. */
export const world = () => useWorld.getState()
