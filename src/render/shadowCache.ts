import * as THREE from 'three'

/**
 * Sun shadow cache.
 *
 * Most shadow casters (terrain, buildings, rocks, fences, trees) never move, yet the shadow map
 * redraws all of them every frame, which roughly doubles the draw calls. This keeps a copy of the
 * shadow map with only the static casters in it. Each frame it copies that depth back into the
 * real shadow map and draws just the moving casters on top.
 *
 * Which casters are static is found out, not declared: a caster whose position, geometry,
 * material or instance data has not changed for 30 frames joins the cache, and one that changes
 * leaves it. The static copy is rebuilt whenever that set or anything in it changes, and when the
 * sun or its shadow camera moves (it snaps to a 10 m grid as you move). So a parked truck, a
 * near-detail relayout or an LOD swap all stay correct without telling the cache anything.
 *
 * Skinned meshes always count as moving. Mark a subtree that is always moving with
 * `userData.dynamicShadow = true` (see <DynamicShadows>) so it doesn't flip in and out of the
 * cache. Turn the cache off with ?shadowcache=0.
 *
 * Trade-off: tree shadows don't sway with the wind between rebuilds.
 */

export const SHADOW_CACHE = new URLSearchParams(location.search).get('shadowcache') !== '0'

type Renderable = THREE.Mesh | THREE.InstancedMesh | THREE.Line | THREE.Points

export const shadowCacheStats = { rebuilds: 0, frames: 0, staticCasters: 0, dynamicCasters: 0 }

const DEBUG = new URLSearchParams(location.search).has('shadowdebug')
/** Frames an object must stay unchanged before its shadow is cached. */
const STABLE_FRAMES = 30
const state = new WeakMap<THREE.Object3D, { k: number; stable: number }>()
const path = (o: THREE.Object3D) => { const n: string[] = []; for (let x: THREE.Object3D | null = o; x; x = x.parent) n.push(x.name || x.type); const m = (o as THREE.Mesh).material as THREE.Material; const e = o.matrixWorld.elements; return n.reverse().join('/') + ` mat=${m?.name || m?.type} geo=${(o as THREE.Mesh).geometry?.type}:${(o as THREE.Mesh).geometry?.attributes?.position?.count} at ${e[12].toFixed(1)},${e[13].toFixed(1)},${e[14].toFixed(1)} inst=${(o as THREE.InstancedMesh).isInstancedMesh ? (o as THREE.InstancedMesh).count : '-'}` }
if (DEBUG) (window as unknown as Record<string, unknown>).shadowCacheDebug = () => ({ dyn: Object.entries(dynList.reduce((a: Record<string, number>, o) => { const k = path(o).replace(/ at .*/, ''); a[k] = (a[k] ?? 0) + 1; return a }, {})).sort((a, b) => b[1] - a[1]).slice(0, 25) })
let dynList: THREE.Object3D[] = []

