/**
 * Builds public/models/animals/<Name>.glb from the Quaternius Ultimate Animated
 * Animal Pack (CC0, https://quaternius.com). For each animal:
 *
 *   - every primitive's flat material colour is baked into a COLOR_0 attribute
 *     and the primitives are joined into one, so an animal is one draw call
 *   - only the clips the game uses are kept
 *   - meshopt-compressed
 *
 *   npm run models:animals -- --src "/path/to/Ultimate Animated Animals/glTF"
 */
import { mkdirSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { NodeIO } from '@gltf-transform/core'
import { ALL_EXTENSIONS } from '@gltf-transform/extensions'
import { dedup, prune, resample } from '@gltf-transform/functions'
import { MeshoptEncoder } from 'meshoptimizer'
import { joinQuaternius } from './quaternius'

const ANIMALS = ['Cow', 'Bull', 'Horse', 'Horse_White', 'Donkey', 'Deer', 'Stag']
const CLIPS = new Set(['Eating', 'Walk', 'Idle', 'Idle_2', 'Idle_Headlow', 'Gallop'])

const args = process.argv.slice(2)
const arg = (name: string, def?: string) => {
  const i = args.findIndex((a) => a === `--${name}` || a.startsWith(`--${name}=`))
  if (i < 0) return def
  return args[i].includes('=') ? args[i].split('=')[1] : args[i + 1]
}
const src = arg('src')
if (!src) throw new Error('--src <folder with the pack’s .gltf files> is required')
const outDir = resolve(arg('out', 'public/models/animals')!)
mkdirSync(outDir, { recursive: true })

await MeshoptEncoder.ready
const io = new NodeIO().registerExtensions(ALL_EXTENSIONS).registerDependencies({ 'meshopt.encoder': MeshoptEncoder })

for (const name of ANIMALS) {
  const doc = await io.read(join(src, `${name}.gltf`))
  const root = doc.getRoot()
  for (const a of root.listAnimations()) if (!CLIPS.has(a.getName())) a.dispose()

  joinQuaternius(doc, name)

  // No meshopt quantization: it moves positions into the node transform, which skinning ignores.
  await doc.transform(resample(), prune(), dedup())
  await io.write(join(outDir, `${name}.glb`), doc)
}
console.log(`wrote ${outDir}`)
