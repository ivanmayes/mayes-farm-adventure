// usage: node scripts/blender/kids/swap-textures.mjs hair-source.glb donor(roland.glb) out.glb : swap in the donor's textures by name
import { NodeIO } from '@gltf-transform/core'; import { ALL_EXTENSIONS } from '@gltf-transform/extensions'; import { MeshoptDecoder, MeshoptEncoder } from 'meshoptimizer'
const io = new NodeIO().registerExtensions(ALL_EXTENSIONS).registerDependencies({'meshopt.decoder':MeshoptDecoder,'meshopt.encoder':MeshoptEncoder})
const [a,b,o]=process.argv.slice(2); const d=await io.read(a), r=await io.read(b)
for (const t of d.getRoot().listTextures()){ const s=r.getRoot().listTextures().find(x=>x.getName()===t.getName()); console.log(t.getName(), t.getSize(), '<-', s?.getSize(), s?.getMimeType()); if (s) t.setImage(s.getImage()).setMimeType(s.getMimeType()) }
await io.write(o,d)
