# Long loose hair for a kid (exec'd from kid.py when the config has long_hair). Wavy tapering locks that start on the
# back of the head and hang down the back, skinned to Head and the spine. Uses: body, ual, joint, CFG, EXTRA, np, math, bpy.
_V = np.array([v.co[:] for v in body.data.vertices], dtype=np.float64)
_LH = CFG['long_hair']
_top = _V[:, 2].max(); _hz = joint['Head'][0].z
_ztop = _hz + float(_LH.get('top', 0.62)) * (_top - _hz)
_zbot = float(_LH.get('bottom', 0.56))
_headv = _V[_V[:, 2] > _hz + 0.1 * (_top - _hz)]
_hw = np.abs(_headv[:, 0]).max()
_half_top = float(_LH.get('half_top', 0.5)) * _hw; _half_bot = float(_LH.get('half_bot', 0.6)) * _hw
_wave = float(_LH.get('wave', 1.0))
_X0, _NX, _DX = -0.3, 61, 0.01
_gz = np.linspace(_zbot - 0.05, _top + 0.02, 100)
_by = np.full((100, _NX), np.nan)
_ix = np.clip(np.round((_V[:, 0] - _X0) / _DX).astype(int), 0, _NX - 1)
_iz = np.clip(np.round((_V[:, 2] - _gz[0]) / (_gz[1] - _gz[0])).astype(int), 0, 99)
for i in np.where((np.abs(_V[:, 0]) < 0.3) & (_V[:, 2] > _gz[0]))[0]:
    c = _by[_iz[i], _ix[i]]
    if not (c >= _V[i, 1]):
        _by[_iz[i], _ix[i]] = _V[i, 1]
for _ in range(80):
    nanm = np.isnan(_by)
    if not nanm.any():
        break
    pad = np.pad(_by, 1, constant_values=np.nan)
    st = np.stack([pad[1:-1, :-2], pad[1:-1, 2:], pad[:-2, 1:-1], pad[2:, 1:-1]])
    with np.errstate(all='ignore'):
        m_ = np.nanmean(st, 0)
    _by[nanm] = m_[nanm]
_by = np.nan_to_num(_by, nan=0.0)
_raw = _by.copy()
for _ in range(2):
    pad = np.pad(_raw, 1, mode='edge')
    _raw = np.max(np.stack([pad[1:-1, 1:-1], pad[1:-1, :-2], pad[1:-1, 2:], pad[:-2, 1:-1], pad[2:, 1:-1]]), 0)
for _ in range(4):
    pad = np.pad(_by, 1, mode='edge')
    _by = (pad[1:-1, 1:-1] * 2 + pad[1:-1, :-2] + pad[1:-1, 2:] + pad[:-2, 1:-1] + pad[2:, 1:-1]) / 6
_by = np.maximum(_by, _raw)


def _back(x, z):
    fx = np.clip((x - _X0) / _DX, 0, _NX - 1.001); fz = np.clip((z - _gz[0]) / (_gz[1] - _gz[0]), 0, 98.999)
    i0, j0 = int(fz), int(fx); a, b = fz - i0, fx - j0
    return _by[i0, j0] * (1 - a) * (1 - b) + _by[i0, j0 + 1] * (1 - a) * b + _by[i0 + 1, j0] * a * (1 - b) + _by[i0 + 1, j0 + 1] * a * b


_rng = np.random.default_rng(11)
_P = []; _F = []; _UV = []
_R, _S = 30, 8
_SLOPE = float(_LH.get('slope', 0.35))  # hair hangs: it may come in toward the back only this fast


def _lock(x_bot, x_top, length_k, off, phase, w, d, ucol):
    base = len(_P)
    zb = _ztop - (_ztop - _zbot) * length_k
    cen = []
    yprev = None; zprev = None
    for r in range(_R + 1):
        s = r / _R
        z = _ztop + (zb - _ztop) * s
        x = x_top + (x_bot - x_top) * (s ** 0.8) + 0.012 * _wave * math.sin(2 * math.pi * 3.0 * s + phase) * min(1, s * 3)
        y = _back(x, z) + off * min(1.0, 0.15 + s * 5) - 0.012 * max(0.0, 1 - s * 8)
        if yprev is not None:
            y = max(y, yprev - _SLOPE * (zprev - z))
        yprev, zprev = y, z
        cen.append((x, y + 0.006 * _wave * math.sin(2 * math.pi * 3.0 * s + phase + 1.6) * min(1, s * 3), z))
    for r in range(_R + 1):
        s = r / _R
        taper = (0.55 + 0.45 * min(1, s * 5)) * (1 - 0.75 * max(0, (s - 0.8) / 0.2) ** 1.5)
        x, y, z = cen[r]
        for k in range(_S):
            a = 2 * math.pi * k / _S
            _P.append((x + w * taper * math.cos(a), y + d * taper * math.sin(a), z))
            _UV.append(((ucol + 0.06 * k / _S) % 1.0, 1 - s))
    for r in range(_R):
        for k in range(_S):
            a0 = base + r * _S + k; a1 = base + r * _S + (k + 1) % _S
            _F.append((a0, a1, a1 + _S, a0 + _S))
    tip = len(_P); _P.append((cen[-1][0], cen[-1][1], cen[-1][2] - 0.008)); _UV.append((ucol, 0.0))
    for k in range(_S):
        _F.append((base + _R * _S + (k + 1) % _S, base + _R * _S + k, tip))


