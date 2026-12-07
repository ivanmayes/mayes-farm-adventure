import { useEffect, useMemo, useRef } from 'react'
import { useFrame } from '@react-three/fiber'
import * as THREE from 'three'
import type { Heightmap } from '../terrain/heightmap'
import { rockPondLayout, ROCK_LOG_RADIUS, ROCK_POST_HEIGHT, type RockPondLayout } from '../games/rocks/layout'
import { rockHand, rocksInHand, tickRocks, previewHops } from '../games/rocks/rocks'
import { boardRows, boardVersion, type BoardRow } from '../games/rocks/board'
import { rockAssist, useRockAssist } from '../games/rocks/assist'
import { mulberry32 } from '../world/geometry'
import { player } from '../player/motor'
import { frameInput } from '../controls/frameInput'
import { registerGameState } from '../debug/testHooks'
import { aimState } from '../games/aim'

/**
 * The rock games' pieces at the big pond (logic in src/games/rocks): two rock
 * piles, can posts along the north edge, a floating log, three floating
 * rings that flash when a skip goes through, a red buoy, the help sign and the
 * skip board, a painted plank with each player's bests on the level the help sign is on.
 */

const mat = {
  wood: new THREE.MeshStandardMaterial({ color: '#8a5a34', roughness: 0.9, flatShading: true }),
  post: new THREE.MeshStandardMaterial({ color: '#6d4a2e', roughness: 0.95, flatShading: true }),
  log: new THREE.MeshStandardMaterial({ color: '#7a6a58', roughness: 0.95, flatShading: true }),
  flat: new THREE.MeshStandardMaterial({ color: '#d9d2c1', roughness: 0.9, flatShading: true }),
  big: new THREE.MeshStandardMaterial({ color: '#a39a8a', roughness: 0.95, flatShading: true }),
  buoy: new THREE.MeshStandardMaterial({ color: '#d8392b', roughness: 0.5 }),
  pole: new THREE.MeshStandardMaterial({ color: '#f6f1e4', roughness: 0.5 }),
}
/** One material per floating ring, so each can glow on its own when a stone skips through it. */
const ringMats = [0, 1, 2].map(() => new THREE.MeshStandardMaterial({ color: '#f6f1e4', emissive: '#000000', roughness: 0.5 }))
const RING_GLOW = new THREE.Color('#f0c86a')
const HOPS = 5
const hopMats = Array.from({ length: HOPS }, () => new THREE.MeshBasicMaterial({ color: '#fff3c4', transparent: true, depthWrite: false }))

