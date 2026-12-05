import { ICONS, type IconName } from './icons'

/** A Lucide icon as inline SVG, in currentColor. */
export function Icon({ name, size = 18, weight = 2.2 }: { name: IconName; size?: number; weight?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={weight}
      strokeLinecap="round" strokeLinejoin="round" aria-hidden focusable="false">
      {ICONS[name].map((d, i) => <path key={i} d={d} />)}
    </svg>
  )
}
