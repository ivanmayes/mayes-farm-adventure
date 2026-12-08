import { useEffect, type ReactNode } from 'react'
import { useThree } from '@react-three/fiber'
import { installShadowCache } from './shadowMapCache'

/** Installs the sun shadow cache on the renderer (see shadowMapCache.ts). */
export function ShadowCache() {
  const gl = useThree((s) => s.gl)
  useEffect(() => installShadowCache(gl), [gl])
  return null
}

/** Children cast shadows that move every frame, so the shadow cache redraws them each frame. */
export function DynamicShadows({ children }: { children: ReactNode }) {
  return <group userData={{ dynamicShadow: true }}>{children}</group>
}
