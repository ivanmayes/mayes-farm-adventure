/**
 * Builds public/models/mannequin.glb: the Quaternius Universal Animation Library
 * mannequin (CC0) with the clips the game uses, from both libraries on the same rig:
 *
 *   UAL1  UAL1_Standard.glb  locomotion, swim, jump, sit, pistol aim/shoot, punch, ...
 *   UAL2  UAL2_Standard.glb  overhand throw, climb up a ledge, carry, farm work, melee hook, ...
 *
 *   npm run models:mannequin -- --ual1 /path/UAL1_Standard.glb --ual2 "/path/UAL2_Standard.glb"
 *
 * UAL1: https://quaternius.com/packs/universalanimationlibrary.html (sha256 69591853...)
 * UAL2: https://opengameart.org/content/universal-animation-library-2 (Unreal-Godot/UAL2_Standard.glb, sha256 0815dd05...)
 * Add a clip by adding its name to CLIPS below and re-running.
 */
import { NodeIO, type Document, type Node } from '@gltf-transform/core'
import { ALL_EXTENSIONS } from '@gltf-transform/extensions'
import { dedup, meshopt, prune, quantize, resample } from '@gltf-transform/functions'
import { MeshoptEncoder } from 'meshoptimizer'

/** Clips to keep, by library. Names are the libraries' own. */
const CLIPS = {
  ual1: [
    // Locomotion, jumping, swimming, driving (the character controller and vehicles).
    'Idle_Loop', 'Walk_Loop', 'Jog_Fwd_Loop', 'Sprint_Loop', 'Crouch_Idle_Loop', 'Crouch_Fwd_Loop',
    'Jump_Start', 'Jump_Loop', 'Jump_Land', 'Swim_Idle_Loop', 'Swim_Fwd_Loop', 'Driving_Loop', 'Roll',
    // Emotes and interactions.
    'Dance_Loop', 'Interact', 'PickUp_Table', 'Fixing_Kneeling', 'Sitting_Idle_Loop', 'Push_Loop', 'Death01',
    // Mini games: sitting down on a swing, aiming and shooting, whacking, getting hit.
    'Sitting_Enter', 'Sitting_Exit', 'Pistol_Idle_Loop', 'Pistol_Aim_Neutral', 'Pistol_Aim_Up', 'Pistol_Aim_Down',
    'Pistol_Shoot', 'Punch_Jab', 'Sword_Attack', 'Hit_Chest', 'Spell_Simple_Shoot',
  ],
  ual2: [
    // Mini games: throwing rocks, climbing onto ledges (root motion), carrying, cheering,
    // farm jobs, a big swing for whack-a-mole.
    'OverhandThrow', 'ClimbUp_1m_RM', 'Walk_Carry_Loop', 'Yes', 'Farm_Harvest', 'Farm_PlantSeed',
    'Farm_Watering', 'Melee_Hook', 'Consume', 'Idle_FoldArms_Loop', 'Hit_Knockback',
  ],
}

const args = process.argv.slice(2)
const arg = (name: string) => {
  const i = args.indexOf(`--${name}`)
  return i >= 0 ? args[i + 1] : undefined
}
const ual1 = arg('ual1'), ual2 = arg('ual2')
if (!ual1 || !ual2) throw new Error('--ual1 <UAL1_Standard.glb> and --ual2 <UAL2_Standard.glb> are required')
const out = arg('out') ?? 'public/models/mannequin.glb'

await MeshoptEncoder.ready
const io = new NodeIO().registerExtensions(ALL_EXTENSIONS).registerDependencies({ 'meshopt.encoder': MeshoptEncoder })
const doc = await io.read(ual1)
const src = await io.read(ual2)
const root = doc.getRoot()

// UAL1: drop the clips we don't use.
const keep1 = new Set(CLIPS.ual1)
for (const a of root.listAnimations()) if (!keep1.has(a.getName())) a.dispose()

// UAL2: copy the clips we want onto UAL1's skeleton, matching bones by name.
const byName = new Map<string, Node>()
for (const n of root.listNodes()) byName.set(n.getName(), n)
const buffer = root.listBuffers()[0]
const copyAccessor = (d: Document, a: import('@gltf-transform/core').Accessor) =>
  d.createAccessor().setType(a.getType()).setArray(a.getArray()!.slice()).setBuffer(buffer)
let missing = 0
for (const want of CLIPS.ual2) {
  const a = src.getRoot().listAnimations().find((x) => x.getName() === want)
  if (!a) throw new Error(`UAL2 has no clip ${want}`)
  const anim = doc.createAnimation(want)
  for (const ch of a.listChannels()) {
    const target = byName.get(ch.getTargetNode()!.getName())
    if (!target) { missing++; continue }
    const s = ch.getSampler()!
    const sampler = doc.createAnimationSampler()
      .setInput(copyAccessor(doc, s.getInput()!))
      .setOutput(copyAccessor(doc, s.getOutput()!))
      .setInterpolation(s.getInterpolation())
    anim.addSampler(sampler).addChannel(doc.createAnimationChannel().setTargetNode(target).setTargetPath(ch.getTargetPath()!).setSampler(sampler))
  }
}
if (missing) console.warn(`${missing} UAL2 channels had no matching bone`)

const names = root.listAnimations().map((a) => a.getName()).sort()
const expected = [...CLIPS.ual1, ...CLIPS.ual2]
const absent = expected.filter((n) => !names.includes(n))
if (absent.length) throw new Error(`missing clips: ${absent.join(', ')}`)

await doc.transform(resample(), prune(), dedup(), quantize(), meshopt({ encoder: MeshoptEncoder }))
await io.write(out, doc)
console.log(`wrote ${out}: ${names.length} clips`)
