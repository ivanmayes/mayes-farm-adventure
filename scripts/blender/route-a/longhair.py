# Long loose hair as its own mesh (exec'd from rig.py when LONGHAIR=1). The scan only keeps hair that is in the
# concept's front view, and hair draped on T-posed arms fuses to them, so the long hair is built here instead:
# two layers of wavy, tapering locks that follow the back of the head and the back, skinned to Head and the spine.
# Uses from rig.py: V, H, ZC, src, body, _z2, _z3, np, math, bpy, os, Vector
_LH = dict(n=11, z_top=1.165 * H / 1.3, z_bot=float(os.environ.get('LH_BOT', '0.60')) * H / 1.3, half=float(os.environ.get('LH_HALF', '0.118')),
           rings=30, sides=8, w=0.021, d=0.013)
# back surface y(x, z): farthest-back scan point near each cell, then smoothed
_gx = np.linspace(-0.2, 0.2, 41); _gz = np.linspace(0.5 * H / 1.3, 1.3 * H / 1.3, 81)
_by = np.full((81, 41), np.nan)
_ix = np.clip(np.round((V[:, 0] + 0.2) / 0.01).astype(int), 0, 40); _iz = np.clip(np.round((V[:, 2] - _gz[0]) / (_gz[1] - _gz[0])).astype(int), 0, 80)
_ok = (np.abs(V[:, 0]) < 0.2) & (V[:, 2] > _gz[0])
for i in np.where(_ok)[0]:
    c = _by[_iz[i], _ix[i]]
    if not (c >= V[i, 1]): _by[_iz[i], _ix[i]] = V[i, 1]
for _ in range(60):  # fill holes from neighbours, then blur
    nanm = np.isnan(_by)
    if not nanm.any(): break
    pad = np.pad(_by, 1, constant_values=np.nan)
    st = np.stack([pad[1:-1, :-2], pad[1:-1, 2:], pad[:-2, 1:-1], pad[2:, 1:-1]])
    with np.errstate(all='ignore'): m_ = np.nanmean(st, 0)
    _by[nanm] = m_[nanm]
_by = np.nan_to_num(_by, nan=0.1)
_raw = _by.copy()
pad = np.pad(_raw, 1, mode='edge')
_raw = np.max(np.stack([pad[1:-1, 1:-1], pad[1:-1, :-2], pad[1:-1, 2:], pad[:-2, 1:-1], pad[2:, 1:-1]]), 0)
for _ in range(6):
    pad = np.pad(_by, 1, mode='edge'); _by = (pad[1:-1, 1:-1] * 2 + pad[1:-1, :-2] + pad[1:-1, 2:] + pad[:-2, 1:-1] + pad[2:, 1:-1]) / 6
_by = np.maximum(_by, _raw)  # never dip inside the shirt or the head
def _back(x, z):
    fx = np.clip((x + 0.2) / 0.01, 0, 39.999); fz = np.clip((z - _gz[0]) / (_gz[1] - _gz[0]), 0, 79.999)
    i0, j0 = int(fz), int(fx); a, b = fz - i0, fx - j0
    return (_by[i0, j0] * (1 - a) * (1 - b) + _by[i0, j0 + 1] * (1 - a) * b + _by[i0 + 1, j0] * a * (1 - b) + _by[i0 + 1, j0 + 1] * a * b)
_rng = np.random.default_rng(11); _WV = float(os.environ.get('LH_WAVE', '1'))
_P = []; _F = []; _UV = []
def _lock(x_bot, x_top, length_k, off, phase, wscale, ucol):
    base = len(_P)
    R, S = _LH['rings'], _LH['sides']
    zb = _LH['z_top'] - (_LH['z_top'] - _LH['z_bot']) * length_k
    cen = []
    for r in range(R + 1):
        s = r / R
        z = _LH['z_top'] + (zb - _LH['z_top']) * s
        x = x_top + (x_bot - x_top) * (s ** 0.8) + 0.011 * _WV * math.sin(2 * math.pi * 3.2 * s + phase) * min(1, s * 3)
        y = _back(x, z) + off * min(1.0, 0.15 + s * 5) - 0.012 * max(0.0, 1 - s * 8) + 0.006 * _WV * math.sin(2 * math.pi * 3.2 * s + phase + 1.6) * min(1, s * 3)
        cen.append((x, y, z))
    for r in range(R + 1):
        s = r / R
        taper = (0.55 + 0.45 * min(1, s * 5)) * (1 - 0.75 * max(0, (s - 0.8) / 0.2) ** 1.5)
        w = _LH['w'] * wscale * taper; d = _LH['d'] * wscale * taper
        x, y, z = cen[r]
        for k in range(S):
            a = 2 * math.pi * k / S
            _P.append((x + w * math.cos(a), y + d * math.sin(a), z))
            _UV.append(((ucol + 0.06 * k / S) % 1.0, 1 - s))
    for r in range(R):
        for k in range(S):
            a0 = base + r * S + k; a1 = base + r * S + (k + 1) % S
            _F.append((a0, a1, a1 + S, a0 + S))
    tip = len(_P); _P.append((cen[-1][0], cen[-1][1], cen[-1][2] - 0.008)); _UV.append((ucol, 0.0))
    for k in range(S): _F.append((base + R * S + (k + 1) % S, base + R * S + k, tip))
