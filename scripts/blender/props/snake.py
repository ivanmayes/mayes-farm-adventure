"""The playable snake's head and skin, modelled in Blender: a black rat snake (the
Ozarks' 'chicken snake'). The body stays a code-built tube that follows the head's
trail (src/animals/snakeModel.ts); this file gives it its head and its scales.

Contract (glTF axes, metres):
  snake_head   origin at the neck, on the body's centre line; snout along +z
    tongue     forked tongue at the mouth, pointing +z (the code flicks it by scaling z)
  snake_skin   a small swatch carrying the 'snake_skin' material: a tiling scale texture,
               u = round the body (0.75 = belly), v = along it, one tile = 0.25 m

usage: python scripts/blender/props/snake.py public/models/props/snake.glb [preview.png]
"""
import os
import sys
import math

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import bpy  # noqa: E402
import bmesh  # noqa: E402
from mathutils import Vector  # noqa: E402
from lib import (P, reset, mix, hexc, smoothstep, fbm, vnoise, material, new_obj, empty, paint,  # noqa: E402
                 loft, uv_sphere, cylinder, join, export, preview, tri_count)

OUT = os.environ.get('PROPS_OUT') or (sys.argv[-2] if sys.argv[-1].endswith('.png') else sys.argv[-1])
PREVIEW = sys.argv[-1] if sys.argv[-1].endswith('.png') and bpy.app.background else None

BLACK = hexc('#16171a')
SLATE = hexc('#34363a')
CREAM = hexc('#e7e0c8')


def skin_image():
    """256 round x 512 along. Keeled black scales with faint grey saddles; a cream
    belly of wide plates, checkered with grey near the sides."""
    import numpy as np
    W, H = 256, 512
    u = (np.arange(W) + 0.5)[None, :] / W   # round the body
    v = (np.arange(H) + 0.5)[:, None] / H   # along it (one tile)
    # belly: centred on u = 0.75, a quarter of the way round
    bd = np.abs(((u - 0.75 + 0.5) % 1) - 0.5)
    belly = np.clip(1 - (bd - 0.1) / 0.03, 0, 1)
    # dorsal scales: staggered diamonds, 28 round and 24 along a tile
    su, sv = u * 28, v * 24
    row = np.floor(sv)
    su2 = su + 0.5 * (row % 2)
    fu, fv = su2 % 1 - 0.5, sv % 1 - 0.5
    d = np.abs(fu) + np.abs(fv)  # diamond distance, 0.5 at the edge
    keel = np.clip(1 - np.abs(fu) / 0.07, 0, 1) * np.clip(1 - np.abs(fv + 0.1) / 0.35, 0, 1)
    edge = np.clip((d - 0.38) / 0.1, 0, 1)
    sc = 0.26 + 0.08 * keel + 0.22 * edge  # pale skin shows between the scales
    # faint saddles: two blotches a tile, darker between, as in an old rat snake
    sad = 0.5 + 0.5 * np.cos(2 * np.pi * (v * 2 + 0.25 * np.sin(2 * np.pi * u * 2)))
    sad = sad * np.clip(1 - np.abs(((u - 0.25 + 0.5) % 1) - 0.5) / 0.32, 0, 1)
    g = sc * (1 - 0.55 * sad ** 2)  # dark saddles
    rng = np.random.default_rng(5)
    g = g * (0.9 + 0.2 * rng.random((H, W)))
    top = np.dstack([g * 0.95, g * 0.97, g * 1.05])
    # belly plates: transverse bands with a dark line between, a checker of grey near the sides
    pv = v * 40
    plate = np.clip(np.abs(pv % 1 - 0.5) / 0.5, 0, 1)
    seam = np.clip((plate - 0.85) / 0.15, 0, 1)
    chk = ((np.floor(pv) + np.floor(u * 40)) % 2) * np.clip((bd - 0.04) / 0.05, 0, 1)
    bel = np.array([0.88, 0.85, 0.74])[None, None, :] * (1 - 0.35 * seam[..., None]) * (1 - 0.45 * chk[..., None])
    rgb = top * (1 - belly[..., None]) + bel * belly[..., None]
    img = bpy.data.images.new('snake_skin', W, H, alpha=False)
    img.pixels = np.dstack([rgb.astype('float32') ** 2.2, np.ones((H, W), 'float32')]).ravel().tolist()
    img.pack()
    return img


def skin_material():
    m = bpy.data.materials.new('snake_skin')
    m.use_nodes = True
    nt = m.node_tree
    bsdf = nt.nodes['Principled BSDF']
    tex = nt.nodes.new('ShaderNodeTexImage'); tex.image = skin_image()
    nt.links.new(tex.outputs['Color'], bsdf.inputs['Base Color'])
    bsdf.inputs['Roughness'].default_value = 0.32
    return m


