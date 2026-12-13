/**
 * What makes the way up readable while you climb (Ivan, 2026-12-07): every hold a hand can go to next
 * glows softly; holds you can only jump to get a gold dashed ring (the gold ring means a jump); rest
 * ledges carry a small blue mark; on Kid, chalk dots show one easy way up. Also feeds the grip ring and
 * height bar (climbHud.ts -> src/ui/ClimbHud.tsx). Drawn only on the route you're on, only while climbing.
 */
import { useEffect, useMemo, useRef } from 'react'
import { useFrame, useThree } from '@react-three/fiber'
import * as THREE from 'three'
import { routePoint, routeNormal, solvePath, type Route } from './routes'
import { climber } from './climber'
import { parTime, reachable, resting } from './climb'
import { climbLive, useClimbHud } from './climbHud'
import { useClimbCoach } from './coach'

const MAX = 160
const Z = new THREE.Vector3(0, 0, 1)

/** A soft round glow (radial alpha), for the reach glow. */
function glowTexture() {
  const c = document.createElement('canvas')
  c.width = c.height = 64
  const g = c.getContext('2d')!
  const grd = g.createRadialGradient(32, 32, 4, 32, 32, 32)
  grd.addColorStop(0, 'rgba(255,255,255,0.95)')
  grd.addColorStop(0.45, 'rgba(255,255,255,0.45)')
  grd.addColorStop(1, 'rgba(255,255,255,0)')
  g.fillStyle = grd
  g.fillRect(0, 0, 64, 64)
  const t = new THREE.CanvasTexture(c)
  t.colorSpace = THREE.SRGBColorSpace
  return t
}

/** A ring broken into dashes. */
function dashedRing(r0: number, r1: number, dashes: number) {
  const parts: THREE.BufferGeometry[] = []
  const step = (Math.PI * 2) / dashes
  for (let k = 0; k < dashes; k++) parts.push(new THREE.RingGeometry(r0, r1, 4, 1, k * step, step * 0.6).toNonIndexed())
  const pos: number[] = []
  for (const p of parts) { pos.push(...(p.getAttribute('position').array as Float32Array)); p.dispose() }
  const g = new THREE.BufferGeometry()
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3))
  return g
}

