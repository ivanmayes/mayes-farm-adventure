# usage: face.py albedo_in.png albedo_out.png
# Repaints the face as a clean cartoon face (flat skin, simple eyes, brows, open smile) straight onto the UV texture.
# Feature positions are in metres on the welded, normalised mesh (x right, z up); see CFG.
import sys, os, numpy as np
from PIL import Image
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from facemap import face_texels
CFG = dict(cx=0.004, eye_z=1.118, eye_dx=0.045, mouth_z=1.056, mouth_hw=0.046, mouth_drop=0.019, brow_z=1.156, nose_z=1.078,
           in_c=1.09, in_rx=0.064, in_rz=0.086, out_c=1.10, out_rx=0.10, out_rz=0.112)
for k in CFG:
    if os.environ.get('FACE_' + k.upper()): CFG[k] = float(os.environ['FACE_' + k.upper()])
g = CFG
def _c(name, d): return [float(v) for v in os.environ[name].split(',')] if os.environ.get(name) else d
BROW = _c('FACE_BROW', [0.62, 0.30, 0.13]); IRIS_D = _c('FACE_IRIS_DARK', [0.16, 0.30, 0.46]); IRIS = _c('FACE_IRIS', [0.36, 0.62, 0.80]); IRIS_L = _c('FACE_IRIS_LIGHT', [0.55, 0.80, 0.90])
FRECK = float(os.environ.get('FACE_FRECKLES', '0.55'))
im = np.asarray(Image.open(sys.argv[1]).convert('RGB')).astype(np.float32) / 255
X, Nn, TX = face_texels(im.shape[0])
x = X[:, 0] - g['cx']; z = X[:, 2]
old = im[TX[:, 0], TX[:, 1]]
mx = old.max(1); mn = old.min(1); sat = (mx - mn) / (mx + 1e-6)
hairlike = (sat > 0.6) & (old[:, 0] > old[:, 1] * 1.6)
inner = (x / g['in_rx']) ** 2 + ((z - g['in_c']) / g['in_rz']) ** 2 < 1
outer = (x / g['out_rx']) ** 2 + ((z - g['out_c']) / g['out_rz']) ** 2 < 1
# front skin by depth, not by normal: the scan has flipped triangles on the face
_cx = np.clip(((x + 0.16) / 0.002).astype(int), 0, 159); _cz = np.clip(((z - 0.94) / 0.002).astype(int), 0, 199)
_dm = np.full((200, 160), 9.0); np.minimum.at(_dm, (_cz, _cx), X[:, 1])
from scipy import ndimage as _nd
_dm = _nd.minimum_filter(_dm, 5)
front = (X[:, 1] < _dm[_cz, _cx] + 0.02 + float(os.environ.get('FACE_SIDE_SLACK', '0')) * np.clip(np.abs(x) - 0.04, 0, 1)) | (Nn[:, 1] < 0.4)
# hair zone decided on a smoothed 2 mm map, so stray dark smudges on the cheeks don't survive as ragged islands
from scipy import ndimage as ndi
_gx = np.clip(((x + 0.16) / 0.002).astype(int), 0, 159); _gz = np.clip(((z - 0.94) / 0.002).astype(int), 0, 199)
_h = np.zeros((200, 160)); _n = np.zeros((200, 160))
np.add.at(_h, (_gz[front], _gx[front]), hairlike[front]); np.add.at(_n, (_gz[front], _gx[front]), 1)
_ratio = ndi.gaussian_filter(_h, 2.5) / (ndi.gaussian_filter(_n, 2.5) + 1e-6)
hairzone = _ratio[_gz, _gx] > 0.5
browband = (np.abs(x) < 0.078) & (z > g['brow_z'] - 0.028) & (z < g['brow_z'] + 0.012)
if os.environ.get('FACE_HAIR_EDGE'): browband &= ~hairzone | (np.abs(x) < 0.06)
sel = front & (inner | browband | (outer & ~hairzone))
print('in inner: not front', int((inner & ~front).sum()), 'hairlike kept in outer', int((front & outer & ~inner & hairzone).sum()))
skin_ref = old[front & outer & ~hairlike & (sat > 0.3) & (sat < 0.6) & (mx > 0.75)]
skin = np.median(skin_ref, 0) if len(skin_ref) > 500 else np.array([0.93, 0.70, 0.58])
skin = np.clip(0.5 * skin + 0.5 * np.array([0.96, 0.76, 0.65]), 0, 1)
def ss(e0, e1, v): t = np.clip((v - e0) / (e1 - e0), 0, 1); return t * t * (3 - 2 * t)
def mix(a, b, t): return a * (1 - t[:, None]) + np.asarray(b)[None] * t[:, None]
AA = 0.0012
def paint(x, z):
    col = np.repeat(skin[None], len(x), 0)
    # soft shading: a touch warmer low on the face, blush on the cheeks
    col = mix(col, skin * [0.97, 0.93, 0.91], ss(1.06, 0.99, z) * 0.6)
    for sx in (-1, 1):
        d = np.hypot((x - sx * 0.058) / 1.25, z - 1.074)
        col = mix(col, [0.96, 0.60, 0.55], (1 - ss(0.0, 0.026, d)) * 0.45)
    # freckles: fixed scatter over nose and cheeks
    rng = np.random.default_rng(7)
    for _ in range(26):
        fx = rng.uniform(-0.062, 0.062); fz = 1.09 - 0.012 * rng.random() - 0.010 * (abs(fx) / 0.062) + rng.normal(0, 0.004)
        d = np.hypot(x - fx, z - fz); col = mix(col, skin * [0.82, 0.66, 0.55], (1 - ss(0.0010, 0.0022, d)) * FRECK)
    # nose: a small soft shadow under the tip
    d = np.hypot((x) / 1.6, (z - (g['nose_z'] - 0.004 + 18 * x * x)))
    col = mix(col, skin * [0.86, 0.72, 0.68], (1 - ss(0.0015, 0.004, d)) * (np.abs(x) < 0.014) * 0.8)
    # brows
    for sx in (-1, 1):
        bx = (x * sx - 0.047) / 0.027
        bz = g['brow_z'] + 0.005 * (1 - bx * bx) - 0.002 * bx
        th = 0.0042 * (1 - 0.45 * np.clip(bx, 0, 1))
        t = (1 - ss(th - AA, th + AA, np.abs(z - bz))) * (1 - ss(0.92, 1.0, np.abs(bx)))
        col = mix(col, BROW, t)
    # eyes
    for sx in (-1, 1):
        ex = x - sx * g['eye_dx']; ez = z - g['eye_z']
        rx, rz = 0.0195, 0.0175
        e = np.hypot(ex / rx, ez / rz)
        aa = AA / rz
        col = mix(col, [0.36, 0.17, 0.10], 1 - ss(1.10 - aa, 1.10 + aa, np.hypot(ex / rx, (ez - 0.0022) / rz)))  # lash rim, heavier on top
        inside = 1 - ss(1 - aa, 1 + aa, e)
        col = mix(col, [0.98, 0.97, 0.96], inside)
        col = mix(col, [0.86, 0.87, 0.90], inside * ss(0.004, 0.017, ez) * 0.8)  # lid shadow on the white
        ix = ex + sx * 0.0015; iz = ez - 0.0030
        di = np.hypot(ix, iz)
        col = mix(col, IRIS_D, inside * (1 - ss(0.0146 - AA, 0.0146 + AA, di)))
        col = mix(col, IRIS, inside * (1 - ss(0.0128 - AA, 0.0128 + AA, di)))
        col = mix(col, IRIS_L, inside * (1 - ss(0.0, 0.010, np.hypot(ix, iz + 0.006))) * 0.7)
        col = mix(col, [0.06, 0.06, 0.09], inside * (1 - ss(0.0072 - AA, 0.0072 + AA, di)))
        col = mix(col, [1, 1, 1], inside * (1 - ss(0.0030 - AA, 0.0030 + AA, np.hypot(ix + 0.0045, iz - 0.0040))))
        col = mix(col, [1, 1, 1], inside * (1 - ss(0.0014 - AA, 0.0014 + AA, np.hypot(ix - 0.004, iz + 0.004))) * 0.8)
    # open smile: corners up, teeth along the top, tongue below
    u = x / g['mouth_hw']; mz = g['mouth_z']
    top = mz + 0.007 * u * u - 0.001
    bot = mz - g['mouth_drop'] * np.clip(1 - u * u, 0, 1) ** 0.8 + 0.007 * u * u - 0.001
    inm = (np.abs(u) < 1) & (z < top) & (z > bot)
    edge = np.minimum(top - z, z - bot)
    tm = inm * ss(0, AA * 1.5, edge)
    lip = (np.abs(u) < 1.04) & (z < top + 0.0035) & (z > bot - 0.005)
    col = mix(col, [0.80, 0.42, 0.40], lip * (1 - tm) * ss(1.04, 0.98, np.abs(u)))
    col = mix(col, [0.42, 0.10, 0.11], tm)
    col = mix(col, [0.88, 0.45, 0.47], tm * (1 - ss(0.007, 0.011, np.hypot(x / 1.6, z - (mz - g['mouth_drop'] - 0.003)))))
    teeth = tm * ss(0, AA * 2, (top - z)) * (1 - ss(0.0065, 0.0065 + AA * 2, top - z)) * (np.abs(u) < 0.90)
    col = mix(col, [0.99, 0.98, 0.96], teeth)
    return col
