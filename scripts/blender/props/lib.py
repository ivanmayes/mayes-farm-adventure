"""Shared helpers for the headless Blender prop builders (fish.py, drone.py, ...).

Everything is built in glTF axes (x right, y up, z towards the viewer / the model's nose)
through P(), which maps them onto Blender's z-up axes so the exported GLB comes out the
same way round. Colours are vertex colours (one "Col" attribute) multiplied into a
Principled BSDF, so the GLBs need no textures.

Run builders with the bpy wheel: `pip install bpy==5.3.0` (Python 3.13), then
`python scripts/blender/props/fish.py public/models/props/fish.glb [preview.png]`.
"""
import bpy  # must load before bmesh
import math
import bpy
import bmesh
from mathutils import Vector, Matrix


def P(x, y, z):
    """glTF (x, y-up, z-forward) -> Blender (x, -z, y)."""
    return Vector((x, -z, y))


def reset(name='props'):
    """Headless: start from an empty file. Inside a running Blender (the Blender MCP), build
    into a fresh scene of its own instead, so the open file is left alone."""
    _mats.clear()
    if bpy.app.background:
        bpy.ops.wm.read_factory_settings(use_empty=True)
        return
    old = bpy.data.scenes.get(name)
    if old:
        for o in list(old.objects):
            bpy.data.objects.remove(o, do_unlink=True)
        bpy.data.scenes.remove(old)
    scn = bpy.data.scenes.new(name)
    bpy.context.window.scene = scn


def lerp(a, b, t):
    return a + (b - a) * t


def mix(c1, c2, t):
    t = max(0.0, min(1.0, t))
    return tuple(lerp(a, b, t) for a, b in zip(c1, c2))


def smoothstep(a, b, x):
    t = max(0.0, min(1.0, (x - a) / (b - a))) if b != a else float(x >= a)
    return t * t * (3 - 2 * t)


def hexc(h):
    h = h.lstrip('#')
    srgb = [int(h[i:i + 2], 16) / 255 for i in (0, 2, 4)]
    # vertex colours are stored linear in glTF
    return tuple(((c + 0.055) / 1.055) ** 2.4 if c > 0.04045 else c / 12.92 for c in srgb)


def hash3(x, y, z):
    s = math.sin(x * 127.1 + y * 311.7 + z * 74.7) * 43758.5453
    return s - math.floor(s)


def vnoise(x, y, z):
    """Smooth value noise in 0..1."""
    xi, yi, zi = math.floor(x), math.floor(y), math.floor(z)
    xf, yf, zf = x - xi, y - yi, z - zi
    u, v, w = xf * xf * (3 - 2 * xf), yf * yf * (3 - 2 * yf), zf * zf * (3 - 2 * zf)
    def h(a, b, c):
        return hash3(xi + a, yi + b, zi + c)
    x00 = lerp(h(0, 0, 0), h(1, 0, 0), u); x10 = lerp(h(0, 1, 0), h(1, 1, 0), u)
    x01 = lerp(h(0, 0, 1), h(1, 0, 1), u); x11 = lerp(h(0, 1, 1), h(1, 1, 1), u)
    return lerp(lerp(x00, x10, v), lerp(x01, x11, v), w)


def fbm(x, y, z, octaves=3):
    a, f, s, n = 0.5, 1.0, 0.0, 0.0
    for _ in range(octaves):
        s += a * vnoise(x * f, y * f, z * f); n += a
        a *= 0.5; f *= 2.03
    return s / n


_mats = {}


def material(name, rough=0.5, metal=0.0, emissive=None, strength=1.0, alpha=None, base=None):
    """A Principled material whose base colour is the 'Col' vertex colour (times `base`)."""
    key = (name, rough, metal, emissive, strength, alpha, base)
    if key in _mats:
        try:
            _mats[key].name  # still alive? (reset() in a running Blender removes old data)
            return _mats[key]
        except ReferenceError:
            del _mats[key]
    m = bpy.data.materials.new(name)
    m.use_nodes = True
    nt = m.node_tree
    bsdf = nt.nodes['Principled BSDF']
    attr = nt.nodes.new('ShaderNodeVertexColor')
    attr.layer_name = 'Col'
    if base:
        mul = nt.nodes.new('ShaderNodeMix'); mul.data_type = 'RGBA'; mul.blend_type = 'MULTIPLY'
        mul.inputs['Factor'].default_value = 1.0
        mul.inputs[6].default_value = (*base, 1)
        nt.links.new(attr.outputs['Color'], mul.inputs[7])
        nt.links.new(mul.outputs[2], bsdf.inputs['Base Color'])
    else:
        nt.links.new(attr.outputs['Color'], bsdf.inputs['Base Color'])
    bsdf.inputs['Roughness'].default_value = rough
    bsdf.inputs['Metallic'].default_value = metal
    if emissive:
        bsdf.inputs['Emission Color'].default_value = (*emissive, 1)
        bsdf.inputs['Emission Strength'].default_value = strength
    if alpha is not None:
        bsdf.inputs['Alpha'].default_value = alpha
        m.blend_method = 'BLEND' if hasattr(m, 'blend_method') else None
    _mats[key] = m
    return m