export function installShadowCache(gl: THREE.WebGLRenderer) {
  const sm = gl.shadowMap
  const orig = sm.render.bind(sm)
  let cache: THREE.WebGLRenderTarget | null = null
  let lastSig = NaN
  const statics: Renderable[] = []
  const dynamics: Renderable[] = []

  // FNV-style rolling hash over numbers; collisions only cost a missed rebuild of one frame's change.
  let h = 0
  const mix = (v: number) => {
    h = Math.imul(h ^ (Math.fround(v) * 1000 | 0), 16777619) >>> 0
  }

  const collect = (o: THREE.Object3D, dyn: boolean) => {
    if (!o.visible) return
    const d = dyn || o.userData.dynamicShadow === true
    const r = o as Renderable
    if (o.castShadow && ((r as THREE.Mesh).isMesh || (r as THREE.Line).isLine || (r as THREE.Points).isPoints)) {
      // This object's own state: where it is, what it draws, its instances.
      const h0 = h
      h = 2166136261
      mix(o.id)
      const e = o.matrixWorld.elements
      mix(e[0]); mix(e[2]); mix(e[5]); mix(e[12]); mix(e[13]); mix(e[14])
      mix((r as THREE.Mesh).geometry?.id ?? 0)
      const im = r as THREE.InstancedMesh
      if (im.isInstancedMesh) { mix(im.count); mix(im.instanceMatrix.version) }
      const mats = (r as THREE.Mesh).material
      mix(Array.isArray(mats) ? mats.length : (mats as THREE.Material)?.id ?? 0)
      const k = h
      h = h0
      // Anything unchanged for STABLE_FRAMES frames joins the cache; anything that changes leaves it.
      let st = state.get(o)
      if (!st) state.set(o, (st = { k, stable: 0 }))
      else if (st.k !== k) { st.k = k; st.stable = 0 }
      else if (st.stable < STABLE_FRAMES) st.stable++
      if (d || (r as THREE.SkinnedMesh).isSkinnedMesh || st.stable < STABLE_FRAMES) dynamics.push(r)
      else {
        statics.push(r)
        mix(k)
      }
    }
    const ch = o.children
    for (let i = 0; i < ch.length; i++) collect(ch[i], d)
  }

  const setCast = (list: Renderable[], v: boolean) => {
    for (let i = 0; i < list.length; i++) list[i].castShadow = v
  }

  sm.render = function (lights: THREE.Light[], scene: THREE.Object3D, camera: THREE.Camera) {
    const light = lights.length === 1 ? (lights[0] as THREE.DirectionalLight) : null
    if (!SHADOW_CACHE || !sm.enabled || !light?.isDirectionalLight || !light.shadow) {
      lastSig = NaN
      return orig(lights, scene, camera)
    }
    const shadow = light.shadow
    statics.length = 0
    dynamics.length = 0
    h = 2166136261
    collect(scene, false)
    mix(statics.length)
    // The shadow camera follows the light; its matrices are refreshed inside orig, so hash the
    // inputs: light and target positions, map size and frustum.
    const lp = light.matrixWorld.elements, tp = light.target.matrixWorld.elements
    mix(lp[12]); mix(lp[13]); mix(lp[14]); mix(tp[12]); mix(tp[13]); mix(tp[14])
    const sc = shadow.camera
    mix(sc.left); mix(sc.right); mix(sc.top); mix(sc.bottom); mix(sc.near); mix(sc.far)
    mix(shadow.mapSize.x); mix(shadow.mapSize.y)
    mix(sm.type)
    const sig = h
    if (DEBUG) dynList = [...dynamics]
    shadowCacheStats.frames++
    shadowCacheStats.staticCasters = statics.length
    shadowCacheStats.dynamicCasters = dynamics.length

    const map = shadow.map
    const ready = cache && map && map.depthTexture && cache.width === map.width && cache.height === map.height
    if (!ready || sig !== lastSig) {
      // Rebuild: draw the static casters into the real map, then keep a copy of its depth.
      setCast(dynamics, false)
      orig(lights, scene, camera)
      setCast(dynamics, true)
      const m = shadow.map!
      if (!cache || cache.width !== m.width || cache.height !== m.height) {
        cache?.dispose()
        const depth = new THREE.DepthTexture(m.width, m.height, THREE.UnsignedIntType)
        depth.format = THREE.DepthFormat
        cache = new THREE.WebGLRenderTarget(m.width, m.height, { depthTexture: depth, format: THREE.RedFormat, generateMipmaps: false })
        gl.initRenderTarget(cache)
      }
      const rt = gl.getRenderTarget()
      gl.copyTextureToTexture(m.depthTexture!, cache.depthTexture!)
      gl.setRenderTarget(rt)
      lastSig = sig
      shadowCacheStats.rebuilds++
    } else {
      const rt = gl.getRenderTarget()
      gl.copyTextureToTexture(cache!.depthTexture!, map!.depthTexture!)
      gl.setRenderTarget(rt)
    }
    if (dynamics.length === 0) return
    // Moving casters on top of the restored static depth: no clear, static casters switched off.
    setCast(statics, false)
    const clear = gl.clear
    gl.clear = () => {}
    try {
      orig(lights, scene, camera)
    } finally {
      gl.clear = clear
      setCast(statics, true)
    }
  } as typeof sm.render

  return () => {
    sm.render = orig
    cache?.dispose()
  }
}
if (typeof window !== 'undefined') (window as unknown as { shadowCacheStats: typeof shadowCacheStats }).shadowCacheStats = shadowCacheStats