export function RockPond({ hm }: { hm: Heightmap }) {
  const l = useMemo(() => rockPondLayout(hm), [hm])
  const rings = useRef<THREE.Mesh[]>([])
  const buoy = useRef<THREE.Group>(null)
  const hopDots = useRef<THREE.Mesh[]>([])
  const hopPts = useMemo(() => [] as THREE.Vector3[], [])

  useEffect(() => registerGameState('rocks', () => ({
    holding: rockHand.kind,
    inHand: Number.isFinite(rocksInHand()) ? rocksInHand() : -1,
    tilt: Math.round(rockHand.tilt),
    assist: useRockAssist.getState().level,
    arc: aimState.path.length,
    thrown: rockHand.thrown,
    last: rockHand.last,
    board: boardRows().slice(0, 6).map((r) => ({ name: r.name, ...r.best })),
    boardLevel: useRockAssist.getState().level,
    hops: previewHops([], HOPS),
  })), [])

  useFrame((_, rawDt) => {
    const dt = Math.min(rawDt, 1 / 20)
    const p = player.motor?.pos
    tickRocks(dt, p ? { x: p.x, z: p.z } : undefined, frameInput.zoom)
    const t = rockHand.time
    rings.current.forEach((m, i) => {
      const k = Math.max(0, 1 - (t - rockHand.ringFlash[i]) / 1.2)
      ;(m.material as THREE.MeshStandardMaterial).emissive.copy(RING_GLOW).multiplyScalar(k)
      m.position.y = l.level + 0.04 + Math.sin(t * 1.7 + i) * 0.02
    })
    if (buoy.current) buoy.current.position.y = l.level + Math.sin(t * 1.3) * 0.04
    // Where the stone will skip (Easy / Normal): rings on the water, fainter for later hops.
    const n = previewHops(hopPts, HOPS)
    hopDots.current.forEach((m, i) => {
      m.visible = i < n
      if (i < n) {
        m.position.copy(hopPts[i]).setY(hopPts[i].y + 0.03)
        ;(m.material as THREE.MeshBasicMaterial).opacity = 0.75 - i * 0.12
        m.scale.setScalar(1 + Math.sin(t * 6 - i) * 0.08)
      }
    })
  })

  return (
    <group>
      <Pile at={l.piles.flat} kind="flat" />
      <Pile at={l.piles.big} kind="big" />
      {l.posts.map((p, i) => (
        <mesh key={i} material={mat.post} position={[p.x, p.y + ROCK_POST_HEIGHT / 2 - 0.3, p.z]} castShadow>
          <cylinderGeometry args={[0.07, 0.09, ROCK_POST_HEIGHT + 0.6, 6]} />
        </mesh>
      ))}
      <mesh material={mat.log} position={[l.log.x, l.log.y, l.log.z]} rotation={[Math.PI / 2, 0, 0]} castShadow>
        <cylinderGeometry args={[ROCK_LOG_RADIUS, ROCK_LOG_RADIUS * 1.15, l.log.length, 8]} />
      </mesh>
      {l.rings.map((g, i) => (
        <mesh key={i} ref={(m) => { if (m) rings.current[i] = m }} position={[g.x, l.level + 0.04, g.z]} rotation={[-Math.PI / 2, 0, 0]}
          material={ringMats[i % ringMats.length]}>
          <torusGeometry args={[g.r, 0.07, 6, 28]} />
        </mesh>
      ))}
      <group ref={buoy} position={[l.buoy.x, l.level, l.buoy.z]}>
        <mesh material={mat.buoy} castShadow><sphereGeometry args={[0.32, 14, 10]} /></mesh>
        <mesh material={mat.pole} position={[0, 0.38, 0]}><cylinderGeometry args={[0.03, 0.03, 0.5, 5]} /></mesh>
      </group>
      {Array.from({ length: HOPS }, (_, i) => (
        <mesh key={`hop${i}`} ref={(m) => { if (m) hopDots.current[i] = m }} rotation={[-Math.PI / 2, 0, 0]} visible={false} material={hopMats[i]}>
          <ringGeometry args={[0.22, 0.32, 20]} />
        </mesh>
      ))}
      <HelpSign l={l} />
      <SkipBoard l={l} />
    </group>
  )
}

function Pile({ at, kind }: { at: { x: number; y: number; z: number }; kind: 'flat' | 'big' }) {
  const mesh = useMemo(() => {
    const n = kind === 'flat' ? 26 : 9
    const m = new THREE.InstancedMesh(new THREE.IcosahedronGeometry(1, 0), kind === 'flat' ? mat.flat : mat.big, n)
    const r = mulberry32(kind === 'flat' ? 11 : 23)
    const o = new THREE.Object3D()
    for (let i = 0; i < n; i++) {
      const a = r() * Math.PI * 2, d = Math.sqrt(r()) * (kind === 'flat' ? 0.7 : 0.8)
      const s = kind === 'flat' ? 0.07 + r() * 0.05 : 0.16 + r() * 0.08
      o.position.set(Math.cos(a) * d, s * (kind === 'flat' ? 0.4 : 0.7) + (1 - d) * (kind === 'flat' ? 0.12 : 0.15), Math.sin(a) * d)
      o.scale.set(s * 1.4, s * (kind === 'flat' ? 0.4 : 0.8), s)
      o.rotation.set(r() * 0.3, r() * Math.PI, r() * 0.3)
      o.updateMatrix()
      m.setMatrixAt(i, o.matrix)
    }
    m.castShadow = true
    return m
  }, [kind])
  return <primitive object={mesh} position={[at.x, at.y, at.z]} />
}

/** A plank on two posts with a canvas face; redraws when `draw`'s inputs change. */
function Plank({ at, w, h, draw, version }: { at: { x: number; y: number; z: number; yaw: number }; w: number; h: number; draw: (g: CanvasRenderingContext2D, W: number, H: number) => void; version: () => number }) {
  const { tex, canvas } = useMemo(() => {
    const canvas = document.createElement('canvas')
    canvas.width = Math.round(256 * w); canvas.height = Math.round(256 * h)
    const tex = new THREE.CanvasTexture(canvas)
    tex.colorSpace = THREE.SRGBColorSpace
    tex.anisotropy = 4
    return { tex, canvas }
  }, [w, h])
  const seen = useRef(-1)
  useFrame(() => {
    const v = version()
    if (v === seen.current) return
    seen.current = v
    const g = canvas.getContext('2d')
    if (!g) return
    draw(g, canvas.width, canvas.height)
    tex.needsUpdate = true
  })
  const lift = 1.0
  return (
    <group position={[at.x, at.y, at.z]} rotation={[0, at.yaw, 0]}>
      {[-1, 1].map((s) => (
        <mesh key={s} material={mat.post} position={[s * (w / 2 - 0.08), (lift + h) / 2, -0.04]} castShadow>
          <boxGeometry args={[0.09, lift + h, 0.09]} />
        </mesh>
      ))}
      <mesh material={mat.wood} position={[0, lift + h / 2, 0]} castShadow><boxGeometry args={[w + 0.1, h + 0.1, 0.05]} /></mesh>
      <mesh position={[0, lift + h / 2, 0.03]}>
        <planeGeometry args={[w, h]} />
        <meshStandardMaterial map={tex} roughness={0.9} />
      </mesh>
    </group>
  )
}

