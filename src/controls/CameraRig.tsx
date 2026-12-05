import { useEffect, useMemo, useRef } from 'react'
import { useFrame, useThree } from '@react-three/fiber'
import * as THREE from 'three'
import type { Heightmap } from '../terrain/heightmap'
import { sampleHeight } from '../terrain/heightmap'
import { layout } from '../world/layout'
import { useWorld, world } from '../world/store'

/** Tour waypoints: [x, z, meters above ground]. A loop over the property. */
const TOUR: [number, number, number][] = [
  [520, -900, 90],
  [250, -680, 50],
  [-60, -560, 32],
  [-230, -560, 38],
  [-320, -430, 55],
  [-150, -300, 40],
  [60, -60, 42],
  [220, 220, 38],
  [360, 470, 30],
  [200, 700, 55],
  [-150, 620, 45],
  [-60, 520, 40],
  [-120, 330, 28], // along the west bluff line
  [-200, 120, 30],
  [-330, 0, 70],
  [-60, -250, 55],
  [280, -380, 85],
  [560, -620, 110],
]
const TOUR_SPEED = 14 // m/s

const MIN_CLEARANCE = 1.8

/**
 * Two camera modes:
 *  - tour: glides along a looping path over the farm
 *  - fly:  free flight. WASD/arrows move, mouse (click to lock) or drag looks,
 *          E/Space up, Q/C down, Shift boosts, scroll changes speed.
 */