def head():
    # (z, half width, half height, centre y): neck .. snout; flat-topped, wide at the jaws
    prof = [(0.0, 0.034, 0.03, 0.0), (0.02, 0.04, 0.032, 0.0), (0.045, 0.047, 0.031, 0.001), (0.07, 0.043, 0.027, 0.0),
            (0.09, 0.034, 0.022, -0.002), (0.105, 0.024, 0.016, -0.004), (0.116, 0.012, 0.009, -0.006), (0.12, 0.002, 0.002, -0.006)]
    rings = []
    for z, w, h, cy in prof:
        ring = []
        for k in range(20):
            a = k / 20 * 2 * math.pi
            y = math.sin(a)
            y = y * (0.78 if y > 0 else 1.0)  # flatter crown
            ring.append((math.cos(a) * w, cy + y * h, z))
        rings.append(ring)
    o = new_obj('head_mesh', loft(rings, cap_start=True, cap_end=False))

    def col(p, n):
        c = mix(BLACK, SLATE, smoothstep(0.55, 0.8, vnoise(p.x * 160, p.y * 160, p.z * 160)) * 0.5)
        # big crown plates: a few dark seams across and down the middle of the top
        if n.y > 0.4:
            seam = max(smoothstep(0.003, 0.0, abs(p.x)) * smoothstep(0.02, 0.04, p.z),
                       smoothstep(0.004, 0.0, abs(p.z - 0.072 + 0.15 * abs(p.x))), smoothstep(0.004, 0.0, abs(p.z - 0.095)))
            c = mix(c, hexc('#060607'), seam * 0.8)
        # cream lips and chin
        lip = smoothstep(0.004, -0.008, p.y)
        c = mix(c, CREAM, lip)
        c = mix(c, hexc('#2a2a2a'), smoothstep(0.0015, 0.0, abs(p.y + 0.004)) * smoothstep(0.03, 0.06, p.z) * 0.9)  # mouth line
        return c
    paint(o, col)
    parts = [o]
    for s in (-1, 1):
        e = new_obj('eye', uv_sphere((s * 0.035, 0.004, 0.078), 0.0085, 12, 8))
        paint(e, lambda p, n: hexc('#050505'))
        parts.append(e)
        # a pale scale ring under each eye (rat snakes have light lips up to the eye)
        sc = new_obj('eyescale', uv_sphere((s * 0.033, -0.002, 0.079), 1, 10, 6, (0.009, 0.005, 0.011)))
        paint(sc, lambda p, n: CREAM)
        parts.append(sc)
    h = join(parts, 'snake_head_mesh')
    return h


def tongue():
    parts = [new_obj('t', cylinder((0, 0, 0), (0, 0, 0.035), 0.0022, 0.0018, 6))]
    for s in (-1, 1):
        parts.append(new_obj('t', cylinder((0, 0, 0.034), (s * 0.006, 0.0, 0.05), 0.0016, 0.0006, 5)))
    for o in parts:
        paint(o, lambda p, n: hexc('#b3202c'))
    return join(parts, 'tongue_mesh')


def swatch():
    bm = bmesh.new()
    vs = [bm.verts.new(P(x, 0, z)) for x, z in ((0, 0), (0.1, 0), (0.1, 0.1), (0, 0.1))]
    bm.faces.new(vs)
    o = new_obj('snake_skin', bm)
    uv = o.data.uv_layers.new(name='UV')
    for li, (a, b) in zip(o.data.polygons[0].loop_indices, ((0, 0), (1, 0), (1, 1), (0, 1))):
        uv.data[li].uv = (a, b)
    return o


def main():
    reset('props_snake')
    root = empty('snake_head')
    h = head()
    h.data.materials.append(material('snake_head', rough=0.28))
    h.parent = root
    tg = empty('tongue', root, (0, -0.006, 0.108))
    t = tongue()
    t.data.materials.append(material('snake_tongue', rough=0.5))
    bpy.context.view_layer.update()
    t.location = P(0, -0.006, 0.108)
    t.parent = tg
    t.matrix_parent_inverse = tg.matrix_world.inverted()
    t.location = P(0, -0.006, 0.108)
    sw = swatch()
    sw.data.materials.append(skin_material())
    sk = empty('snake_skin_root')
    sw.parent = sk
    for o in (h, t):
        print(o.name, tri_count(o))
    os.makedirs(os.path.dirname(os.path.abspath(OUT)), exist_ok=True)
    export(OUT)
    print('wrote', OUT)
    if PREVIEW:
        # a straight stretch of body behind the head, to judge the skin and the neck joint
        rings = []
        for i in range(40):
            f = i / 39
            r = 0.034 * (1 + 0.8 * math.sin(min(1, f * 2.2) * math.pi / 2)) * (1 - 0.5 * f)
            rings.append([(math.cos(k / 24 * 2 * math.pi) * r, math.sin(k / 24 * 2 * math.pi) * r * 0.75, -f * 0.8) for k in range(25)])
        bm = bmesh.new()
        vs = [[bm.verts.new(P(*p)) for p in ring] for ring in rings]
        for a, b in zip(vs, vs[1:]):
            for k in range(24):
                bm.faces.new((a[k], b[k], b[k + 1], a[k + 1]))
        body = new_obj('preview_body', bm)
        uv = body.data.uv_layers.new(name='UV')
        for poly in body.data.polygons:
            for li in poly.loop_indices:
                vi = body.data.loops[li].vertex_index
                i, k = divmod(vi, 25)
                # ring angle k/24: sin < 0 is the belly; u = 0.75 there as in snakeModel.ts
                uv.data[li].uv = (k / 24, i / 39 * 0.8 / 0.25)
        body.data.materials.append(bpy.data.materials['snake_skin'])
        body.parent = root
        sw.hide_render = True
        preview(PREVIEW, [root], cols=1, size=640, cam_dir=(0.8, 0.9, 0.3), fit=1.0)
        body.hide_render = True
        preview(PREVIEW.replace('.png', '-head.png'), [root], cols=1, size=640, cam_dir=(0.7, 0.5, 1), fit=0.8)


main()