export function ClimbHelp() {
  const glow = useRef<THREE.InstancedMesh>(null)
  const jump = useRef<THREE.InstancedMesh>(null)
  const rest = useRef<THREE.InstancedMesh>(null)
  const dots = useRef<THREE.InstancedMesh>(null)
  const camera = useThree((s) => s.camera)
  const size = useThree((s) => s.size)
  const res = useMemo(() => {
    const tex = glowTexture()
    return {
      tex,
      glowGeo: new THREE.PlaneGeometry(0.62, 0.62),
      glowMat: new THREE.MeshBasicMaterial({ map: tex, color: '#fff3c4', transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, opacity: 0.85 }),
      jumpGeo: dashedRing(0.2, 0.25, 10),
      jumpMat: new THREE.MeshBasicMaterial({ color: '#f3c55c', transparent: true, depthWrite: false, side: THREE.DoubleSide }),
      restGeo: (() => { const g = new THREE.BoxGeometry(0.035, 0.12, 0.02); const g2 = g.clone(); g.translate(-0.03, 0, 0); g2.translate(0.03, 0, 0); const a = g.toNonIndexed(), b = g2.toNonIndexed(); const pos = [...(a.getAttribute('position').array as Float32Array), ...(b.getAttribute('position').array as Float32Array)]; const out = new THREE.BufferGeometry(); out.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); return out })(),
      restMat: new THREE.MeshBasicMaterial({ color: '#7fd1ff', transparent: true, opacity: 0.9, depthWrite: false }),
      dotGeo: new THREE.CircleGeometry(0.035, 8),
      dotMat: new THREE.MeshBasicMaterial({ color: '#ffffff', transparent: true, opacity: 0.75, depthWrite: false }),
    }
  }, [])
  useEffect(() => () => {
    res.tex.dispose(); res.glowGeo.dispose(); res.glowMat.dispose(); res.jumpGeo.dispose(); res.jumpMat.dispose()
    res.restGeo.dispose(); res.restMat.dispose(); res.dotGeo.dispose(); res.dotMat.dispose()
  }, [res])

  const tmp = useMemo(() => ({ m: new THREE.Matrix4(), q: new THREE.Quaternion(), p: new THREE.Vector3(), n: new THREE.Vector3(), s: new THREE.Vector3(1, 1, 1), a: new THREE.Vector3(), b: new THREE.Vector3(), side: new THREE.Vector3() }), [])
  const reach = useMemo(() => new Uint8Array(512), [])
  const cache = useRef<{ route: Route | null; path: number[]; level: string | null }>({ route: null, path: [], level: null })

  /** A spot on the route to CSS px, in tmp.p; false when it's behind the camera. */
  const toScreen = (r: Route, u: number, y: number) => {
    routePoint(r, u, y, 0.1, tmp.p).project(camera)
    if (tmp.p.z >= 1) return false
    tmp.p.set((tmp.p.x * 0.5 + 0.5) * size.width, (-tmp.p.y * 0.5 + 0.5) * size.height, 0)
    return true
  }

  useFrame(({ clock }) => {
    const s = climber.state
    const r = climber.route
    const live = !!(climber.on && s && r && climber.phase === 'climb')
    const show = live && !climber.locked && s!.falling === 0 && !s!.dyno
    // The HUD: on for the whole climb, with the route's height and its rest ledges.
    const hud = useClimbHud.getState()
    if (live && (!hud.on || hud.name !== r!.id)) useClimbHud.setState({ on: true, name: r!.id, height: r!.height, rests: r!.rests.slice(1).map(([a]) => r!.holds[a].y) })
    else if (!climber.on && hud.on) useClimbHud.setState({ on: false, name: '' })
    if (live) {
      climbLive.grip = s!.grip
      climbLive.chalk = s!.chalk
      climbLive.resting = resting(s!)
      climbLive.at = Math.max(r!.holds[s!.l].y, r!.holds[s!.r].y)
      // Beside the climber's shoulder on screen, on the side away from the camera's offset.
      const b = climber.body
      tmp.side.set(b.out.z, 0, -b.out.x)
      tmp.p.copy(b.pelvis).addScaledVector(tmp.side, -0.75 * climber.scale).addScaledVector(b.out, 0.3)
      tmp.p.y += 0.55 * climber.scale
      tmp.p.project(camera)
      climbLive.visible = tmp.p.z < 1
      climbLive.x = (tmp.p.x * 0.5 + 0.5) * size.width
      climbLive.y = (-tmp.p.y * 0.5 + 0.5) * size.height
      climbLive.falls = s!.falls
      climbLive.time = s!.time
      climbLive.par = parTime(r!, s!.level)
      climbLive.done = s!.done
      // The hold tag: on the hold the green ring is on (Kid), or the either-hand pick (Climber).
      const ai = show ? climber.aim.any : -1
      climbLive.tagHold = -1
      if (ai >= 0 && toScreen(r!, r!.holds[ai].u, r!.holds[ai].y)) {
        climbLive.tagHold = ai
        climbLive.tagX = tmp.p.x
        climbLive.tagY = tmp.p.y
        reachable(s!, reach)
        climbLive.tagJump = reach[ai] === 2
      }
      // The coach card's pointer: a hold, or the aim ring.
      const t = useClimbCoach.getState().step?.target
      const ti = t?.kind === 'hold' ? t.hold : t?.kind === 'aim' ? climber.aim.any : -1
      climbLive.coachOn = ti >= 0 && toScreen(r!, r!.holds[ti].u, r!.holds[ti].y)
      if (climbLive.coachOn) { climbLive.coachX = tmp.p.x; climbLive.coachY = tmp.p.y }
    } else { climbLive.visible = false; climbLive.tagHold = -1; climbLive.coachOn = false }

    const counts = { glow: 0, jump: 0, rest: 0, dots: 0 }
    if (r && live) {
      routeNormal(r, tmp.n)
      tmp.q.setFromUnitVectors(Z, tmp.n)
      if (show) {
        reachable(s!, reach)
        const pulse = 1 + 0.06 * Math.sin(clock.elapsedTime * 4)
        r.holds.forEach((h, i) => {
          if (!reach[i] || counts.glow >= MAX) return
          routePoint(r, h.u, h.y, 0.08, tmp.p)
          if (reach[i] === 1) {
            tmp.m.compose(tmp.p, tmp.q, tmp.s.setScalar(h.type === 'ledge' ? 1.25 * pulse : pulse))
            glow.current?.setMatrixAt(counts.glow++, tmp.m)
          } else {
            tmp.m.compose(tmp.p, tmp.q, tmp.s.setScalar(1))
            jump.current?.setMatrixAt(counts.jump++, tmp.m)
          }
        })
      }
      // Rest ledges: a small blue pause mark beside each pair.
      for (const [a] of r.rests.slice(1)) {
        const h = r.holds[a]
        routePoint(r, h.u - 0.42, h.y + 0.02, 0.06, tmp.p)
        tmp.m.compose(tmp.p, tmp.q, tmp.s.setScalar(1))
        rest.current?.setMatrixAt(counts.rest++, tmp.m)
      }
      // Kid: chalk dots along one easy way up, from where you are now.
      if (s!.level === 'kid') {
        const c = cache.current
        if (c.route !== r || c.level !== s!.level) { c.route = r; c.level = s!.level; c.path = solvePath(r.holds, { dyno: r.grade === 'red' || r.grade === 'black', loose: false }) }
        const from = Math.max(r.holds[s!.l].y, r.holds[s!.r].y) - 0.3
        let prev: { u: number; y: number } | null = null
        for (const i of c.path) {
          const h = r.holds[i]
          if (prev && h.y > from) {
            const d = Math.hypot(h.u - prev.u, h.y - prev.y), n = Math.max(1, Math.floor(d / 0.2))
            for (let k = 1; k < n && counts.dots < MAX * 2; k++) {
              const t = k / n
              routePoint(r, prev.u + (h.u - prev.u) * t, prev.y + (h.y - prev.y) * t, 0.04, tmp.p)
              tmp.m.compose(tmp.p, tmp.q, tmp.s.setScalar(1))
              dots.current?.setMatrixAt(counts.dots++, tmp.m)
            }
          }
          prev = h
        }
      }
    }
    const fin = (m: THREE.InstancedMesh | null, n: number) => { if (!m) return; m.count = n; m.visible = n > 0; m.instanceMatrix.needsUpdate = true }
    fin(glow.current, counts.glow); fin(jump.current, counts.jump); fin(rest.current, counts.rest); fin(dots.current, counts.dots)
  })

  return (
    <>
      <instancedMesh ref={glow} args={[res.glowGeo, res.glowMat, MAX]} frustumCulled={false} renderOrder={4} />
      <instancedMesh ref={jump} args={[res.jumpGeo, res.jumpMat, MAX]} frustumCulled={false} renderOrder={5} />
      <instancedMesh ref={rest} args={[res.restGeo, res.restMat, 64]} frustumCulled={false} renderOrder={5} />
      <instancedMesh ref={dots} args={[res.dotGeo, res.dotMat, MAX * 2]} frustumCulled={false} renderOrder={4} />
    </>
  )
}
