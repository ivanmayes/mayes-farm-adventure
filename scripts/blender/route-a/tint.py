# usage: tint.py in.png out.png r,g,b   Shifts hair-coloured texels so their mean becomes the given colour.
# The face painted by face.py (mask /tmp/facesel.png) is left alone. Runs last: the rig's masks need the scan's own hues.
import sys, numpy as np
from PIL import Image, ImageFilter
a = np.asarray(Image.open(sys.argv[1]).convert('RGB')).astype(np.float32) / 255
tgt = np.array([float(v) for v in sys.argv[3].split(',')], np.float32)
face = np.asarray(Image.open('/tmp/facesel.png').resize(a.shape[1::-1]).filter(ImageFilter.MaxFilter(5))) > 0
mx = a.max(2); mn = a.min(2); sat = (mx - mn) / (mx + 1e-6); rg = a[..., 0] / (a[..., 1] + 1e-6)
def ss(e0, e1, v): t = np.clip((v - e0) / (e1 - e0), 0, 1); return t * t * (3 - 2 * t)
w = ss(0.50, 0.62, sat) * ss(1.45, 1.65, rg) * (mx > 0.1) * ~face
mean = (a * w[..., None]).sum((0, 1)) / w.sum()
out = a * (1 - w[..., None]) + np.clip(a * (tgt / mean)[None, None], 0, 1) * w[..., None]
Image.fromarray((out * 255).astype(np.uint8)).save(sys.argv[2]); print('hair tint', mean.round(2), '->', tgt, 'texels', int((w > 0.5).sum()))
