import { useEffect } from 'react'
import { useThree } from '@react-three/fiber'

/**
 * `?perfgpu` hooks for tools/perf-gpu.mjs. The render loop is paused (like `?test`) and
 * `window.perfFrame()` draws one frame, then waits until the GPU has finished it, so the
 * time measured is the real cost of a frame (CPU work + GPU work), not how fast the
 * browser hands out animation frames.
 */

export const PERF_MODE = typeof location !== 'undefined' && new URLSearchParams(location.search).has('perfgpu')

declare global {
  interface Window {
    /**
     * Draws one frame and resolves once the GPU is done, in ms: `cpu` = game update + draw
     * submission, `render` = the draw submission part, `total` = until the GPU finished.
     * Also the frame's draw calls and triangles.
     */
    perfFrame?: () => Promise<{ cpu: number; render: number; total: number; draws: number; triangles: number }>
  }
}

interface AnyRenderer {
  render: (...args: unknown[]) => void
  info: { autoReset: boolean; reset: () => void; render: { calls: number; drawCalls?: number; triangles: number } }
  getContext?: () => WebGL2RenderingContext
  backend?: { isWebGPUBackend?: boolean; device?: GPUDevice; gl?: WebGL2RenderingContext }
}

const pixel = new Uint8Array(4)

/** Blocks (WebGL) or waits (WebGPU) until everything submitted so far has run on the GPU. */
async function gpuDone(r: AnyRenderer) {
  if (r.backend?.isWebGPUBackend && r.backend.device) return r.backend.device.queue.onSubmittedWorkDone()
  const gl = r.backend?.gl ?? r.getContext?.()
  // Reading a pixel back can't finish before every earlier draw has.
  gl?.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, pixel)
}

export function PerfHooks() {
  const get = useThree((s) => s.get)
  useEffect(() => {
    if (!PERF_MODE) return
    const r = get().gl as unknown as AnyRenderer
    // Time the draw submission on its own, and count one frame's draws (the shadow pass included).
    const render = r.render.bind(r)
    let renderMs = 0
    r.render = (...args: unknown[]) => {
      const t = performance.now()
      render(...args)
      renderMs += performance.now() - t
    }
    r.info.autoReset = false
    ;(window as unknown as { perfRenderer: unknown }).perfRenderer = r
    window.perfFrame = async () => {
      const s = get()
      renderMs = 0
      r.info.reset()
      const t0 = performance.now()
      s.advance(s.clock.elapsedTime + 1 / 60)
      const t1 = performance.now()
      const draws = r.info.render.drawCalls ?? r.info.render.calls
      const triangles = r.info.render.triangles
      await gpuDone(r)
      return { cpu: t1 - t0, render: renderMs, total: performance.now() - t0, draws, triangles }
    }
    return () => {
      delete window.perfFrame
      r.render = render
      r.info.autoReset = true
    }
  }, [get])
  return null
}