export function CameraRig({ hm }: { hm: Heightmap }) {
  const camera = useThree((s) => s.camera)
  const gl = useThree((s) => s.gl)
  const mode = useWorld((s) => s.mode)
  const resetToken = useWorld((s) => s.resetToken)

  const keys = useRef(new Set<string>())
  const yaw = useRef(0)
  const pitch = useRef(-0.25)
  const velocity = useRef(new THREE.Vector3())
  const tourT = useRef(0)

  const curve = useMemo(() => {
    const pts = TOUR.map(([x, z, agl]) => new THREE.Vector3(x, sampleHeight(hm, x, z) + agl, z))
    return new THREE.CatmullRomCurve3(pts, true, 'centripetal')
  }, [hm])
  const tourLength = useMemo(() => curve.getLength(), [curve])

  // Start view: looking at the farmstead from above the road.
  const placeAtStart = () => {
    const [fx, fz] = layout.farmstead
    const start = new THREE.Vector3(fx + 170, sampleHeight(hm, fx + 170, fz + 140) + 45, fz + 140)
    camera.position.copy(start)
    const target = new THREE.Vector3(fx, sampleHeight(hm, fx, fz) + 5, fz)
    const d = target.clone().sub(start)
    yaw.current = Math.atan2(-d.x, -d.z)
    pitch.current = Math.atan2(d.y, Math.hypot(d.x, d.z))
    velocity.current.set(0, 0, 0)
    camera.quaternion.setFromEuler(new THREE.Euler(pitch.current, yaw.current, 0, 'YXZ'))
  }

  useEffect(placeAtStart, [resetToken]) // eslint-disable-line react-hooks/exhaustive-deps

  // Shareable views: #cam=x,y,z,yawDeg,pitchDeg (y is meters above ground).
  useEffect(() => {
    const m = location.hash.match(/cam=([-\d.,]+)/)
    if (!m) return
    const [x, agl, z, yd, pd] = m[1].split(',').map(Number)
    camera.position.set(x, sampleHeight(hm, x, z) + agl, z)
    yaw.current = THREE.MathUtils.degToRad(yd || 0)
    pitch.current = THREE.MathUtils.degToRad(pd || 0)
    camera.quaternion.setFromEuler(new THREE.Euler(pitch.current, yaw.current, 0, 'YXZ'))
    world().setMode('fly')
  }, [camera, hm])

  // When leaving the tour, keep looking where the tour was looking.
  useEffect(() => {
    if (mode === 'fly') {
      const e = new THREE.Euler().setFromQuaternion(camera.quaternion, 'YXZ')
      yaw.current = e.y
      pitch.current = e.x
    }
  }, [mode, camera])

  // Keyboard.
  useEffect(() => {
    const flightKeys = ['KeyW', 'KeyA', 'KeyS', 'KeyD', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'KeyE', 'KeyQ', 'Space', 'KeyC']
    const down = (e: KeyboardEvent) => {
      if ((e.target as HTMLElement)?.tagName === 'INPUT') return
      keys.current.add(e.code)
      if (flightKeys.includes(e.code)) {
        e.preventDefault()
        if (world().mode === 'tour') world().setMode('fly')
      }
      if (e.code === 'KeyT') world().setMode(world().mode === 'tour' ? 'fly' : 'tour')
      if (e.code === 'KeyR') world().reset()
    }
    const up = (e: KeyboardEvent) => keys.current.delete(e.code)
    const blur = () => keys.current.clear()
    window.addEventListener('keydown', down)
    window.addEventListener('keyup', up)
    window.addEventListener('blur', blur)
    return () => {
      window.removeEventListener('keydown', down)
      window.removeEventListener('keyup', up)
      window.removeEventListener('blur', blur)
    }
  }, [])

  // Mouse: click locks the pointer for mouse-look; dragging also works (touch, or no lock).
  useEffect(() => {
    const el = gl.domElement
    let dragging = false
    let lastX = 0, lastY = 0
    const look = (dx: number, dy: number, scale: number) => {
      if (world().mode === 'tour') world().setMode('fly')
      yaw.current -= dx * scale
      pitch.current = THREE.MathUtils.clamp(pitch.current - dy * scale, -1.5, 1.5)
    }
    const onDown = (e: PointerEvent) => {
      if (e.pointerType === 'mouse' && e.button === 0 && document.pointerLockElement !== el) {
        el.requestPointerLock?.()
      }
      dragging = true
      lastX = e.clientX
      lastY = e.clientY
    }
    const onMove = (e: PointerEvent) => {
      if (document.pointerLockElement === el) {
        look(e.movementX, e.movementY, 0.0022)
      } else if (dragging) {
        look(e.clientX - lastX, e.clientY - lastY, 0.004)
        lastX = e.clientX
        lastY = e.clientY
      }
    }
    const onUp = () => (dragging = false)
    const onWheel = (e: WheelEvent) => {
      e.preventDefault()
      world().setSpeed(world().speed * (e.deltaY > 0 ? 0.85 : 1.18))
    }
    el.addEventListener('pointerdown', onDown)
    window.addEventListener('pointermove', onMove)
    window.addEventListener('pointerup', onUp)
    el.addEventListener('wheel', onWheel, { passive: false })
    return () => {
      el.removeEventListener('pointerdown', onDown)
      window.removeEventListener('pointermove', onMove)
      window.removeEventListener('pointerup', onUp)
      el.removeEventListener('wheel', onWheel)
    }
  }, [gl])

  const tmp = useMemo(() => ({ fwd: new THREE.Vector3(), right: new THREE.Vector3(), wish: new THREE.Vector3(), look: new THREE.Vector3() }), [])

  useFrame((_, rawDt) => {
    const dt = Math.min(rawDt, 0.1)
    const s = world()

    if (s.mode === 'tour') {
      tourT.current = (tourT.current + (dt * TOUR_SPEED) / tourLength) % 1
      const p = curve.getPointAt(tourT.current)
      const ahead = curve.getPointAt((tourT.current + 60 / tourLength) % 1)
      // Never dip into the ground between waypoints.
      p.y = Math.max(p.y, sampleHeight(hm, p.x, p.z) + 20)
      camera.position.lerp(p, Math.min(1, dt * 3))
      tmp.look.copy(ahead).setY(ahead.y - 18)
      const m = new THREE.Matrix4().lookAt(camera.position, tmp.look, camera.up)
      const q = new THREE.Quaternion().setFromRotationMatrix(m)
      camera.quaternion.slerp(q, Math.min(1, dt * 2))
      return
    }

    camera.quaternion.setFromEuler(new THREE.Euler(pitch.current, yaw.current, 0, 'YXZ'))
    const k = keys.current
    camera.getWorldDirection(tmp.fwd)
    tmp.right.crossVectors(tmp.fwd, camera.up).normalize()
    tmp.wish.set(0, 0, 0)
    if (k.has('KeyW') || k.has('ArrowUp')) tmp.wish.add(tmp.fwd)
    if (k.has('KeyS') || k.has('ArrowDown')) tmp.wish.sub(tmp.fwd)
    if (k.has('KeyD') || k.has('ArrowRight')) tmp.wish.add(tmp.right)
    if (k.has('KeyA') || k.has('ArrowLeft')) tmp.wish.sub(tmp.right)
    if (k.has('KeyE') || k.has('Space')) tmp.wish.y += 1
    if (k.has('KeyQ') || k.has('KeyC')) tmp.wish.y -= 1
    // Touch joystick: y forward, x strafe; lift buttons up/down.
    tmp.wish.addScaledVector(tmp.fwd, s.touchMove.y).addScaledVector(tmp.right, s.touchMove.x)
    tmp.wish.y += s.touchLift
    if (tmp.wish.lengthSq() > 1) tmp.wish.normalize()

    const boost = k.has('ShiftLeft') || k.has('ShiftRight') ? 4 : 1
    // Slow down near the ground so low passes are controllable.
    const agl = camera.position.y - sampleHeight(hm, camera.position.x, camera.position.z)
    const nearGround = THREE.MathUtils.clamp(agl / 25, 0.35, 1)
    const target = tmp.wish.multiplyScalar(s.speed * boost * nearGround)
    velocity.current.lerp(target, 1 - Math.exp(-dt * 6))
    camera.position.addScaledVector(velocity.current, dt)

    // Stay above ground and inside the tile.
    const { sizeX, sizeZ } = hm.meta
    camera.position.x = THREE.MathUtils.clamp(camera.position.x, -sizeX / 2 + 5, sizeX / 2 - 5)
    camera.position.z = THREE.MathUtils.clamp(camera.position.z, -sizeZ / 2 + 5, sizeZ / 2 - 5)
    const ground = sampleHeight(hm, camera.position.x, camera.position.z)
    if (camera.position.y < ground + MIN_CLEARANCE) {
      camera.position.y = ground + MIN_CLEARANCE
      if (velocity.current.y < 0) velocity.current.y = 0
    }
    camera.position.y = Math.min(camera.position.y, ground + 600)
  })

  return null
}
