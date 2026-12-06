# Clean cartoon face as its own surface (exec'd from rig.py when FACE_MASK=1). The scan's face stays lumpy, layered and
# torn however it is smoothed (open mouths, steep cheeks), so a smooth grid is laid 2 mm in front of the blurred depth
# field and carries the painted face (/tmp/facemask.png from face.py, alpha-cut at the hairline); the scan's own face is
# pushed back behind it. Uses from rig.py: V, facev, _ysm, _w, body, src, EXTRA, np, bpy, os
_MX = (-0.13, 0.13); _MZ = (0.97, 1.25); _NX, _NZ = 52, 56
_NB = float(os.environ.get('FACE_NOSE_BUMP', '0.009')); _NCX = float(os.environ.get('FACE_CX', '0.004')); _NZ0 = float(os.environ.get('FACE_NOSE_Z', '1.078')) + 0.006
def _sm(a_, b_, v): t = min(1.0, max(0.0, (v - a_) / (b_ - a_))); return t * t * (3 - 2 * t)
_ORX = float(os.environ.get('FACE_MASK_RX', '0.082'))  # narrower than the face: at the temples the head curves away from a smooth sheet
_ORZ = float(os.environ.get('FACE_OUT_RZ', '0.112')) * 0.94; _OC = float(os.environ.get('FACE_OUT_C', '1.10'))
def _er_(x_, z_): return math.sqrt(((x_ - _NCX) / _ORX) ** 2 + ((z_ - _OC) / _ORZ) ** 2)
_ysm0 = _ysm
def _ysm(x_, z_):  # mirrored: a lock of hair or a fold on one side of the scan must not bulge the cartoon face
    a_ = _ysm0(x_, z_); b_ = _ysm0(2 * _NCX - x_, z_)
    if a_ is None or b_ is None: return a_ if b_ is None else b_
    return max(a_, b_)
_vid = {}; _MP = []; _MUV = []; _MF = []
for iz in range(_NZ + 1):
    for ix in range(_NX + 1):
        x_ = _MX[0] + (_MX[1] - _MX[0]) * ix / _NX; z_ = _MZ[0] + (_MZ[1] - _MZ[0]) * iz / _NZ
        y_ = _ysm(x_ + 0.004, z_)
        if y_ is None: continue
        y_ -= _NB * math.exp(-(((x_ - _NCX) / 0.013) ** 2 + ((z_ - _NZ0) / 0.015) ** 2))  # soft button nose
        _t = _sm(0.70, 1.0, _er_(x_ + 0.004, z_))  # toward the rim the mask sinks under the scan's skin: no ledge
        _vid[(ix, iz)] = len(_MP); _MP.append((x_ + 0.004, y_ - 0.002 * (1 - _t) + 0.004 * _t, z_)); _MUV.append((ix / _NX, iz / _NZ))
for iz in range(_NZ):
    for ix in range(_NX):
        k = [(ix, iz), (ix + 1, iz), (ix + 1, iz + 1), (ix, iz + 1)]
        if all(q in _vid for q in k): _MF.append(tuple(_vid[q] for q in k))
_mme = bpy.data.meshes.new('FaceMask'); _mme.from_pydata(_MP, [], _MF); _mme.update()
_muv = _mme.uv_layers.new(name='UVMap')
for l in _mme.loops: _muv.data[l.index].uv = _MUV[l.vertex_index]
for p in _mme.polygons: p.use_smooth = True
if len(_mme.polygons) and _mme.polygons[0].normal.y > 0: _mme.flip_normals()
_mi = bpy.data.images.load('/tmp/facemask.png'); _mi.pack()
_mm = bpy.data.materials.new('FaceMask'); _mm.use_nodes = True
_mb = _mm.node_tree.nodes['Principled BSDF']; _mt = _mm.node_tree.nodes.new('ShaderNodeTexImage'); _mt.image = _mi
_mm.node_tree.links.new(_mt.outputs['Color'], _mb.inputs['Base Color']); _mm.node_tree.links.new(_mt.outputs['Alpha'], _mb.inputs['Alpha'])
_mb.inputs['Roughness'].default_value = 1.0
try: _mm.blend_method = 'CLIP'; _mm.alpha_threshold = 0.5
except Exception: pass
_mme.materials.append(_mm)
facemask = bpy.data.objects.new('FaceMask', _mme); bpy.context.collection.objects.link(facemask)
facemask.vertex_groups.new(name='Head').add(list(range(len(_MP))), 1.0, 'REPLACE')
facemask.parent = src; facemask.matrix_parent_inverse = src.matrix_world.inverted()
_fa = facemask.modifiers.new('Armature', 'ARMATURE'); _fa.object = src
EXTRA.append(facemask)
# the scan's own face goes behind the mask
_push = float(os.environ.get('FACE_PUSH', '0.005'))
for i in np.where(facev)[0]: body.data.vertices[int(i)].co.y += _push * float(_w[i]) * (1 - _sm(0.55, 0.85, _er_(V[i, 0], V[i, 2])))
# nothing that is not hair may stand in front of the mask: scans leave folds and flaps of skin beside the eyes
_ncl = 0
_BZ = float(os.environ.get('FACE_BROW_Z', '1.156')) + 0.025  # below the brows even 'hair' in front of the face is a scan fold
for i in np.where((~hair | (V[:, 2] < _BZ)) & (np.abs(V[:, 0]) < 0.14) & (V[:, 2] > _MZ[0]) & (V[:, 2] < _MZ[1]) & (V[:, 1] < _hc[1]))[0]:
    e_ = _er_(V[i, 0], V[i, 2])
    if e_ > 1.3: continue
    ys_ = _ysm(V[i, 0], V[i, 2])
    if ys_ is None: continue
    lim = ys_ + 0.004 * (1 - _sm(0.70, 1.0, e_)) - 0.03 * _sm(1.0, 1.3, e_)
    co = body.data.vertices[int(i)].co
    if co.y < lim: co.y = lim; _ncl += 1
print('scan verts pulled behind the face mask', _ncl, flush=True)
body.data.update()
print('face mask verts', len(_MP), 'faces', len(_MF), flush=True)