col = paint(x, z)
out = im.copy()
# FACE_HAIR_EDGE=1: inside the smoothed hair zone around the face everything becomes hair, so the hairline is the
# smooth zone contour and not the ragged edge of the projection
_hz2 = np.zeros(len(x), bool)
if os.environ.get('FACE_HAIR_EDGE'):
    _hz2 = front & ~sel & hairzone & (z > 1.0) & (z < 1.26) & (np.abs(x) < 0.135)
    _hl = old[front & hairlike & (np.abs(x) < 0.135) & (z > 1.0)]
    _hcol = np.median(_hl, 0); _l = old @ np.array([0.3, 0.6, 0.1]); _lr = np.median(_hl @ np.array([0.3, 0.6, 0.1]))
    _fix = _hz2 & ~hairlike
    t = TX[_fix]; out[t[:, 0], t[:, 1]] = np.clip(_hcol[None] * np.clip(_l[_fix] / _lr, 0.8, 1.15)[:, None], 0, 1)
    print('hair edge texels', int(_fix.sum()))
# old skin left around the edges of the face takes the new skin tone, keeping its shading
rest = front & ~sel & (z > 0.985) & (z < 1.21) & (np.abs(x) < float(os.environ.get('FACE_REST_X', '0.105'))) & ~hairlike & ~(_hz2 & hairzone) & (sat > 0.25) & (mx > 0.5)
lum = old @ np.array([0.3, 0.6, 0.1]); lref = np.median(lum[rest]) if rest.any() else 0.7
t = TX[rest]; out[t[:, 0], t[:, 1]] = np.clip(skin[None] * np.clip(lum[rest] / lref, 0.95, 1.03)[:, None], 0, 1)
_ch = front & ~sel & hairlike & (z < g['mouth_z'] - 0.02) & (z > 0.99) & (np.abs(x) < 0.06)  # stray hair-coloured spots on the chin
t = TX[_ch]; out[t[:, 0], t[:, 1]] = skin
t = TX[sel]; out[t[:, 0], t[:, 1]] = np.clip(np.nan_to_num(col[sel]), 0, 1)
Image.fromarray((out * 255).astype(np.uint8)).save(sys.argv[2])
_m = np.zeros(im.shape[:2], np.uint8); t = TX[front & (sel | rest)]; _m[t[:, 0], t[:, 1]] = 255; Image.fromarray(_m).save('/tmp/facesel.png')
print('face texels painted', int(sel.sum()), 'skin', skin.round(2))

