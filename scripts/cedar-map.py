"""Cedar-probability grid for src/world/treeKinds.ts -> public/terrain/cedar.bin.

Inputs (project files, not in the repo):
  farm-adventure/aerial-leafoff/leafoff-0.5m.jpg  Esri Wayback 23880 (spring 2015, leaf-off),
      z18 tiles reprojected to game coords, x0 -740, z0 -960, 0.5 m/px
  farm-adventure/aerial-hi/mosaic-0.4m.jpg        summer Google mosaic, same origin, 0.4 m/px
A pixel is cedar when it is green in the leaf-off photo (only cedars and grass are green
then) and canopy in the summer photo (dark, R/G < 0.8, which rules out grass).
Per 4 m cell: cedar pixels / canopy pixels, smoothed 3x3, x1.3, clipped to 0-1.

  pip install numpy scipy pillow
  python3 scripts/cedar-map.py <leafoff.jpg> <mosaic.jpg> public/terrain/cedar.bin
"""
import sys
import numpy as np
from PIL import Image
from scipy import ndimage

Image.MAX_IMAGE_PIXELS = None
leafoff, summer, out = sys.argv[1:4]
lo = np.asarray(Image.open(leafoff).convert('RGB')).astype(np.float32)
H, W = lo.shape[:2]
su = np.asarray(Image.open(summer).convert('RGB').resize((W, H), Image.BILINEAR)).astype(np.float32)
su = ndimage.uniform_filter(su, (5, 5, 1))
R, G, B = lo[..., 0], lo[..., 1], lo[..., 2]
V = lo.max(-1)
green = (G - R > 8) & (G - B > 8) & (V < 115)
canopy = (su.max(-1) < 100) & (su[..., 0] / np.maximum(su[..., 1], 1) < 0.8)
ced = green & canopy
h, w = H // 8, W // 8
cs = ndimage.uniform_filter(ced[:h * 8, :w * 8].reshape(h, 8, w, 8).sum((1, 3)).astype(np.float32), 3)
ns = ndimage.uniform_filter(canopy[:h * 8, :w * 8].reshape(h, 8, w, 8).sum((1, 3)).astype(np.float32), 3)
p = np.clip(np.where(ns > 4, cs / np.maximum(ns, 1), 0) * 1.3, 0, 1)
open(out, 'wb').write((p * 255).round().astype(np.uint8).tobytes())
print(f'{w}x{h} cells, mean over woods {p[ns > 16].mean():.2f}')
