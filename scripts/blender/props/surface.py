"""Tileable surface textures for the Blender props: paint with orange peel and fine scratches,
rubber grain, vinyl seats, brushed and pitted metal, stippled plastic, wood grain, hay fibre.

Each surface is three 512 px images that repeat (made periodic with FFT-filtered noise):
  detail  greyscale albedo (multiplied by the vertex colours, which still carry the colour)
  normal  tangent-space normal map from the surface's height field
  orm     glTF occlusion/roughness/metal: G = roughness, B = metalness

texture_all(objs) gives every mesh box-projected UVs (in metres, at the surface's scale) and swaps
its material for a textured one, chosen from the material's name (<anything>_<finish>, tyre,
rim_*). Glass and lamps are left as they are.
"""
import math
import numpy as np
import bpy
from mathutils import Vector

N = 512
_rng = np.random.default_rng(7)
_cache = {}


def _noise(scale, aniso=(1.0, 1.0), seed=None):
    """Periodic band-limited noise: white noise low-passed in Fourier space. scale = feature size in px."""
    rng = np.random.default_rng(seed) if seed is not None else _rng
    w = rng.standard_normal((N, N))
    fy = np.fft.fftfreq(N)[:, None] * aniso[1]
    fx = np.fft.fftfreq(N)[None, :] * aniso[0]
    f = np.sqrt(fx * fx + fy * fy)
    filt = np.exp(-(f * scale) ** 2 * 4.0)
    out = np.real(np.fft.ifft2(np.fft.fft2(w) * filt))
    out -= out.min()
    return out / max(out.max(), 1e-9)


def _scratches(count, length, seed):
    """Thin random straight scratches, wrapping round the tile."""
    rng = np.random.default_rng(seed)
    img = np.zeros((N, N))
    for _ in range(count):
        x, y = rng.uniform(0, N, 2)
        a = rng.uniform(0, math.pi)
        L = rng.uniform(0.3, 1.0) * length
        steps = int(L * 2)
        xs = (x + np.cos(a) * np.linspace(0, L, steps)).astype(int) % N
        ys = (y + np.sin(a) * np.linspace(0, L, steps)).astype(int) % N
        img[ys, xs] = np.maximum(img[ys, xs], rng.uniform(0.4, 1.0))
    return img


def _normal(h, strength):
    dx = (np.roll(h, -1, 1) - np.roll(h, 1, 1)) * 0.5 * strength
    dy = (np.roll(h, -1, 0) - np.roll(h, 1, 0)) * 0.5 * strength
    n = np.stack([-dx, -dy, np.ones_like(h)], -1)
    n /= np.linalg.norm(n, axis=-1, keepdims=True)
    return n * 0.5 + 0.5


