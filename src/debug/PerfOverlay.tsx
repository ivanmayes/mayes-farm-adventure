import { useEffect, useRef } from 'react'
import { useFrame, useThree } from '@react-three/fiber'

/**
 * Performance readout, toggled with ` (backquote; or open with ?perf in the URL).
 *
 * Shows, averaged over the last second:
 *   fps and frame time (average and worst frame)
 *   draw calls and triangles per frame, shadow pass included
 *   geometries, textures and shader programs held on the GPU
 *   JS heap (Chrome only)
 *
 * Budgets for a recent Mac at 60 fps are in the comment on BUDGET; the
 * numbers turn amber past them. Updated through the DOM, never React state.
 */
const BUDGET = { calls: 500, triangles: 4_500_000, frameMs: 16.7 }

export function PerfOverlay() {
  const gl = useThree((s) => s.gl)
  const el = useRef<HTMLDivElement | null>(null)
  const acc = useRef({ t: 0, frames: 0, worst: 0, calls: 0, tris: 0 })

  useEffect(() => {
    const div = document.createElement('div')
    div.className = 'perf'
    div.hidden = !new URLSearchParams(location.search).has('perf')
    document.body.appendChild(div)
    el.current = div
    const key = (e: KeyboardEvent) => {
      if (e.code === 'Backquote' && !e.repeat && !(e.target instanceof HTMLInputElement)) div.hidden = !div.hidden
    }
    window.addEventListener('keydown', key)
    return () => {
      window.removeEventListener('keydown', key)
      div.remove()
    }
  }, [])

  useFrame((_, dt) => {
    const a = acc.current
    // Runs before this frame renders, so gl.info still holds the previous frame.
    a.t += dt
    a.frames++
    a.worst = Math.max(a.worst, dt)
    a.calls += gl.info.render.calls
    a.tris += gl.info.render.triangles
    if (a.t < 1) return
    const n = a.frames
    const stats = {
      fps: Math.round(n / a.t),
      frameMs: +((a.t / n) * 1000).toFixed(1),
      worstMs: +(a.worst * 1000).toFixed(1),
      calls: Math.round(a.calls / n),
      triangles: Math.round(a.tris / n),
      geometries: gl.info.memory.geometries,
      textures: gl.info.memory.textures,
      programs: gl.info.programs?.length ?? 0,
      heapMB: Math.round(((performance as unknown as { memory?: { usedJSHeapSize: number } }).memory?.usedJSHeapSize ?? 0) / 1e6),
    }
    ;(window as unknown as { perfStats: typeof stats }).perfStats = stats
    Object.assign(a, { t: 0, frames: 0, worst: 0, calls: 0, tris: 0 })
    const div = el.current
    if (!div || div.hidden) return
    const warn = (v: number, max: number, s: string) => (v > max ? `<b>${s}</b>` : s)
    div.innerHTML = [
      `${stats.fps} fps · ${warn(stats.frameMs, BUDGET.frameMs, `${stats.frameMs} ms`)} (worst ${stats.worstMs})`,
      `${warn(stats.calls, BUDGET.calls, `${stats.calls} draw calls`)} · ${warn(stats.triangles, BUDGET.triangles, `${(stats.triangles / 1e6).toFixed(2)}M triangles`)}`,
      `${stats.geometries} geometries · ${stats.textures} textures · ${stats.programs} shaders${stats.heapMB ? ` · ${stats.heapMB} MB heap` : ''}`,
    ].join('<br>')
  })
  return null
}
