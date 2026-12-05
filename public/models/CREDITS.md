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
(`scripts/build-characters.ts`, looks in `src/player/characters/specs.ts`) from the mannequin above:
repainted body, child proportions, and hair, face and headband made from simple shapes.
Same rig, so they play the mannequin's clips. Same CC0 basis; nothing else is downloaded.
