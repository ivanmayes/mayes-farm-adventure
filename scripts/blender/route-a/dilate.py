# usage: dilate.py albedo_in.png albedo_out.png  -- refill the gutters between UV charts from the nearest covered texel
# (after repainting parts of the texture the old colours are still in the gutters and bleed in at lower mips)
import sys, os, numpy as np
from PIL import Image
from scipy import ndimage as ndi
im = np.asarray(Image.open(sys.argv[1]).convert('RGB')); R = im.shape[0]
if os.path.exists('cov%d.npy' % R): cov = np.load('cov%d.npy' % R)
else:
    d = np.load('mesh.npz'); UV = d['UV']; cov = np.zeros((R, R), bool)
    for uv in UV * R:
        uc, vc = uv[:, 0], R - uv[:, 1]
        xa, xb = max(int(np.floor(uc.min())), 0), min(int(np.ceil(uc.max())), R - 1); ya, yb = max(int(np.floor(vc.min())), 0), min(int(np.ceil(vc.max())), R - 1)
        gx, gy = np.meshgrid(np.arange(xa, xb + 1) + 0.5, np.arange(ya, yb + 1) + 0.5)
        den = (vc[1] - vc[2]) * (uc[0] - uc[2]) + (uc[2] - uc[1]) * (vc[0] - vc[2])
        if abs(den) < 1e-12: continue
        l0 = ((vc[1] - vc[2]) * (gx - uc[2]) + (uc[2] - uc[1]) * (gy - vc[2])) / den
        l1 = ((vc[2] - vc[0]) * (gx - uc[2]) + (uc[0] - uc[2]) * (gy - vc[2])) / den
        cov[ya:yb + 1, xa:xb + 1] |= (l0 >= 0) & (l1 >= 0) & (1 - l0 - l1 >= 0)
    np.save('cov%d.npy' % R, cov)
idx = ndi.distance_transform_edt(~cov, return_distances=False, return_indices=True)
Image.fromarray(im[idx[0], idx[1]]).save(sys.argv[2]); print('gutter texels refilled', int((~cov).sum()))
