# Model credits

`mannequin.glb`: the mannequin and 20 of the clips from **Universal Animation Library**
(standard, March 2025) by Quaternius, https://quaternius.com/packs/universalanimationlibrary.html.
License: CC0 1.0 (public domain). The file is the pack's `UAL1_Standard.glb`,
trimmed to the clips the game uses and compressed with gltf-transform (resample, quantize, meshopt).

Original sha256: 69591853d817488edaa8fd9bf8fc1d821eaeaf789f8627b3cd23b41c4ed67997

The rig is the Unreal-mannequin-style humanoid skeleton (65 bones), so any character model on the
same skeleton (Quaternius "Universal Base Characters", Unreal, Mixamo after retargeting) can reuse
these animations.

`characters/*.glb`: family characters built by `npm run models:characters`
(`scripts/blender/build_character.py`) from an MPFB 2 / MakeHuman body
(https://github.com/makehumancommunity/mpfb2, assets CC0 1.0) with hair, clothes and face added by the
script, on a copy of the mannequin's skeleton above.