_n = int(_LH.get('locks', 9)); _k = float(_LH.get('thick', 1.35))
for i in range(8):
    f = (i + 0.5) / 8 * 2 - 1
    _lock(f * _half_bot * 0.92, f * _half_top * 0.92, 0.9 * (1 - 0.10 * abs(f) ** 2) * (0.94 + 0.06 * _rng.random()), 0.005, _rng.uniform(0, 6.28), 0.036 * _k, 0.008 * _k, _rng.random())
for cnt, off, lk0 in ((_n, 0.010, 1.0), (_n - 1, 0.020, 0.93)):
    for i in range(cnt):
        f = (i + 0.5) / cnt * 2 - 1
        ws = 1.0 + 0.25 * _rng.random()
        _lock(f * _half_bot, f * _half_top, lk0 * (0.9 + 0.1 * _rng.random()) * (1 - 0.10 * abs(f) ** 2), off, _rng.uniform(0, 6.28), 0.024 * _k * ws, 0.014 * _k * ws, _rng.random())
_me = bpy.data.meshes.new('LongHair'); _me.from_pydata(_P, [], _F); _me.update()
_uvl = _me.uv_layers.new(name='UVMap')
for l in _me.loops:
    _uvl.data[l.index].uv = _UV[l.vertex_index]
for p in _me.polygons:
    p.use_smooth = True
_hc = np.array(col(CFG['hair']))
TW = TH = 128
_u = _rng.random(TW)
for _ in range(3):
    _u = (_u + np.roll(_u, 1) + np.roll(_u, -1)) / 3
_u = (_u - _u.min()) / (np.ptp(_u) + 1e-6)
_v = np.linspace(0, 1, TH)[:, None]
_shade = (0.80 + 0.34 * _u[None, :]) * (0.82 + 0.24 * (1 - _v))
_tex = np.clip(_hc[None, None, :] * _shade[:, :, None], 0, 1)
_im = bpy.data.images.new('LongHairTex', TW, TH, alpha=False)
_im.pixels = np.concatenate([_tex, np.ones((TH, TW, 1))], 2).astype(np.float32).ravel(); _im.pack()
_mat = bpy.data.materials.new('LongHair'); _mat.use_nodes = True
_b = _mat.node_tree.nodes['Principled BSDF']; _tn = _mat.node_tree.nodes.new('ShaderNodeTexImage'); _tn.image = _im
_mat.node_tree.links.new(_tn.outputs['Color'], _b.inputs['Base Color']); _b.inputs['Roughness'].default_value = 0.9
_me.materials.append(_mat)
longhair = bpy.data.objects.new('LongHair', _me); bpy.context.collection.objects.link(longhair)


def _s2(a_, b_, x):
    t = min(1.0, max(0.0, (x - a_) / (b_ - a_)))
    return t * t * (3 - 2 * t)


_g = {nm: longhair.vertex_groups.new(name=nm) for nm in ('Head', 'spine_03', 'spine_02')}
_z3 = joint['spine_03'][0].z; _z2 = joint['spine_02'][0].z
for i, p in enumerate(_P):
    z = p[2]; th = _s2(_hz - 0.10, _hz + 0.03, z); t3 = _s2(_z2, _z3, z)
    for nm, w in (('Head', th), ('spine_03', (1 - th) * t3), ('spine_02', (1 - th) * (1 - t3))):
        if w > 1e-4:
            _g[nm].add([i], w, 'REPLACE')
longhair.parent = ual; longhair.matrix_parent_inverse = ual.matrix_world.inverted()
_am = longhair.modifiers.new('Armature', 'ARMATURE'); _am.object = ual
EXTRA.append(longhair)
print('long hair verts', len(_P), 'head half width', round(_hw, 3), 'z', round(_ztop, 3), round(_zbot, 3), flush=True)
