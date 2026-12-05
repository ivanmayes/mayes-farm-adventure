# Route A: Cora from concept art via image-to-3D

Experimental pipeline that made `public/models/characters/cora-a.glb` ("Cora (3D scan)" in the Player menu).

1. Concept art: Codex `$imagegen` (gpt-image-2) from family photos -> `cora-front-v3.png` (front, A-pose, white) and
   `cora-turnaround-v3.png` (front/side/back). Kept outside the repo in `~/Github/character-refs/`.
2. Mesh: Hunyuan3D 2.1 Mac port (`~/Github/character-refs/tools/hunyuan3d-2.1-mac`) on the front image, shape + Safe PBR.
   Its GLB has flipped UVs; use the re-exported `cora-hy-textured-uvfix.glb`.
3. `weld.py in.glb hyw.glb` merges the per-triangle vertices (smooth shading).
4. `dump.py hyw.glb` writes mesh.npz and the Hunyuan texture; `bake.py 2048` projects the concept views onto the UVs
   (front art owns the face; side art only above the shoulders; no side/back on the arms) -> albedo.png.
5. `rig.py hyw.glb <MPFB cora.glb (unoptimized, .cache/characters)> albedo.png cora-a.glb`: fits the child skeleton to the
   A-pose, bone-heat weights from a voxel proxy, hair to head/neck/spine, poses into the mannequin T-pose and rebinds.
6. `npx gltf-transform optimize cora-a.glb public/models/characters/cora-a.glb --compress meshopt --texture-compress webp`.

Run the Blender scripts with the venv from scripts/build-characters.sh (`.cache/characters/venv/bin/python`); bake.py
needs numpy and Pillow (system python).