def new_obj(name, bm, mat=None, smooth=True, parent=None):
    me = bpy.data.meshes.new(name)
    bm.to_mesh(me)
    bm.free()
    o = bpy.data.objects.new(name, me)
    bpy.context.scene.collection.objects.link(o)
    if mat:
        me.materials.append(mat)
    for p in me.polygons:
        p.use_smooth = smooth
    if parent:
        o.parent = parent
    return o


def empty(name, parent=None, at=(0, 0, 0)):
    o = bpy.data.objects.new(name, None)
    bpy.context.scene.collection.objects.link(o)
    o.location = P(*at)
    if parent:
        o.parent = parent
    return o


def paint(obj, fn):
    """Vertex colours per corner from fn(glTF position, glTF normal) -> rgb (linear)."""
    me = obj.data
    if 'Col' not in me.color_attributes:
        me.color_attributes.new('Col', 'FLOAT_COLOR', 'CORNER')
    col = me.color_attributes['Col']
    mw = obj.matrix_world
    cache = {}
    for poly in me.polygons:
        for li in poly.loop_indices:
            vi = me.loops[li].vertex_index
            if vi not in cache:
                v = mw @ me.vertices[vi].co
                n = (mw.to_3x3() @ me.vertices[vi].normal).normalized()
                cache[vi] = fn(Vector((v.x, v.z, -v.y)), Vector((n.x, n.z, -n.y)))
            c = cache[vi]
            col.data[li].color = (c[0], c[1], c[2], 1.0)


def apply_mods(obj):
    bpy.context.view_layer.objects.active = obj
    for o in bpy.context.selected_objects:
        o.select_set(False)
    obj.select_set(True)
    for m in list(obj.modifiers):
        bpy.ops.object.modifier_apply(modifier=m.name)


def subsurf(obj, levels=1):
    m = obj.modifiers.new('sub', 'SUBSURF')
    m.levels = levels
    m.render_levels = levels
    apply_mods(obj)


def solidify(obj, t, offset=0.0):
    m = obj.modifiers.new('sol', 'SOLIDIFY')
    m.thickness = t
    m.offset = offset
    apply_mods(obj)


def loft(rings, cap_start=True, cap_end=True):
    """bmesh from a list of rings (each a list of glTF points, same count), quads between rings."""
    bm = bmesh.new()
    vs = [[bm.verts.new(P(*p)) for p in ring] for ring in rings]
    n = len(rings[0])
    for a, b in zip(vs, vs[1:]):
        for i in range(n):
            j = (i + 1) % n
            bm.faces.new((a[i], a[j], b[j], b[i]))
    if cap_start:
        c = bm.verts.new(sum((v.co for v in vs[0]), Vector()) / n)
        for i in range(n):
            bm.faces.new((vs[0][(i + 1) % n], vs[0][i], c))
    if cap_end:
        c = bm.verts.new(sum((v.co for v in vs[-1]), Vector()) / n)
        for i in range(n):
            bm.faces.new((vs[-1][i], vs[-1][(i + 1) % n], c))
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    return bm


def sheet(fn, nu, nv, two_sided=True):
    """A grid surface: fn(u, v) -> glTF point, u, v in 0..1."""
    bm = bmesh.new()
    grid = [[bm.verts.new(P(*fn(i / nu, j / nv))) for j in range(nv + 1)] for i in range(nu + 1)]
    for i in range(nu):
        for j in range(nv):
            bm.faces.new((grid[i][j], grid[i + 1][j], grid[i + 1][j + 1], grid[i][j + 1]))
    return bm


def uv_sphere(center, r, segs=16, rings=10, scale=(1, 1, 1)):
    bm = bmesh.new()
    bmesh.ops.create_uvsphere(bm, u_segments=segs, v_segments=rings, radius=1)
    sx, sy, sz = scale
    for v in bm.verts:
        g = Vector((v.co.x * sx * r, v.co.z * sy * r, -v.co.y * sz * r))  # sphere in glTF axes
        v.co = P(center[0] + g.x, center[1] + g.y, center[2] + g.z)
    return bm


