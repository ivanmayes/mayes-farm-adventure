import { takenCharacters } from '../net/roster'
import { Suspense, useEffect, useMemo, useRef, useState } from 'react'
import { create } from 'zustand'
import { Canvas, useFrame } from '@react-three/fiber'
import { OrbitControls, useGLTF } from '@react-three/drei'
import * as THREE from 'three'
import { clone as cloneSkinned } from 'three/examples/jsm/utils/SkeletonUtils.js'
import { CHARACTERS, MANNEQUIN_URL, characterById, type CharacterDef } from '../player/characters'
import { stylize, toonify } from '../player/characters/stylize'
import { clipsFor } from '../player/characters/retarget'
import { createCharacterFx } from '../player/characters/fx'
import { WEARABLES, canWear, useCosmetics, wearingKey, wearingOf, type Slot, type Wearing } from '../player/characters/cosmetics'
import { HAS_OUTFITS } from '../player/characters/outfit'
import { BOTTOMS, CAN_DRESS, TOPS } from '../player/characters/attire'
import { HEADWEAR } from '../player/characters/headwear'
import { COSTUMES } from '../player/characters/costumes'
import { dress } from '../player/characters/dress'
import { UNLOCKS } from '../games/unlocks'
import { readPad, heldNow, BTN } from './hud/mapPad'
import { PadGlyph } from './hud/MapScreen'
import { useWorld } from '../world/store'
import './hud/games.css'
import './wardrobe.css'

/**
 * The dressing room: pick who you play as and what they wear, with the kid standing there, alive
 * (breathing, blinking, hair and cape moving). Drag to turn them round.
 * O opens it. Left / right (A D, LB RB) picks the kid, Q / E (X / Y) the shelf (tops, pants, hair and hats,
 * scarf or cape, costumes), up / down (W S, D-pad) the thing on it. Esc / O / B closes.
 * Most things are won on the score boards (src/games/unlocks.ts) and say how while they are locked.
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

function Kid({ def, wearing }: { def: CharacterDef; wearing: Wearing }) {
  const { scene } = useGLTF(def.url)
  const mannequin = useGLTF(MANNEQUIN_URL)
  const model = useMemo(() => {
    const m = cloneSkinned(scene)
    if (def.painted) stylize(m)
    if (def.toon) toonify(m)
    m.traverse((o) => { if ((o as THREE.Mesh).isMesh) o.frustumCulled = false })
    return m
  }, [scene, def.painted, def.toon])
  const fx = useMemo(() => createCharacterFx(model, def.id), [model, def.id])
  const mixer = useMemo(() => new THREE.AnimationMixer(model), [model])
  useEffect(() => {
    const clip = clipsFor(def.ownSkeleton, mannequin, model).find((c) => c.name === 'Idle_Loop')
    if (clip) mixer.clipAction(clip).play()
    return () => { mixer.stopAllAction() }
  }, [mixer, mannequin, model, def.ownSkeleton])
  const key = wearingKey(wearing)
  useEffect(() => {
    dress(model, def.id, fx, wearing)
    return () => fx.dispose()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [fx, model, def.id, key])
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

const howTo = (id: string) => UNLOCKS.find((u) => u.id === id)?.how ?? ''
const RAINBOW = 'conic-gradient(#ff5d5d, #ffd34d, #5ddc7a, #4da3ff, #c66bff, #ff5d5d)'
const half = (a: string, b: string) => `linear-gradient(135deg, ${a} 50%, ${b} 50%)`

interface Item { id: string; name: string; color: string; ring?: string }
interface Shelf { slot: Slot; name: string; none: string; items: Item[]; /** Which kids can use it. */ fits: (character: string) => boolean }
const SHELVES: Shelf[] = [
  { slot: 'top', name: 'Tops', none: 'Own shirt', fits: (c) => CAN_DRESS.has(c), items: TOPS.map((t) => ({ id: t.id, name: t.name, color: t.pattern === 'tiedye' ? RAINBOW : half(t.a, t.b), ring: t.decal?.color })) },
  { slot: 'bottom', name: 'Pants', none: 'Own pants', fits: (c) => CAN_DRESS.has(c), items: BOTTOMS.map((t) => ({ id: t.id, name: t.name, color: t.pattern === 'rainbow' ? RAINBOW : half(t.a, t.b) })) },
  { slot: 'head', name: 'Hair and hats', none: 'Nothing on top', fits: () => true, items: HEADWEAR.map((h) => ({ id: h.id, name: h.name, color: h.color, ring: h.accent })) },
  { slot: 'item', name: 'Scarf or cape', none: 'Nothing extra', fits: () => true, items: WEARABLES.map((w) => ({ id: w.id, name: w.name, color: w.color, ring: w.accent })) },
  {
    slot: 'outfit', name: 'Costumes', none: 'No costume', fits: (c) => CAN_DRESS.has(c) || HAS_OUTFITS.has(c),
    items: COSTUMES.map((c) => ({ id: c.id, name: c.name, color: c.colours?.rainbow ? RAINBOW : half(c.swatch[0], c.swatch[1]), ring: c.colours?.shoes })),
  },
]
const shelvesFor = (character: string) => SHELVES.filter((s) => s.fits(character) && (s.slot !== 'outfit' || CAN_DRESS.has(character) || HAS_OUTFITS.has(character)))
/** A costume this kid's model can't take (the silly suits need the clothes mask; colour sets the outfit mask). */
const itemFits = (shelf: Shelf, id: string, character: string) => {
  if (shelf.slot !== 'outfit') return true
  const c = COSTUMES.find((x) => x.id === id)
  return !!c && (c.colours ? HAS_OUTFITS : CAN_DRESS).has(character)
}

