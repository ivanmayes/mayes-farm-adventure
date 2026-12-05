# Route A: Cora from concept art via image-to-3D

Experimental pipeline that made `public/models/characters/cora-a.glb` ("Cora (3D scan)" in the Player menu).

1. Concept art: Codex `$imagegen` (gpt-image-2) from family photos -> `cora-front-tpose.png` (front, T-POSE, white) and
   `cora-turnaround-v3.png` (front/side/back). Kept outside the repo in `~/Github/character-refs/`.
   The T-pose matters: an A-pose scan fuses the armpits and no weighting fixes that.
2. Mesh: Hunyuan3D 2.1 Mac port (`~/Github/character-refs/tools/hunyuan3d-2.1-mac`) on the front image, shape + Safe PBR.
   Its GLB has flipped UVs; use the re-exported `cora-hy-tpose-uvfix.glb`.
3. `weld.py in.glb hyw.glb` merges the per-triangle vertices and normalises: centred, feet at z=0, height H (env, 1.3).
4. `dump.py hyw.glb` writes mesh.npz and the Hunyuan texture; `bake.py 2048` projects the concept views onto the UVs.
   Each view is silhouette-fitted to the mesh (body and head separately), the front art owns the face, side art only
   above the shoulders, no side/back on the arms -> albedo.png.
5. `build.sh` runs the rest (paths inside it point at the working folder; adjust): `face.py` paints a clean cartoon
   face (flat skin, eyes, brows, freckles, open smile; positions in CFG / FACE_* env) straight onto the UV texture,
   `rig.py` with HAIRDUMP/SKINDUMP writes the hair and blotch triangle lists, `hairfix.py` recolours white texels on
   the hair mass and stray blotches on bare arms and legs, `dilate.py` refills the gutters between UV charts.
6. `rig.py hyw.glb <MPFB cora.glb (unoptimized, .cache/characters)> albedo2.png cora-a.glb`: fits the child skeleton
   (legs to slice centres, arms to their PCA axis, neck = most recessed point under the chin), copies weights from the
   MPFB body posed onto that skeleton, then: head rigid above the throat, hanging hair on spine_02/03 by height only,
   hair = colour test OR anything >4.5 cm off the back, arm weights only inside the arm capsules, hair-to-arm bridge
   faces split in two (no holes), UV-seam duplicates share weights.
   Face: the scan's face is coarse (~600 verts), lumpy, has stray inner surfaces and inconsistently wound triangles.
   So inner faces are removed, depth is replaced by a gaussian-blurred copy (FACE_SIG), smoothing moves vertices in
   depth only (sideways sliding smears the texture), and normals come from the smooth depth field, not the mesh.
7. `npx gltf-transform optimize cora-a.glb public/models/characters/cora-a.glb --compress meshopt --texture-compress webp`.

Current Cora (v2) comes from `cora-front-tpose-v2.png`: hair up, one braid down the front, nothing on the arms.
Hair draped over the shoulders in a T-pose fuses to the arms in the scan and cannot be patched afterwards, so keep
hair off the arms in the concept. For v2 the old turnaround views are switched off in bake.py (weights 0.0, front
view only) and build.sh sets BRAID_ONLY=1 (below the jaw only the front braid is hair), HAIR_OFF=9 (no hair mass on
the back) and the FACE_* feature positions measured for this scan.

Long hair (LONGHAIR=1): `longhair.py` builds it as its own mesh inside rig.py - three layers of wavy tapering locks
that follow the back of the head and the back, with a small generated strand texture, skinned to Head and the spine.
Do this for any long hair instead of scanning it.

Run the Blender scripts with the venv from scripts/build-characters.sh (`.cache/characters/venv/bin/python`); bake.py
needs numpy and Pillow (system python).
