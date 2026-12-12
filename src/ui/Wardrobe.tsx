import { takenCharacters } from '../net/roster'
import { Suspense, useEffect, useMemo, useRef } from 'react'
import { create } from 'zustand'
import { Canvas, useFrame } from '@react-three/fiber'
import { OrbitControls, useGLTF } from '@react-three/drei'
import * as THREE from 'three'
import { clone as cloneSkinned } from 'three/examples/jsm/utils/SkeletonUtils.js'
import { CHARACTERS, MANNEQUIN_URL, characterById, type CharacterDef } from '../player/characters'
import { stylize, toonify } from '../player/characters/stylize'
import { clipsFor } from '../player/characters/retarget'
import { createCharacterFx } from '../player/characters/fx'
import { WEARABLES, canWear, outfitOf, useCosmetics, wornBy, type CosmeticId, type Wearable } from '../player/characters/cosmetics'
import { HAS_OUTFITS, OUTFITS, setOutfit, type Outfit } from '../player/characters/outfit'
import { UNLOCKS } from '../games/unlocks'
import { readPad, heldNow, BTN } from './hud/mapPad'
import { useWorld } from '../world/store'
import './hud/games.css'
import './wardrobe.css'

/**
 * The dressing room: pick who you play as and what they wear, with the kid standing there, alive
 * (breathing, blinking, hair and cape moving). Drag to turn them round.
 * O opens it. Left / right (A D, LB RB) picks the kid, up / down (W S, D-pad) what they wear,
 * Esc / O / B closes. Scarves and capes are earned on the score boards (src/games/unlocks.ts).
 */
export const useWardrobe = create<{ open: boolean }>(() => ({ open: false }))

export function openWardrobe(open = !useWardrobe.getState().open) {
  if (open && typeof document !== 'undefined' && document.pointerLockElement) document.exitPointerLock()
  useWardrobe.setState({ open })
  useWorld.setState({ uiBlocking: open })
}

export function Wardrobe() {
  const open = useWardrobe((s) => s.open)
  return open ? <Room /> : null
}

function Kid({ def, worn, outfit }: { def: CharacterDef; worn: Wearable | null; outfit: Outfit | null }) {
  const { scene } = useGLTF(def.url)
  const mannequin = useGLTF(MANNEQUIN_URL)
  const model = useMemo(() => {
    const m = cloneSkinned(scene)
    if (def.painted) stylize(m)
    if (def.toon) toonify(m)
    m.traverse((o) => { if ((o as THREE.Mesh).isMesh) o.frustumCulled = false })
    return m
  }, [scene, def.painted, def.toon])
  const fx = useMemo(() => createCharacterFx(model), [model])
  const mixer = useMemo(() => new THREE.AnimationMixer(model), [model])
  useEffect(() => {
    const clip = clipsFor(def.ownSkeleton, mannequin, model).find((c) => c.name === 'Idle_Loop')
    if (clip) mixer.clipAction(clip).play()
    return () => { mixer.stopAllAction() }
  }, [mixer, mannequin, model, def.ownSkeleton])
  useEffect(() => {
    fx.wear(worn)
    return () => fx.dispose()
  }, [fx, worn])
  useEffect(() => setOutfit(model, def.id, outfit), [model, def.id, outfit])
  useFrame((_, dt) => {
    mixer.update(dt)
    fx.update(dt)
  })
  return <primitive object={model} scale={def.scale} />
}

/** One thing to put on: greyed out with how to earn it until the score boards unlock it. */
function Choice({ name, color, ring, id, on, character, pick }: { name: string; color?: string; ring?: string; id?: string; on: boolean; character: string; pick: () => void }) {
  const ok = !id || canWear(character, id)
  return (
    <li>
      <button className={`${on ? 'is-on' : ''} ${ok ? '' : 'is-locked'}`} disabled={!ok} aria-pressed={on} onClick={(e) => { pick(); e.currentTarget.blur() }}>
        <span className="wardrobe-swatch" style={{ background: color ?? 'transparent', borderColor: ring }} />
        <span className="wardrobe-item">
          <b>{name}</b>
          {!ok && id && <small>{howTo(id)}</small>}
        </span>
        {!ok && <span className="wardrobe-lock" aria-label="Locked">🔒</span>}
      </button>
    </li>
  )
}

const OPTIONS: (Wearable | null)[] = [null, ...WEARABLES]
const howTo = (id: string) => UNLOCKS.find((u) => u.id === id)?.how ?? ''