function Room() {
  const character = useWorld((s) => s.character)
  const setCharacter = useWorld((s) => s.setCharacter)
  const pad = useWorld((s) => !!s.gamepad)
  const wornMap = useCosmetics((s) => s.worn)
  const wear = useCosmetics((s) => s.wear)
  const def = characterById(character)
  const wearing = wearingOf(character, wornMap)
  const shelves = shelvesFor(character)
  const [tab, setTab] = useState<Slot>('top')
  const shelf = shelves.find((s) => s.slot === tab) ?? shelves[0]
  const items = shelf.items.filter((i) => itemFits(shelf, i.id, character))
  const onId = { item: wearing.neck?.id, outfit: wearing.costume?.id, top: wearing.costume ? '' : wearing.look.top?.id, bottom: wearing.costume ? '' : wearing.look.bottom?.id, head: wearing.costume?.look ? '' : wearing.head?.id }[shelf.slot] ?? ''
  const won = SHELVES.flatMap((s) => s.items).filter((i) => canWear(character, i.id)).length
  const total = SHELVES.reduce((n, s) => n + s.items.length, 0)

  const step = useRef({ kid: (_d: number) => {}, item: (_d: number) => {}, shelf: (_d: number) => {} })
  step.current.kid = (d) => {
    const i = CHARACTERS.findIndex((c) => c.id === character)
    const taken = takenCharacters()
    for (let k = 1; k <= CHARACTERS.length; k++) {
      const c = CHARACTERS[(i + d * k + CHARACTERS.length * k) % CHARACTERS.length]
      if (!taken.has(c.id)) return setCharacter(c.id)
    }
  }
  step.current.shelf = (d) => {
    const i = shelves.indexOf(shelf)
    setTab(shelves[(i + d + shelves.length) % shelves.length].slot)
  }
  step.current.item = (d) => {
    // skip the ones not earned yet
    const ids = ['', ...items.map((i) => i.id)]
    let i = Math.max(0, ids.indexOf(onId))
    for (let n = 0; n < ids.length; n++) {
      i = (i + d + ids.length) % ids.length
      if (!ids[i] || canWear(character, ids[i])) { wear(character, ids[i], shelf.slot); return }
    }
  }

  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      if (e.code === 'Escape' || e.code === 'KeyO') { e.preventDefault(); openWardrobe(false); return }
      if (e.code === 'ArrowLeft' || e.code === 'KeyA') step.current.kid(-1)
      else if (e.code === 'ArrowRight' || e.code === 'KeyD') step.current.kid(1)
      else if (e.code === 'ArrowUp' || e.code === 'KeyW') step.current.item(-1)
      else if (e.code === 'ArrowDown' || e.code === 'KeyS') step.current.item(1)
      else if (e.code === 'KeyQ') step.current.shelf(-1)
      else if (e.code === 'KeyE') step.current.shelf(1)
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
      if (P.has(BTN.X)) step.current.shelf(-1)
      if (P.has(BTN.Y)) step.current.shelf(1)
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
          {pad ? (
            <span className="records-keys">
              <PadGlyph b="LB" /><PadGlyph b="RB" /> kid
              <PadGlyph b="X" /><PadGlyph b="Y" /> shelf
              <kbd className="keycap">D-pad ↕</kbd> pick
              <PadGlyph b="B" /> close
            </span>
          ) : (
            <span className="records-keys">Drag to turn <kbd className="keycap">←→</kbd> kid <kbd className="keycap">Q</kbd><kbd className="keycap">E</kbd> shelf <kbd className="keycap">↑↓</kbd> pick <kbd className="keycap">Esc</kbd> close</span>
          )}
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
                <Kid key={def.id} def={def} wearing={wearing} />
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
            <div className="wardrobe-tabs" role="tablist" aria-label="Shelves">
              {shelves.map((s) => (
                <button key={s.slot} role="tab" aria-selected={s === shelf} className={s === shelf ? 'is-on' : ''} onClick={(e) => { setTab(s.slot); e.currentTarget.blur() }}>{s.name}</button>
              ))}
            </div>
            {wearing.costume?.look && shelf.slot !== 'outfit' && shelf.slot !== 'item' && <p className="wardrobe-note">The {wearing.costume.name.toLowerCase()} covers this. Take the costume off to see it.</p>}
            <ul className="wardrobe-list" aria-label={shelf.name}>
              <Choice name={shelf.slot === 'top' || shelf.slot === 'bottom' ? `${def.name}'s ${shelf.none.toLowerCase()}` : shelf.none} on={!onId} character={character} pick={() => wear(character, '', shelf.slot)} />
              {items.map((o) => (
                <Choice key={o.id} name={o.name} color={o.color} ring={o.ring} id={o.id} on={o.id === onId} character={character} pick={() => wear(character, o.id, shelf.slot)} />
              ))}
            </ul>
            <p className="wardrobe-count">{won} of {total} things to wear won. Play the games to win more!</p>
          </div>
        </div>
      </div>
    </div>
  )
}
