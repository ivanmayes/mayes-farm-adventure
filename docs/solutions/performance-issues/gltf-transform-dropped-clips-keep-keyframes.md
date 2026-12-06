---
title: Dropping glTF animations with gltf-transform leaves their keyframe data in the file
module: model build scripts
date: 2026-12-06
problem_type: performance_issue
component: tooling
severity: medium
symptoms:
  - A GLB stays almost as large after deleting most of its animation clips
  - fox.glb was 1.1 MB with only 5 of its clips kept
root_cause: wrong_api
resolution_type: code_fix
tags: [gltf-transform, prune, animation, glb-size, quaternius]
---

## Problem

Calling `animation.dispose()` on the clips we don't need and then running `prune()` does not
shrink the file much. The clip goes, but its channels and samplers stay alive, so `prune()`
still sees the keyframe accessors as used and keeps them.

## Symptoms

- `public/models/wildlife/fox.glb` came out at 1.1 MB after keeping 5 clips of the Quaternius Fox.
- After also disposing the clip's channels and samplers it came out at 467 KB.

## What Didn't Work

`a.dispose()` followed by `doc.transform(resample(), prune(), dedup())`, the pattern in
`scripts/build-animals.ts` (the loop that drops clips not in `CLIPS`).

## Solution

Dispose the children first. `scripts/build-wildlife.ts`, `dropClip()`:

```ts
function dropClip(a: Animation) {
  for (const c of a.listChannels()) c.dispose()
  for (const s of a.listSamplers()) s.dispose()
  a.dispose()
}
```

## Why This Works

In gltf-transform, an `AnimationSampler` holds the input/output accessors and is a property
in its own right. Disposing the `Animation` detaches it but leaves the samplers referencing
their accessors, so `prune()` does not treat those accessors as unused.

## Prevention

- Use `dropClip()` whenever a build script removes clips, and check the output size.
- Open work: `scripts/build-animals.ts` still uses `a.dispose()` alone, so the farm animal GLBs
  (`public/models/animals/*.glb`, about 1 MB each, Deer and Stag included, which wildlife reuses)
  probably carry dead keyframe data. Moving `dropClip()` into `scripts/quaternius.ts` and calling
  it from both scripts gives one way to drop a clip; rebuild with `npm run models:animals` and
  compare sizes.