# FACE_MASK=1: also paint the face in plain (x, z) space for a clean replacement surface (facemask.py builds it in rig.py).
# Alpha = the face region with a smooth edge: inside the hairline, never where hair lies in front.
if os.environ.get('FACE_MASK'):
    MW = 768; MX = (-0.13, 0.13); MZ = (0.97, 1.25)
    gx, gz = np.meshgrid(np.linspace(MX[0], MX[1], MW), np.linspace(MZ[1], MZ[0], MW))
    xx = gx.ravel() - g['cx']; zz = gz.ravel()
    c2 = paint(xx, zz).reshape(MW, MW, 3)
    hz = ndi.map_coordinates(_ratio, [((zz - 0.94) / 0.002), ((xx + 0.16) / 0.002)], order=1, mode='nearest') > 0.5
    inn = (xx / g['in_rx']) ** 2 + ((zz - g['in_c']) / g['in_rz']) ** 2 < 1
    ms = float(os.environ.get('FACE_MASK_SHRINK', '0.94'))
    outr = (xx / float(os.environ.get('FACE_MASK_RX', '0.082'))) ** 2 + ((zz - g['out_c']) / (g['out_rz'] * ms)) ** 2 < 1
    al = ndi.binary_fill_holes(ndi.binary_opening(((inn | ~hz) & outr).reshape(MW, MW), iterations=6)).astype(np.float32)
    al = ndi.gaussian_filter(al, 5)
    rgba = np.concatenate([c2, al[..., None]], 2)
    Image.fromarray((np.clip(np.nan_to_num(rgba), 0, 1) * 255).astype(np.uint8), 'RGBA').save('/tmp/facemask.png')
    print('face mask texture written')
