/**
 * Simple game props drawn by <Props/> (Games.tsx): barrels, round bales, bee
 * hives, mice. Pure data: a game sets its list and moves or hides items in place.
 *
 *   const list = [{ kind: 'barrel', x, y, z }]
 *   setProps('barrel-race', list)   ...   list[0].hidden = true   ...   clearProps('barrel-race')
 */
export type PropKind = 'barrel' | 'bale' | 'hive' | 'mouse'

export interface Prop {
  kind: PropKind
  /** Bottom centre. */
  x: number
  y: number
  z: number
  /** Turn about the vertical, radians. */
  rot?: number
  hidden?: boolean
}

const sets = new Map<string, Prop[]>()
/** Bumped when a list is set or cleared so <Props/> rebuilds. */
export const propsVersion = { n: 0 }

export function setProps(id: string, list: Prop[]) {
  sets.set(id, list)
  propsVersion.n++
}
export function clearProps(id: string) {
  if (sets.delete(id)) propsVersion.n++
}
export const allProps = () => [...sets.values()].flat()
