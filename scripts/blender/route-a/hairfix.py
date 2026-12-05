# usage: hairfix.py tris.npy albedo_in.png albedo_out.png [skin]
# Texels on the hair mass that the projection left white or shirt-coloured get hair colour, keeping their shading.
import sys, numpy as np
from PIL import Image, ImageDraw, ImageFilter
tu = np.load(sys.argv[1]); im = Image.open(sys.argv[2]).convert('RGB'); W, Hh = im.size
m = Image.new('L', (W, Hh), 0); d = ImageDraw.Draw(m)
for t in tu: d.polygon([(u * W, (1 - v) * Hh) for u, v in t], fill=255)
m = np.asarray(m.filter(ImageFilter.MaxFilter(3))) > 0
a = np.asarray(im).astype(np.float32) / 255
mx = a.max(2); mn = a.min(2); sat = (mx - mn) / (mx + 1e-6)
ishair = (sat > 0.6) & (a[..., 0] > a[..., 1] * 1.6)
if len(sys.argv) > 4:  # skin mode: keep skin-coloured texels, repaint the rest as skin
    ishair = (sat > 0.27) & (sat < 0.62) & (mx > 0.4)
ref = a[m & ishair]; mean = ref.mean(0); lref = np.median(ref @ [0.3, 0.6, 0.1])
bad = m & ~ishair
lum = a @ np.array([0.3, 0.6, 0.1], np.float32)
# shading: local contrast only (white tips would otherwise turn bright orange)
blur = np.asarray(Image.fromarray((lum * 255).astype(np.uint8)).filter(ImageFilter.GaussianBlur(12))).astype(np.float32) / 255
gain = np.clip(1 + (lum - blur) * 2.5, 0.55, 1.5) * 0.9
out = a.copy(); out[bad] = np.clip(mean[None] * gain[bad][:, None], 0, 1)
Image.fromarray((out * 255).astype(np.uint8)).save(sys.argv[3]); print('hair texels', int(m.sum()), 'recoloured', int(bad.sum()), 'mean', mean.round(2))
