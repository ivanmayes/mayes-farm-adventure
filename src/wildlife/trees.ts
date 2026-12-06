import type { TreeSpot } from '../scene/Trees'
import type { Tree } from './brain'

/** Broadleaf trees (not cedars) that squirrels climb and birds perch in, with a rough crown height. */
export function wildlifeTrees(spots: TreeSpot[]): Tree[] {
  return spots.filter((s) => !s.conifer).map((s) => ({ x: s.x, z: s.z, top: 9 * s.scale }))
}