const FONT = 'Nunito, system-ui, sans-serif'

function paintWood(g: CanvasRenderingContext2D, W: number, H: number) {
  g.fillStyle = '#8a5a34'
  g.fillRect(0, 0, W, H)
  g.strokeStyle = 'rgba(60,35,15,0.35)'
  g.lineWidth = 3
  for (let y = H / 4; y < H; y += H / 4) { g.beginPath(); g.moveTo(0, y); g.lineTo(W, y); g.stroke() }
}

function HelpSign({ l }: { l: RockPondLayout }) {
  return (
    <Plank at={l.sign} w={1.2} h={0.6} version={() => ['easy', 'normal', 'pro'].indexOf(useRockAssist.getState().level)}
      draw={(g, W, H) => {
        paintWood(g, W, H)
        g.fillStyle = '#fff6e6'
        g.textAlign = 'center'
        g.font = `800 ${H * 0.2}px ${FONT}`
        g.fillText('Rock help', W / 2, H * 0.32)
        g.font = `900 ${H * 0.34}px ${FONT}`
        g.fillStyle = '#ffd27a'
        g.fillText(rockAssist().name, W / 2, H * 0.72)
        g.font = `700 ${H * 0.12}px ${FONT}`
        g.fillStyle = '#fff6e6'
        g.fillText('E to change', W / 2, H * 0.92)
      }} />
  )
}

function SkipBoard({ l }: { l: RockPondLayout }) {
  return (
    <Plank at={l.board} w={2} h={1.25} version={() => boardVersion.n}
      draw={(g, W, H) => drawBoard(g, W, H, boardRows().slice(0, 6))} />
  )
}

function drawBoard(g: CanvasRenderingContext2D, W: number, H: number, rows: BoardRow[]) {
  paintWood(g, W, H)
  g.fillStyle = '#fff6e6'
  g.textBaseline = 'middle'
  g.textAlign = 'left'
  g.font = `900 ${H * 0.13}px ${FONT}`
  g.fillText('Skip board', W * 0.05, H * 0.11)
  // Which level's board this is (the one the help sign is on).
  g.textAlign = 'right'
  g.fillStyle = '#ffd27a'
  g.font = `900 ${H * 0.09}px ${FONT}`
  g.fillText(rockAssist().name, W * 0.96, H * 0.11)
  g.textAlign = 'left'
  const cols = [['Skips', 'throw'], ['Skip it', 'skipIt'], ['Cans', 'cans'], ['Splash', 'splash']] as const
  const x0 = W * 0.42, cw = (W * 0.56) / cols.length
  g.font = `800 ${H * 0.058}px ${FONT}`
  g.fillStyle = '#ffe7b8'
  g.textAlign = 'right'
  cols.forEach(([t], i) => g.fillText(t, x0 + cw * (i + 1) - 6, H * 0.25))
  const rh = (H * 0.7) / 6
  if (!rows.length) {
    g.textAlign = 'left'
    g.fillStyle = '#fff6e6'
    g.font = `700 ${H * 0.075}px ${FONT}`
    g.fillText('No throws yet. Be the first!', W * 0.05, H * 0.45)
    return
  }
  rows.forEach((r, j) => {
    const y = H * 0.33 + rh * (j + 0.5)
    g.textAlign = 'left'
    g.fillStyle = j === 0 ? '#ffd27a' : '#fff6e6'
    g.font = `800 ${H * 0.075}px ${FONT}`
    g.fillText(r.name.slice(0, 12), W * 0.05, y)
    g.textAlign = 'right'
    cols.forEach(([, k], i) => g.fillText(r.best[k] !== undefined ? String(r.best[k]) : '–', x0 + cw * (i + 1) - 6, y))
  })
}