# surface: (metres per tile, height fn, normal strength, albedo fn, roughness fn, metal)
def _surfaces():
    s = {}

    def paint():
        peel = _noise(1.6, seed=1)
        sc = _scratches(10, 50, 2)
        h = peel * 0.35 - sc * 0.08
        alb = 0.94 + 0.06 * _noise(40, seed=3)
        rough = 0.3 + 0.12 * _noise(60, seed=4) + sc * 0.12
        return h, 0.25, alb, rough
    s['paint'] = (1.2, paint, 0.0)

    def rubber():
        g = _noise(1.5, seed=11)
        h = g * 0.6
        alb = 0.9 + 0.1 * _noise(20, seed=12)
        rough = 0.85 + 0.1 * g
        return h, 1.5, alb, rough
    s['rubber'] = (0.25, rubber, 0.0)

    def vinyl():
        g = _noise(2.5, seed=21)
        crease = _noise(30, (1, 4), seed=22)
        h = g * 0.5 + crease * 0.4
        alb = 0.88 + 0.12 * _noise(25, seed=23)
        rough = 0.55 + 0.2 * g
        return h, 2.0, alb, rough
    s['seat'] = (0.35, vinyl, 0.0)

    def metal():
        brush = _noise(1.2, (0.05, 1.0), seed=31)
        pits = (_noise(2, seed=32) > 0.78).astype(float)
        h = brush * 0.4 - pits * 0.6
        alb = 0.85 + 0.15 * _noise(40, seed=33) - pits * 0.25
        rough = 0.3 + 0.25 * _noise(30, seed=34) + pits * 0.3
        return h, 1.6, alb, rough
    s['metal'] = (0.6, metal, 0.8)

    def chrome():
        brush = _noise(1.0, (0.05, 1.0), seed=41)
        sc = _scratches(8, 40, 42)
        h = brush * 0.15 - sc * 0.1
        alb = 0.95 - sc * 0.03
        rough = 0.1 + 0.08 * _noise(30, seed=43) + sc * 0.2
        return h, 1.0, alb, rough
    s['chrome'] = (0.5, chrome, 1.0)

    def plastic():
        st = _noise(1.2, seed=51)
        h = st * 0.5
        alb = 0.92 + 0.08 * _noise(30, seed=52)
        rough = 0.55 + 0.15 * st
        return h, 0.45, alb, rough
    s['plastic'] = (0.3, plastic, 0.0)
    s['trim'] = (0.3, plastic, 0.0)

    def wood():
        grain = _noise(2, (0.04, 1.0), seed=61)
        rings = np.sin(_noise(40, (0.3, 1.0), seed=62) * 40) * 0.5 + 0.5
        h = grain * 0.6 + rings * 0.06
        alb = 0.8 + 0.2 * (grain * 0.8 + rings * 0.2)
        rough = 0.75 + 0.2 * grain
        return h, 1.2, alb, rough
    s['wood'] = (0.8, wood, 0.0)

    def hay():
        fib = _noise(1.0, (0.03, 1.0), seed=71)
        fib2 = np.rot90(_noise(1.0, (0.03, 1.0), seed=72))
        h = np.maximum(fib, fib2 * 0.8)
        alb = 0.7 + 0.3 * h
        rough = 0.9 + 0.1 * h
        return h, 3.0, alb, rough
    s['hay'] = (0.5, hay, 0.0)

    def rust():
        r = _noise(6, seed=81)
        flakes = (_noise(2, seed=82) > 0.6).astype(float)
        h = r * 0.5 + flakes * 0.4
        alb = 0.75 + 0.25 * r
        rough = 0.85 + 0.1 * r
        return h, 2.5, alb, rough
    s['rust'] = (0.6, rust, 0.1)

    def bark():
        ridges = _noise(6, (0.12, 1.0), seed=91)
        cracks = np.clip(1 - _noise(3, (0.15, 1.0), seed=92) * 2.2, 0, 1)
        h = ridges * 0.7 - cracks * 0.5
        alb = 0.65 + 0.35 * ridges - cracks * 0.3
        rough = 0.9 + 0.08 * ridges
        return h, 3.0, alb, rough
    s['bark'] = (0.7, bark, 0.0)

    def fur():
        # strands lying along u, gathered into clumps: dark roots, light tips
        strands = _noise(0.7, (0.025, 1.0), seed=101)
        strands2 = _noise(1.1, (0.04, 1.0), seed=102)
        clumps = _noise(10, (0.25, 1.0), seed=103)
        h = strands * 0.55 + strands2 * 0.25 + clumps * 0.5
        alb = 0.5 + 0.55 * (strands * 0.6 + clumps * 0.4)
        rough = 0.85 + 0.12 * strands
        return h, 3.2, alb, rough
    s['fur'] = (0.12, fur, 0.0)
    return s


_SURF = None


def _image(name, rgb, colour):
    img = bpy.data.images.new(name, N, N, alpha=False, float_buffer=False)
    img.colorspace_settings.name = 'sRGB' if colour else 'Non-Color'
    px = np.ones((N, N, 4), dtype=np.float32)
    px[..., :3] = np.clip(rgb, 0, 1)
    img.pixels.foreach_set(px.ravel())
    img.pack()
    return img


def surface(kind):
    """The (detail, normal, orm) images of a surface, made once."""
    global _SURF
    if _SURF is None:
        _SURF = _surfaces()
    if kind in _cache:
        try:
            _cache[kind][1].name
        except ReferenceError:  # removed by a reset since: make them again
            del _cache[kind]
    if kind not in _cache:
        tile, fn, metal = _SURF[kind]
        h, strength, alb, rough = fn()
        h = (h - h.min()) / max(np.ptp(h), 1e-9)
        detail = _image(f'surf_{kind}_detail', np.repeat(np.clip(alb, 0, 1)[..., None], 3, -1), True)
        normal = _image(f'surf_{kind}_normal', _normal(h, strength * 6), False)
        orm = np.stack([np.ones_like(h), np.clip(rough, 0.02, 1), np.full_like(h, metal)], -1)
        ormi = _image(f'surf_{kind}_orm', orm, False)
        _cache[kind] = (tile, detail, normal, ormi)
    return _cache[kind]


