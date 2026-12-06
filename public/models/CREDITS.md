# Model credits

`mannequin.glb`: the mannequin and 42 clips from Quaternius's **Universal Animation Library**
(standard, March 2025, https://quaternius.com/packs/universalanimationlibrary.html) and
**Universal Animation Library 2** (standard, https://quaternius.com/packs/universalanimationlibrary2.html).
License: CC0 1.0 (public domain) for both. Built by `npm run models:mannequin` (scripts/build-mannequin.ts):
the mesh and skeleton come from `UAL1_Standard.glb`; UAL2 clips (throw, climb, carry, farm work...)
are copied onto the same skeleton by bone name; then trimmed and compressed with gltf-transform
(resample, quantize, meshopt). The clip list is in the script.

Original sha256:
- UAL1_Standard.glb 69591853d817488edaa8fd9bf8fc1d821eaeaf789f8627b3cd23b41c4ed67997
- UAL2_Standard.glb (Unreal-Godot folder) 0815dd05531cae9bc313fc9c0ba81330bc72f8e19ec45f73738e74ddc5796a43

The rig is the Unreal-mannequin-style humanoid skeleton (65 bones), so any character model on the
same skeleton (Quaternius "Universal Base Characters", Unreal, Mixamo after retargeting) can reuse
these animations.

`characters/*.glb`: family characters built by `npm run models:characters`
(`scripts/blender/build_character.py`) from an MPFB 2 / MakeHuman body
(https://github.com/makehumancommunity/mpfb2, assets CC0 1.0) with hair, clothes and face added by the
script, on a copy of the mannequin's skeleton above.

`wildlife/*.glb`: wild animals built by `npm run models:wildlife` (`scripts/build-wildlife.ts`).
Each model's source is also recorded in `wildlife/manifest.json`.
- deer, stag, fox, wolf (used as coyote): Quaternius Ultimate Animated Animal Pack (CC0).
- frog, bat, rat (used as opossum): Quaternius via Poly Pizza (CC0): https://poly.pizza/m/9Z2V8fpazF, https://poly.pizza/m/hNO9XvjlKa, https://poly.pizza/m/iltq5bVNaV
- elk, bear: WildMesh 3D (https://sketchfab.com/WildMesh_3D), CC BY 4.0: "Elk Animated Stylized", "Bear Animated Cel Shading 3D Model".
- squirrel, bird, crow, owl, vulture: WildPoly3D (https://sketchfab.com/WildPoly3D), CC BY-NC 4.0: "Squirrel", "Bird", "Crow Baby", "Owl", "Volture" - Animated Low Poly.
- heron: "Heron" by nicolefh (https://sketchfab.com/nicolefh), CC BY 4.0.
- skunk: "Low Poly Skunk" by Mysticreator (https://sketchfab.com/Mysticreator), CC BY 4.0.
CC BY-NC models are fine for this private family game; they could not be used in anything sold.