function Room() {
  const character = useWorld((s) => s.character)
  const setCharacter = useWorld((s) => s.setCharacter)
  const wornMap = useCosmetics((s) => s.worn)
  const wear = useCosmetics((s) => s.wear)
  const def = characterById(character)
  const worn = wornBy(character, wornMap)
  const outfit = outfitOf(character, wornMap)

  const step = useRef({ kid: (_d: number) => {}, item: (_d: number) => {} })
  step.current.kid = (d) => {
    const i = CHARACTERS.findIndex((c) => c.id === character)
    const taken = takenCharacters()
    for (let k = 1; k <= CHARACTERS.length; k++) {
      const c = CHARACTERS[(i + d * k + CHARACTERS.length * k) % CHARACTERS.length]
      if (!taken.has(c.id)) return setCharacter(c.id)
    }
  }
  step.current.item = (d) => {
    // skip the ones not earned yet
    let i = OPTIONS.findIndex((o) => (o?.id ?? '') === (worn?.id ?? ''))
    for (let n = 0; n < OPTIONS.length; n++) {
      i = (i + d + OPTIONS.length) % OPTIONS.length
      const o = OPTIONS[i]
      if (!o || canWear(character, o.id)) { wear(character, o?.id ?? ''); return }
    }
  }

  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      if (e.code === 'Escape' || e.code === 'KeyO') { e.preventDefault(); openWardrobe(false); return }
      if (e.code === 'ArrowLeft' || e.code === 'KeyA') step.current.kid(-1)
      else if (e.code === 'ArrowRight' || e.code === 'KeyD') step.current.kid(1)
      else if (e.code === 'ArrowUp' || e.code === 'KeyW') step.current.item(-1)
      else if (e.code === 'ArrowDown' || e.code === 'KeyS') step.current.item(1)
      else return
      e.preventDefault()
    }
    window.addEventListener('keydown', key)
    return () => window.removeEventListener('keydown', key)
  }, [])

  // Gamepad: the game's input is paused while this is open, so poll it here.
  useEffect(() => {
    const prev = heldNow()
    let raf = 0
    const loop = () => {
      raf = requestAnimationFrame(loop)
      const f = readPad(prev)
      if (!f) return
      const P = f.pressed
      if (P.has(BTN.B) || P.has(BTN.START)) { openWardrobe(false); return }
      if (P.has(BTN.LB) || P.has(BTN.LEFT)) step.current.kid(-1)
      if (P.has(BTN.RB) || P.has(BTN.RIGHT)) step.current.kid(1)
      if (P.has(BTN.UP)) step.current.item(-1)
      if (P.has(BTN.DOWN)) step.current.item(1)
    }
    raf = requestAnimationFrame(loop)
    return () => cancelAnimationFrame(raf)
  }, [])

  const height = 1.75 * def.scale
  return (
    <div className="records-backdrop wardrobe-backdrop" onClick={(e) => { if (e.target === e.currentTarget) openWardrobe(false) }}>
      <div className="records wardrobe" role="dialog" aria-label="Dressing room">
        <div className="records-head">
          <h2>Dressing room</h2>
          <span className="records-keys">Drag to turn <span className="keycap">O</span> close</span>
        </div>
        <div className="wardrobe-body">
          <div className="wardrobe-stage">
            <Canvas shadows camera={{ position: [0.9, 1.0, 2.9], fov: 32 }} gl={{ toneMapping: THREE.ACESFilmicToneMapping }}>
              <hemisphereLight args={['#fff1d6', '#6b5a3c', 1.4]} />
              <directionalLight position={[2.5, 5, 4]} intensity={2.3} castShadow shadow-mapSize={[1024, 1024]} shadow-bias={-0.0004} shadow-normalBias={0.02} />
              <mesh rotation-x={-Math.PI / 2} receiveShadow>
                <circleGeometry args={[1.1, 40]} />
                <meshStandardMaterial color="#b9925a" />
              </mesh>
              <Suspense fallback={null}>
                <Kid key={def.id} def={def} worn={worn} outfit={outfit} />
              </Suspense>
              <OrbitControls target={[0, height * 0.5, 0]} enablePan={false} enableZoom={false} minPolarAngle={1.0} maxPolarAngle={1.62} autoRotate autoRotateSpeed={1.2} />
            </Canvas>
            <div className="wardrobe-name">
              <button aria-label="Previous character" onClick={() => step.current.kid(-1)}>‹</button>
              <strong>{def.name}</strong>
              <button aria-label="Next character" onClick={() => step.current.kid(1)}>›</button>
            </div>
          </div>
          <div className="wardrobe-lists">
            <h3>Scarf or cape</h3>
            <ul className="wardrobe-list" aria-label="Wear">
              {OPTIONS.map((o) => (
                <Choice key={o?.id ?? 'none'} name={o ? o.name : 'Nothing extra'} color={o?.color} ring={o?.accent} id={o?.id} on={(o?.id ?? '') === (worn?.id ?? '')} character={character} pick={() => wear(character, o?.id ?? '')} />
              ))}
            </ul>
            {HAS_OUTFITS.has(character) && (
              <>
                <h3>Clothes</h3>
                <ul className="wardrobe-list" aria-label="Clothes">
                  <Choice name={`${def.name}'s own clothes`} on={!outfit} character={character} pick={() => wear(character, '', 'outfit')} />
                  {OUTFITS.map((o) => (
                    <Choice key={o.id} name={o.name} color={o.rainbow ? 'conic-gradient(#ff5d5d, #ffd34d, #5ddc7a, #4da3ff, #c66bff, #ff5d5d)' : `linear-gradient(135deg, ${o.shirt} 50%, ${o.pants} 50%)`} ring={o.shoes} id={o.id} on={outfit?.id === o.id} character={character} pick={() => wear(character, o.id as CosmeticId, 'outfit')} />
                  ))}
                </ul>
              </>
            )}
          </div>
        </div>
      </div>
    </div>
  )
}