n = _LH['n']
# backing layer: wide flat locks close to the back so no shirt shows between the round ones
_w0, _d0 = _LH['w'], _LH['d']
_LH['w'], _LH['d'] = 0.036, 0.007
for i in range(8):
    f = (i + 0.5) / 8 * 2 - 1
    _lock(f * _LH['half'] * 0.92, f * 0.066, 0.9 * (1 - 0.10 * abs(f) ** 2) * (0.94 + 0.06 * _rng.random()), 0.005, _rng.uniform(0, 6.28), 1.0, _rng.random())
_LH['w'], _LH['d'] = _w0 * 1.15, _d0
for layer, (cnt, off, lk0) in enumerate(((n, 0.012, 1.0), (n - 1, 0.024, 0.93))):
    for i in range(cnt):
        f = (i + 0.5) / cnt * 2 - 1
        xb = f * _LH['half']; xt = f * 0.072
        _lock(xb, xt, lk0 * (0.9 + 0.1 * _rng.random()) * (1 - 0.10 * abs(f) ** 2), off, _rng.uniform(0, 6.28), 1.0 + 0.25 * _rng.random(), _rng.random())
_me = bpy.data.meshes.new('LongHair'); _me.from_pydata(_P, [], _F); _me.update()
_uvl = _me.uv_layers.new(name='UVMap')
for l in _me.loops: _uvl.data[l.index].uv = _UV[l.vertex_index]
for p in _me.polygons: p.use_smooth = True
# strand texture: hair colour sampled from the scan's own hair, streaked along the lock
_hairv = hair & (V[:, 2] > ZC + 0.05)
_hc_ = px[_hairv].mean(0) if _hairv.sum() > 50 else np.array([0.68, 0.32, 0.11])
if os.environ.get('HAIR_TINT'): _hc_ = np.array([float(v) for v in os.environ['HAIR_TINT'].split(',')])
TW, TH = 256, 256
_u = _rng.random(TW); 
for _ in range(3): _u = (_u + np.roll(_u, 1) + np.roll(_u, -1)) / 3
_u = (_u - _u.min()) / (np.ptp(_u) + 1e-6)
_v = np.linspace(0, 1, TH)[:, None]  # 0 = tip, 1 = root
shade = (0.78 + 0.42 * _u[None, :]) * (0.80 + 0.28 * (1 - _v)) * (1 + 0.06 * np.sin(_v * 40 + _u[None, :] * 9))
_tex = np.clip(_hc_[None, None, :] * shade[:, :, None] * 1.05, 0, 1)
_im = bpy.data.images.new('LongHairTex', TW, TH, alpha=False)
_im.pixels = np.concatenate([_tex, np.ones((TH, TW, 1))], 2).astype(np.float32).ravel(); _im.pack()
_mat = bpy.data.materials.new('LongHair'); _mat.use_nodes = True
_bsdf = _mat.node_tree.nodes['Principled BSDF']; _tn = _mat.node_tree.nodes.new('ShaderNodeTexImage'); _tn.image = _im
_mat.node_tree.links.new(_tn.outputs['Color'], _bsdf.inputs['Base Color']); _bsdf.inputs['Roughness'].default_value = 1.0
_me.materials.append(_mat)
longhair = bpy.data.objects.new('LongHair', _me); bpy.context.collection.objects.link(longhair)
def _s2(a_, b_, x): t = min(1.0, max(0.0, (x - a_) / (b_ - a_))); return t * t * (3 - 2 * t)
_g = {nm: longhair.vertex_groups.new(name=nm) for nm in ('Head', 'spine_03', 'spine_02')}
for i, p in enumerate(_P):
    z = p[2]; th = _s2(ZC - 0.10, ZC + 0.02, z); t3 = _s2(_z2, _z3, z)
    for nm, w in (('Head', th), ('spine_03', (1 - th) * t3), ('spine_02', (1 - th) * (1 - t3))):
        if w > 1e-4: _g[nm].add([i], w, 'REPLACE')
longhair.parent = src; longhair.matrix_parent_inverse = src.matrix_world.inverted()
_am = longhair.modifiers.new('Armature', 'ARMATURE'); _am.object = src
EXTRA.append(longhair)
print('long hair locks', n * 2 - 1, 'verts', len(_P), 'colour', np.round(_hc_, 2), flush=True)