def cylinder(p0, p1, r0, r1=None, segs=12, caps=True):
    """A tube from glTF point p0 to p1."""
    r1 = r0 if r1 is None else r1
    a, b = Vector(p0), Vector(p1)
    d = (b - a).normalized()
    up = Vector((0, 1, 0)) if abs(d.y) < 0.9 else Vector((1, 0, 0))
    u = d.cross(up).normalized(); w = d.cross(u).normalized()
    rings = []
    for t, r in ((0, r0), (1, r1)):
        c = a.lerp(b, t)
        rings.append([tuple(c + (u * math.cos(k * 2 * math.pi / segs) + w * math.sin(k * 2 * math.pi / segs)) * r) for k in range(segs)])
    return loft(rings, caps, caps)


def join(objs, name):
    for o in bpy.context.selected_objects:
        o.select_set(False)
    for o in objs:
        o.select_set(True)
    bpy.context.view_layer.objects.active = objs[0]
    bpy.ops.object.join()
    objs[0].name = name
    objs[0].data.name = name
    return objs[0]


def tri_count(obj):
    return sum(len(p.vertices) - 2 for p in obj.data.polygons)


def export(path, roots=None):
    import addon_utils
    addon_utils.enable('io_scene_gltf2', default_set=True)
    for o in bpy.context.selected_objects:
        o.select_set(False)
    kw = dict(filepath=path, export_format='GLB', export_yup=True, export_apply=True,
              export_extras=True, export_cameras=False, export_lights=False, use_active_scene=True)
    try:
        bpy.ops.export_scene.gltf(**kw, export_vertex_color='ACTIVE', export_all_vertex_colors=False)
    except TypeError:
        bpy.ops.export_scene.gltf(**kw)


def preview(path, roots, cols=4, size=420, cam_dir=(0.9, 0.55, 1.0), fit=0.62, samples=48, bg=(0.82, 0.86, 0.9)):
    """Cycles turnaround sheet: each root rendered alone, tiled into one PNG (glTF axes for cam_dir)."""
    import numpy as np
    scn = bpy.context.scene
    scn.render.engine = 'CYCLES'
    scn.cycles.samples = samples
    scn.cycles.device = 'CPU'
    scn.render.resolution_x = scn.render.resolution_y = size
    scn.render.film_transparent = False
    world = bpy.data.worlds.new('w'); scn.world = world
    world.use_nodes = True
    world.node_tree.nodes['Background'].inputs[0].default_value = (*bg, 1)
    world.node_tree.nodes['Background'].inputs[1].default_value = 0.9
    sun = bpy.data.objects.new('sun', bpy.data.lights.new('sun', 'SUN'))
    sun.data.energy = 3.2
    sun.data.angle = 0.2
    sun.rotation_euler = (math.radians(40), math.radians(10), math.radians(30))
    scn.collection.objects.link(sun)
    cam = bpy.data.objects.new('cam', bpy.data.cameras.new('cam'))
    cam.data.lens = 50
    cam.data.clip_start = 0.002  # small props (darts, slingshots) sit closer than the default 0.1 m
    scn.collection.objects.link(cam)
    scn.camera = cam
    tiles = []
    for r in roots:
        for o in roots:
            for c in [o] + list(o.children_recursive):
                c.hide_render = o is not r
        pts = [c.matrix_world @ Vector(b) for c in [r] + list(r.children_recursive) if c.type == 'MESH' for b in c.bound_box]
        lo = Vector((min(p.x for p in pts), min(p.y for p in pts), min(p.z for p in pts)))
        hi = Vector((max(p.x for p in pts), max(p.y for p in pts), max(p.z for p in pts)))
        ctr = (lo + hi) / 2
        rad = (hi - lo).length / 2
        d = P(*cam_dir).normalized()
        cam.location = ctr + d * rad / math.tan(math.radians(18)) * fit
        cam.rotation_euler = (-d).to_track_quat('-Z', 'Y').to_euler()
        scn.render.filepath = f'/tmp/_tile_{len(tiles)}.png'
        bpy.ops.render.render(write_still=True)
        img = bpy.data.images.load(scn.render.filepath)
        px = np.array(img.pixels[:]).reshape(size, size, 4)
        tiles.append(px)
    rows = math.ceil(len(tiles) / cols)
    sheet_px = np.ones((rows * size, cols * size, 4))
    for i, t in enumerate(tiles):
        rr, cc = divmod(i, cols)
        y0 = (rows - 1 - rr) * size
        sheet_px[y0:y0 + size, cc * size:(cc + 1) * size] = t
    out = bpy.data.images.new('sheet', cols * size, rows * size, alpha=True)
    out.pixels = sheet_px.ravel().tolist()
    out.filepath_raw = path
    out.file_format = 'PNG'
    out.save()
    for o in roots:
        for c in [o] + list(o.children_recursive):
            c.hide_render = False
    bpy.data.objects.remove(cam); bpy.data.objects.remove(sun)
