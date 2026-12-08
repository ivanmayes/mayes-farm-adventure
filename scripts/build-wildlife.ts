/**
 * Builds public/models/wildlife/<id>.glb and manifest.json for the wildlife
 * system (src/wildlife/). Works with whatever sources are present; species whose
 * model isn't built are simply not seeded in the game.
 *
 *   npm run models:wildlife -- --quaternius "<Ultimate Animated Animals>/glTF" --downloads ~/Downloads/wildlife
 *
 * Sources:
 *   --quaternius  Quaternius Ultimate Animated Animal Pack glTF folder (CC0): Fox.gltf -> fox,
 *                 Wolf.gltf -> wolf (tinted tan in the game for the coyote).
 *   --downloads   a folder of free downloads named after the model id, .glb or .gltf:
 *                 elk, squirrel, bird, crow, vulture, owl, bear, skunk, heron (Sketchfab WildPoly3D,
 *                 WildMesh_3D and others) and rabbit, raccoon, frog, bat, rat (Quaternius on Poly Pizza).
 * The deer and stag reuse public/models/animals/Deer.glb and Stag.glb (no copy).
 *
 * The manifest keeps earlier entries, so the two kinds of source can be built on different days.
 * For each model it records the clips and which clip plays each shared verb (idle, eat, walk, run,
 * fly, glide, dead), and the body length.
 */
import { existsSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from 'node:fs'
import { basename, extname, join, resolve } from 'node:path'
import { NodeIO, type Animation, type Document } from '@gltf-transform/core'
import { ALL_EXTENSIONS } from '@gltf-transform/extensions'
import { dedup, getBounds, metalRough, prune, resample, textureCompress } from '@gltf-transform/functions'
import sharp from 'sharp'
import { MeshoptDecoder, MeshoptEncoder } from 'meshoptimizer'
import { joinQuaternius } from './quaternius'

const VERBS = ['idle', 'eat', 'walk', 'run', 'fly', 'glide', 'dead'] as const
type Verb = (typeof VERBS)[number]
/** Clip-name patterns per verb, first match wins. */
const VERB_PATTERNS: Record<Verb, RegExp[]> = {
  idle: [/^idle$/i, /^idle[_ ]?0?1$/i, /idle(?!.*(hit|react|jump))/i, /stand/i],
  eat: [/eat/i, /graze/i, /peck/i, /idle[_ ]?2.*low|headlow/i],
  walk: [/^walk$/i, /walk(?!.*back)/i, /hop/i],
  run: [/gallop$/i, /^run$/i, /run|gallop|trot/i, /jump/i],
  fly: [/^fly$/i, /fly|flap|flight/i],
  glide: [/glide|soar/i, /fly/i],
  dead: [/death|dead|die|lie/i],
}
/** Drop a clip with its samplers, so prune() can free their keyframe data. */
function dropClip(a: Animation) {
  for (const c of a.listChannels()) c.dispose()
  for (const s of a.listSamplers()) s.dispose()
  a.dispose()
}

/** Quaternius pack animals built here, and the clips kept. */
const QUATERNIUS: Record<string, string> = { Fox: 'fox', Wolf: 'wolf' }
const QUATERNIUS_CLIPS = new Set(['Eating', 'Walk', 'Idle', 'Idle_2_HeadLow', 'Gallop'])
/** Ids accepted from the downloads folder. */
const DOWNLOAD_IDS = ['elk', 'squirrel', 'bird', 'crow', 'eagle', 'vulture', 'owl', 'bear', 'skunk', 'heron', 'rabbit', 'raccoon', 'frog', 'bat', 'rat', 'opossum']
/**
 * Clip choices that the name patterns get wrong for a download (clip names after
 * dropping any "Rig|Rig|" prefix), and a turn so the model faces +z like the rest.
 */
const OVERRIDES: Record<string, { verbs?: Partial<Record<Verb, string>>; yaw?: number }> = {
  elk: { verbs: { idle: 'Stand_Breathing_01', eat: 'Stand_Eating_01', walk: 'Walk', run: 'Trot', dead: 'Lying_Idle_02' } },
  bear: { verbs: { idle: 'Stand_Idle_01', eat: 'Stand_Eating_01', walk: 'Walk', run: 'Trot', dead: 'Lying_Idle_01' } },
  squirrel: { verbs: { idle: 'Idle', eat: 'lookaround', walk: 'run', run: 'run' } },
  crow: { verbs: { idle: 'idle_1', eat: 'idle_2', fly: 'flapping' } },
  heron: { verbs: { idle: 'Scene' } },
}

/** Models already in the game, used as they are. */
const EXISTING: Record<string, string> = { deer: '../animals/Deer.glb', stag: '../animals/Stag.glb' }

interface ManifestModel {
  file: string
  clips: string[]
  verbs: Partial<Record<Verb, string>>
  /** Turn (radians about y) that makes the model face +z. */
  yaw?: number
  /** Longest horizontal size of the model as built, metres (before the game scales it). */
  length: number
  source: string
}

const args = process.argv.slice(2)
const arg = (name: string) => {
  const i = args.findIndex((a) => a === `--${name}` || a.startsWith(`--${name}=`))
  if (i < 0) return undefined
  return args[i].includes('=') ? args[i].split('=')[1] : args[i + 1]
}
const outDir = resolve(arg('out') ?? 'public/models/wildlife')
mkdirSync(outDir, { recursive: true })
const manifestPath = join(outDir, 'manifest.json')
const manifest: { models: Record<string, ManifestModel> } = existsSync(manifestPath) ? JSON.parse(readFileSync(manifestPath, 'utf8')) : { models: {} }

await MeshoptEncoder.ready
await MeshoptDecoder.ready
const io = new NodeIO().registerExtensions(ALL_EXTENSIONS).registerDependencies({ 'meshopt.encoder': MeshoptEncoder, 'meshopt.decoder': MeshoptDecoder })

function verbsFor(clips: string[]) {
  const verbs: Partial<Record<Verb, string>> = {}
  for (const v of VERBS) {
    for (const re of VERB_PATTERNS[v]) {
      const hit = clips.find((c) => re.test(c))
      if (hit) { verbs[v] = hit; break }
    }
  }
  return verbs
}

function describe(doc: Document, file: string, source: string): ManifestModel {
  const root = doc.getRoot()
  const clips = root.listAnimations().map((a) => a.getName())
  const scene = root.getDefaultScene() ?? root.listScenes()[0]
  const { min, max } = getBounds(scene)
  return { file, clips, verbs: verbsFor(clips), length: +Math.max(max[0] - min[0], max[2] - min[2]).toFixed(3), source }
}

// ---- Existing farm models ----
for (const [id, file] of Object.entries(EXISTING)) {
  const path = join(outDir, file)
  if (!existsSync(path)) continue
  manifest.models[id] = describe(await io.read(path), file, 'Quaternius Ultimate Animated Animal Pack (CC0), see models/animals')
}

// ---- Quaternius pack ----
const qDir = arg('quaternius')
if (qDir) {
  for (const [name, id] of Object.entries(QUATERNIUS)) {
    const src = join(qDir, `${name}.gltf`)
    if (!existsSync(src)) { console.log(`skip ${id}: no ${src}`); continue }
    const doc = await io.read(src)
    for (const a of doc.getRoot().listAnimations()) if (!QUATERNIUS_CLIPS.has(a.getName())) dropClip(a)
    joinQuaternius(doc, name)
    // No meshopt quantization: it moves positions into the node transform, which skinning ignores.
    await doc.transform(resample(), prune(), dedup())
    await io.write(join(outDir, `${id}.glb`), doc)
    manifest.models[id] = describe(doc, `${id}.glb`, `Quaternius Ultimate Animated Animal Pack (CC0): ${name}.gltf`)
    console.log(`${id}: ${manifest.models[id].clips.join(', ')}`)
  }
}

// ---- Free downloads (Sketchfab, Poly Pizza) ----
// Poly Pizza files carry no credit, so it is kept here.
const POLY_PIZZA: Record<string, string> = {
  frog: 'https://poly.pizza/m/9Z2V8fpazF',
  bat: 'https://poly.pizza/m/hNO9XvjlKa',
  rat: 'https://poly.pizza/m/iltq5bVNaV',
}
/** Sketchfab downloads name their author, licence and page in asset.extras. */
/** Species modelled and animated in Blender here (scripts/blender/wildlife/<id>.py, built into a downloads folder). */
const OURS = new Set(['rabbit', 'raccoon', 'opossum', 'coyote', 'hawk', 'songbird', 'crow', 'heron'])
function sourceOf(asset: { extras?: Record<string, unknown> }, id: string, file: string): string {
  const x = asset.extras ?? {}
  if (!x.source && OURS.has(id)) return `ours, modelled in Blender: scripts/blender/wildlife/${id}.py`
  if (x.source) return `${x.title} by ${x.author}, ${x.license}: ${x.source}`
  if (POLY_PIZZA[id]) return `Quaternius (CC0) via Poly Pizza: ${POLY_PIZZA[id]}`
  return `free download: ${file}`
}
const dlDir = arg('downloads')
if (dlDir) {
  for (const f of readdirSync(dlDir)) {
    const ext = extname(f).toLowerCase()
    const id = basename(f, extname(f)).toLowerCase()
    if ((ext !== '.glb' && ext !== '.gltf') || !DOWNLOAD_IDS.includes(id)) continue
    const doc = await io.read(join(dlDir, f))
    const root = doc.getRoot()
    const anims = root.listAnimations()
    // "Bird1014_Rig|Bird1014_Rig|fly" -> "fly"
    for (const a of anims) a.setName(a.getName().split('|').pop()!)
    const over = OVERRIDES[id] ?? {}
    // Keep only the clips the game uses when there are many.
    if (anims.length > 12) {
      const keep = new Set(Object.values({ ...verbsFor(anims.map((a) => a.getName())), ...over.verbs }))
      for (const a of anims) if (!keep.has(a.getName())) dropClip(a)
    }
    // metalRough: the game's three.js no longer reads spec-gloss materials (they come out white).
    await doc.transform(metalRough(), resample(), prune(), dedup())
    // our Blender fur maps come out as PNG (~1.3 MB a critter); webp keeps them ~10x smaller
    if (OURS.has(id)) await doc.transform(textureCompress({ encoder: sharp, targetFormat: 'webp', quality: 85 }))
    await io.write(join(outDir, `${id}.glb`), doc)
    const m = describe(doc, `${id}.glb`, sourceOf(root.getAsset(), id, f))
    m.verbs = { ...m.verbs, ...over.verbs }
    if (over.yaw) m.yaw = over.yaw
    manifest.models[id] = m
    console.log(`${id}: ${manifest.models[id].clips.join(', ')}`)
  }
}

writeFileSync(manifestPath, JSON.stringify(manifest, null, 2) + '\n')
console.log(`manifest: ${Object.keys(manifest.models).join(', ')}`)
