"""
Traces the limestone ledges of every bluff face from 1 m lidar, for src/scene/BluffLedges.tsx.

  python3 scripts/bluff-ledges.py /tmp/lidar/farm1m.f32 public/terrain/bluffs.json

Input: the USGS 1 m lidar DEM (AR North Corridor B1 2017, tile x44y400) resampled to game
coordinates, 2401 x 2401 float32 metres above meta.baseHeight, row = z + 1200, column = x + 1200
(scripts/lidar-1m.ts makes it; the 490 MB source tile is not kept in the repo).

Ozark bluffs are bedded limestone: flat ledges stacked up the face, each sticking out a little
over the one below. So for every steep face (slope over FACE_DEG) this follows its contour
lines every ~1.1 m of height, keeps the stretches that run across the face, and writes each as a
run of points with the outward (downhill) direction. The game turns each run into a slab.
"""
import json
import sys

import numpy as np
import contourpy
from scipy import ndimage

FACE_DEG = 42
MIN_FACE_CELLS = 40
LAYER = 1.1
STEP = 1.5  # metres between output points

src, out_path = sys.argv[1], sys.argv[2]
N = 2401
L = np.fromfile(src, dtype=np.float32).reshape(N, N).astype(np.float64)
Ls = ndimage.gaussian_filter(L, 1.0)
gz, gx = np.gradient(Ls)
slope = np.degrees(np.arctan(np.hypot(gx, gz)))
face = slope > FACE_DEG
lab, n = ndimage.label(face)
sizes = ndimage.sum(face, lab, range(1, n + 1))
keep = np.zeros(n + 1, bool)
keep[1:] = sizes >= MIN_FACE_CELLS
face = keep[lab]
near_face = ndimage.binary_dilation(face, iterations=1)
lab, n = ndimage.label(ndimage.binary_dilation(face, iterations=3))
rng = np.random.default_rng(7)

runs = []
for k, sl in enumerate(ndimage.find_objects(lab), start=1):
    if sl is None:
        continue
    r0, r1 = max(0, sl[0].start - 3), min(N, sl[0].stop + 3)
    c0, c1 = max(0, sl[1].start - 3), min(N, sl[1].stop + 3)
    sub = L[r0:r1, c0:c1]
    m = (lab[r0:r1, c0:c1] == k) & near_face[r0:r1, c0:c1]
    if m.sum() < MIN_FACE_CELLS:
        continue
    lo, hi = sub[m].min(), sub[m].max()
    if hi - lo < 3:
        continue
    gen = contourpy.contour_generator(np.arange(c0, c1), np.arange(r0, r1), sub)
    level = lo + 0.5 + rng.random() * 0.4
    top = True
    levels = []
    while level < hi - 0.3:
        levels.append(level)
        level += LAYER * (0.8 + rng.random() * 0.4)
    for li, y in enumerate(levels):
        for line in gen.lines(y):
            # Resample along the line every STEP metres.
            d = np.r_[0, np.cumsum(np.hypot(*np.diff(line, axis=0).T))]
            if d[-1] < 3:
                continue
            t = np.arange(0, d[-1], STEP)
            xs = np.interp(t, d, line[:, 0])
            zs = np.interp(t, d, line[:, 1])
            ci = np.clip(np.round(xs).astype(int), 0, N - 1)
            ri = np.clip(np.round(zs).astype(int), 0, N - 1)
            on = near_face[ri, ci]
            # Split into stretches on the face, at least 4 m long.
            idx = np.flatnonzero(np.diff(np.r_[0, on.astype(int), 0]))
            for a, b in zip(idx[::2], idx[1::2]):
                if b - a < 3:
                    continue
                # Small closed loops are single boulders or pits, not ledges.
                span = max(np.ptp(xs[a:b]), np.ptp(zs[a:b]))
                if span < 6:
                    continue
                pts = []
                for j in range(a, b):
                    gxx, gzz = gx[ri[j], ci[j]], gz[ri[j], ci[j]]
                    g = np.hypot(gxx, gzz) or 1.0
                    # Outward = downhill.
                    pts += [round(xs[j] - 1200, 2), round(zs[j] - 1200, 2), round(-gxx / g, 3), round(-gzz / g, 3)]
                runs.append({'y': round(float(y), 2), 'top': li == len(levels) - 1, 'p': pts})

json.dump({'source': 'USGS 1 m lidar AR_North_Corridor_B1_2017 x44y400', 'runs': runs}, open(out_path, 'w'), separators=(',', ':'))
total = sum(len(r['p']) // 4 for r in runs)
print(f'{len(runs)} ledge runs, {total} points, {total * STEP / 1000:.1f} km of ledge')