def textured_material(name, kind, alpha=None, tile=None, strength=1.0):
    base_tile, detail, normal, orm = surface(kind)
    tile = tile or base_tile
    m = bpy.data.materials.new(name)
    m.use_nodes = True
    nt = m.node_tree
    bsdf = nt.nodes['Principled BSDF']
    td = nt.nodes.new('ShaderNodeTexImage'); td.image = detail
    tn = nt.nodes.new('ShaderNodeTexImage'); tn.image = normal
    to = nt.nodes.new('ShaderNodeTexImage'); to.image = orm
    col = nt.nodes.new('ShaderNodeVertexColor'); col.layer_name = 'Col'
    mul = nt.nodes.new('ShaderNodeMix'); mul.data_type = 'RGBA'; mul.blend_type = 'MULTIPLY'
    mul.inputs['Factor'].default_value = 1.0
    nt.links.new(td.outputs['Color'], mul.inputs[6])
    nt.links.new(col.outputs['Color'], mul.inputs[7])
    nt.links.new(mul.outputs[2], bsdf.inputs['Base Color'])
    nm = nt.nodes.new('ShaderNodeNormalMap')
    nm.inputs['Strength'].default_value = strength
    nt.links.new(tn.outputs['Color'], nm.inputs['Color'])
    nt.links.new(nm.outputs['Normal'], bsdf.inputs['Normal'])
    sep = nt.nodes.new('ShaderNodeSeparateColor')
    nt.links.new(to.outputs['Color'], sep.inputs['Color'])
    nt.links.new(sep.outputs['Green'], bsdf.inputs['Roughness'])
    nt.links.new(sep.outputs['Blue'], bsdf.inputs['Metallic'])
    if alpha is not None:
        bsdf.inputs['Alpha'].default_value = alpha
    return m, tile


def box_uvs(obj, tile):
    """UVs by box projection in the object's own space (metres / tile), picked per face by its normal.
    u runs along the object's longest side where the face allows, so grain and brushing follow posts
    and rails lengthwise."""
    me = obj.data
    uv = me.uv_layers.new(name='UV') if not me.uv_layers else me.uv_layers[0]
    lo = [min(v.co[i] for v in me.vertices) for i in range(3)] if me.vertices else [0, 0, 0]
    hi = [max(v.co[i] for v in me.vertices) for i in range(3)] if me.vertices else [0, 0, 0]
    longest = max(range(3), key=lambda i: hi[i] - lo[i])
    for poly in me.polygons:
        n = poly.normal
        ax = max(range(3), key=lambda i: abs(n[i]))
        a, b = [i for i in range(3) if i != ax]
        if b == longest:
            a, b = b, a
        for li in poly.loop_indices:
            co = me.vertices[me.loops[li].vertex_index].co
            uv.data[li].uv = (co[a] / tile, co[b] / tile)


# material name keyword -> surface
_KEYS = [('_paint2', 'paint'), ('_paint', 'paint'), ('_rubber', 'rubber'), ('tyre', 'rubber'),
         ('_seat', 'seat'), ('_metal', 'metal'), ('_chrome', 'chrome'), ('rim_', 'metal'),
         ('_plastic', 'plastic'), ('_trim', 'trim'), ('_wood', 'wood'), ('_hay', 'hay'), ('_rust', 'rust')]


def texture_all(objs=None, keys=None):
    """Swap every matching mesh's material for a textured one (same rough/metal look, plus maps).
    keys: [(material name substring, surface[, tile metres[, normal strength]])], checked before
    the default list. Small props want a smaller tile and a gentler normal."""
    done = {}
    table = (keys or []) + _KEYS
    for o in (objs or bpy.data.objects):
        if o.type != 'MESH' or not o.data.materials:
            continue
        old = o.data.materials[0]
        if old is None:
            continue
        hit = next((k for k in table if k[0] in old.name), None)
        if not hit:
            continue
        if old.name not in done:
            done[old.name] = textured_material(old.name + '_tex', hit[1], tile=hit[2] if len(hit) > 2 else None,
                                               strength=hit[3] if len(hit) > 3 else 1.0)
        m, tile = done[old.name]
        box_uvs(o, tile)
        o.data.materials[0] = m
    for name in done:
        mat = bpy.data.materials.get(name)
        if mat and mat.users == 0:
            bpy.data.materials.remove(mat)
    return len(done)
