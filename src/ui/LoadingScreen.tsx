import { useEffect, useRef, useState } from 'react'
import { useFrame, useThree } from '@react-three/fiber'
import { useProgress } from '@react-three/drei'
import { player } from '../player/motor'
import { useLoading, type LoadStage } from './loading'
import './loading.css'

const LINES: Record<LoadStage, string> = {
  terrain: 'Surveying the hills and hollers…',
  models: 'Planting the woods and raising the barn…',
  world: 'Waking up the animals…',
  ready: 'Welcome to the farm',
}
const ORDER: LoadStage[] = ['terrain', 'models', 'world', 'ready']

/**
 * Frosted-glass loading screen over a painted farm scene. It stays up until the world is
 * built, shaders are compiled and the character is standing, then fades away to the game.
 * Not shown in ?test mode, so screenshot baselines are unaffected.
 */
export function LoadingScreen({ error }: { error?: string | null }) {
  const stage = useLoading((s) => s.stage)
  const assets = useLoading((s) => s.assets)
  const [gone, setGone] = useState(false)
  const ready = stage === 'ready'
  useEffect(() => {
    if (!ready) return
    const t = setTimeout(() => setGone(true), 1100)
    return () => clearTimeout(t)
  }, [ready])
  if (gone) return null

  // Overall progress: terrain 0-15 %, downloads 15-75 %, building the world 75-100 %.
  const i = ORDER.indexOf(stage)
  const pct = ready ? 1 : stage === 'terrain' ? 0.08 : stage === 'models' ? 0.15 + 0.6 * assets : 0.85

  return (
    <div className={`ld ld--${stage} ${ready ? 'ld--out' : ''}`} role="status" aria-live="polite">
      <FarmBackdrop />
      <div className="ld-glass">
        <Barn />
        <h1 className="ld-title">Farm Adventure</h1>
        <p className="ld-line">{error ? `Couldn't load the farm: ${error}` : LINES[stage]}</p>
        <div className="ld-fence" aria-hidden>
          <div className="ld-fence-fill" style={{ width: `${Math.round(pct * 100)}%` }} />
          <div className="ld-fence-posts" />
        </div>
        <ol className="ld-steps" aria-hidden>
          {ORDER.slice(0, 3).map((s, k) => (
            <li key={s} className={k < i || ready ? 'done' : k === i ? 'now' : ''} />
          ))}
        </ol>
      </div>
    </div>
  )
}

/** Inside the Canvas: tracks downloads, then compiles shaders and waits for the character. */
export function LoadProbe() {
  const setAssets = useLoading((s) => s.setAssets)
  const setStage = useLoading((s) => s.setStage)
  const gl = useThree((s) => s.gl)
  const scene = useThree((s) => s.scene)
  const camera = useThree((s) => s.camera)
  const st = useRef({ compiling: false, compiled: false, frames: 0 })

  useFrame(() => {
    const s = st.current
    // Read the download progress here rather than with the hook: the hook re-renders this
    // component while other components are rendering, which React warns about.
    const { active, progress } = useProgress.getState()
    const stage = useLoading.getState().stage
    if (stage === 'models' && useLoading.getState().assets !== progress / 100) setAssets(progress / 100)
    if (stage === 'ready') return
    if (stage === 'terrain') setStage('models')
    if (active || !player.motor) return
    if (stage === 'models') setStage('world')
    // Compile every material in view up front, so the first steps don't hitch.
    if (!s.compiling) {
      s.compiling = true
      gl.compileAsync(scene, camera).catch(() => {}).finally(() => { s.compiled = true })
      return
    }
    if (!s.compiled) return
    // A few real frames so the character is standing and the camera has settled.
    if (++s.frames >= 20) setStage('ready')
  })
  return null
}

/** Painted sky, hills and a fence line: shows before the 3D scene exists, behind the glass. */
function FarmBackdrop() {
  return (
    <svg className="ld-bg" viewBox="0 0 1600 900" preserveAspectRatio="xMidYMax slice" aria-hidden>
      <defs>
        <linearGradient id="ld-sky" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor="#f3c98b" />
          <stop offset="0.45" stopColor="#f7dfae" />
          <stop offset="1" stopColor="#dfe6c8" />
        </linearGradient>
      </defs>
      <rect width="1600" height="900" fill="url(#ld-sky)" />
      <circle cx="1180" cy="300" r="90" fill="#fff3d6" opacity="0.85" />
      <path d="M0 520 C220 430 420 470 620 440 S1040 380 1260 430 1520 470 1600 450 V900 H0Z" fill="#9db08a" />
      <path d="M0 600 C260 540 520 600 760 560 S1180 520 1600 580 V900 H0Z" fill="#7f9a6c" />
      {/* tree line */}
      <g fill="#5d7a52">
        {Array.from({ length: 26 }, (_, k) => (
          <ellipse key={k} cx={k * 64 + (k % 3) * 9} cy={560 - (k % 4) * 6} rx={34 + (k % 3) * 6} ry={30 + (k % 2) * 8} />
        ))}
      </g>
      <path d="M0 690 C300 640 640 700 960 660 S1400 640 1600 680 V900 H0Z" fill="#6a8a55" />
      {/* fence */}
      <g stroke="#7a5a3a" strokeWidth="7" strokeLinecap="round">
        <path d="M0 760 L1600 735" />
        <path d="M0 790 L1600 765" />
        {Array.from({ length: 21 }, (_, k) => (
          <path key={k} d={`M${k * 80} ${745 - k * 1.25} v80`} />
        ))}
      </g>
    </svg>
  )
}

/** Red barn with a windmill whose blades turn while loading. */
function Barn() {
  return (
    <svg className="ld-barn" viewBox="0 0 200 140" aria-hidden>
      <g className="ld-mill">
        <rect x="160" y="40" width="5" height="88" fill="#6b6f73" />
        <g className="ld-blades" style={{ transformOrigin: '162.5px 40px' }}>
          {[0, 60, 120, 180, 240, 300].map((a) => (
            <path key={a} d="M162.5 40 L160 12 L165 12 Z" fill="#c9ccd0" transform={`rotate(${a} 162.5 40)`} />
          ))}
        </g>
        <circle cx="162.5" cy="40" r="3.5" fill="#8a8f94" />
      </g>
      <path d="M30 70 L75 38 L120 70 V128 H30 Z" fill="#b0392b" />
      <path d="M24 72 L75 34 L126 72" fill="none" stroke="#f4ede0" strokeWidth="6" strokeLinejoin="round" />
      <rect x="58" y="88" width="34" height="40" fill="#8c2a1f" stroke="#f4ede0" strokeWidth="4" />
      <path d="M58 88 L92 128 M92 88 L58 128" stroke="#f4ede0" strokeWidth="3" />
      <rect x="67" y="56" width="16" height="14" fill="#f4ede0" />
      <rect x="0" y="126" width="200" height="6" rx="3" fill="#6a8a55" />
    </svg>
  )
}
