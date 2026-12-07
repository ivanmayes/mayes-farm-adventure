"""Shared mini-game targets, modelled in Blender: the tin can, the glass bottle, the party
balloon and the bullseye board. Unit-sized; src/games/Games.tsx scales each to its target
and colours it (vertex colours here are light, so the game's colour tints them).

Contract (glTF axes):
  can       radius 1, height 1, standing on y = 0
  bottle    radius 1 (the body), height 1, standing on y = 0
  balloon   radius 1 round its middle, centred on the origin, knot down
  bullseye  face radius 1 in the x-y plane, facing +z, front face at z = 0

usage: python scripts/blender/props/targets.py public/models/props/targets.glb [preview.png]
"""
import os
import sys
import math

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import bpy  # noqa: E402
import bmesh  # noqa: E402
from lib import P, reset, mix, hexc, smoothstep, material, new_obj, empty, paint, loft, join, export, preview, tri_count  # noqa: E402

OUT = os.environ.get('PROPS_OUT') or (sys.argv[-2] if sys.argv[-1].endswith('.png') else sys.argv[-1])
PREVIEW = sys.argv[-1] if sys.argv[-1].endswith('.png') and bpy.app.background else None


def lathe(name, prof, segs=24):
    rings = [[(math.cos(k / segs * 2 * math.pi) * r, h, math.sin(k / segs * 2 * math.pi) * r) for k in range(segs)] for r, h in prof]
    return new_obj(name, loft(rings))


def can():
    # rolled rims, a necked-in top, ribbed sides
    prof = [(0.0, 0.0), (0.78, 0.0), (0.92, 0.02), (0.97, 0.06)]
    for i in range(17):
        h = 0.08 + i * 0.05
        prof.append((1.0 - 0.012 * (1 + math.cos(i * math.pi)) * (0.1 < h < 0.85), h))
    prof += [(0.97, 0.91), (0.9, 0.95), (0.92, 0.985), (0.88, 1.0), (0.8, 0.975), (0.0, 0.975)]
    o = lathe('can', prof, 28)

    def col(p, n):
        r = math.hypot(p.x, p.z)
        if p.y < 0.07 or p.y > 0.9:
            return hexc('#b7b9bb')  # bare steel rims and lid (tinted a little by the colour)
        band = abs(p.y - 0.5) < 0.12
        return (1, 1, 1) if not band else hexc('#f4efe0')
    paint(o, col)
    # pull tab on the lid
    bm = bmesh.new()
    for x, z in ((-0.12, 0.1), (0.12, 0.1), (0.12, 0.55), (-0.12, 0.55)):
        bm.verts.new(P(x, 0.982, z))
    bm.faces.new(bm.verts)
    tab = new_obj('tab', bm)
    paint(tab, lambda p, n: hexc('#9fa2a5'))
    return join([o, tab], 'can')


def bottle():
    prof = [(0.0, 0.0), (0.9, 0.0), (1.0, 0.03)]
    for i in range(10):
        prof.append((1.0, 0.05 + i * 0.05))
    prof += [(0.95, 0.58), (0.75, 0.66), (0.48, 0.74), (0.36, 0.8), (0.34, 0.92), (0.4, 0.94), (0.4, 0.98), (0.32, 1.0), (0.0, 0.99)]
    o = lathe('bottle', prof, 24)
    paint(o, lambda p, n: (1, 1, 1) if abs(p.y - 0.3) > 0.13 else hexc('#efe6cf'))
    return o


def balloon():
    prof = [(0.0, -1.12)]
    for i in range(1, 20):
        t = i / 20
        a = math.pi * t
        r = math.sin(a) * (1.0 - 0.18 * (1 - t) ** 2)
        prof.append((r, -math.cos(a) * 1.04 - 0.1 * (1 - t) ** 3))
    prof.append((0.0, 1.0))
    o = lathe('balloon', prof, 24)
    knot = lathe('knot', [(0.0, -1.27), (0.1, -1.24), (0.13, -1.18), (0.07, -1.12), (0.0, -1.1)], 10)
    paint(o, lambda p, n: mix((1, 1, 1), (1.0, 0.95, 0.95), smoothstep(-0.2, 0.9, p.y)))
    paint(knot, lambda p, n: hexc('#d9d0d0'))
    return join([o, knot], 'balloon')


def bullseye():
    # face rings as separate bands so the colours are crisp; a straw-boss rim behind
    rings = [1.0, 0.75, 0.5, 0.25]
    bm = bmesh.new()
    segs = 48
    colour_of = {}
    radii = []
    for i, r in enumerate(rings):
        radii += [r, r - 0.025]
    radii.append(0.0)
    verts = []
    for r in radii:
        verts.append([bm.verts.new(P(math.cos(k / segs * 2 * math.pi) * r, math.sin(k / segs * 2 * math.pi) * r, 0)) for k in range(segs)] if r > 0 else [bm.verts.new(P(0, 0, 0))])
    for j in range(len(radii) - 1):
        outer, inner = verts[j], verts[j + 1]
        for k in range(segs):
            k2 = (k + 1) % segs
            f = bm.faces.new((outer[k], outer[k2], inner[k2], inner[k])) if len(inner) > 1 else bm.faces.new((outer[k], outer[k2], inner[0]))
            colour_of[f.index if f.index >= 0 else len(colour_of)] = j
    bm.faces.index_update()
    face = new_obj('face', bm, smooth=False)
    # paint by radius: white / red bands with thin black lines between, gold centre
    def col(p, n):
        r = math.hypot(p.x, p.y)
        for i, R in enumerate(rings):
            if R - 0.025 <= r <= R + 1e-4:
                return hexc('#1b1b1b')
        band = sum(1 for R in rings if r < R - 0.025) - 1
        if band >= 3:
            return hexc('#f0c23a')
        return hexc('#f6f1e4') if band % 2 == 0 else hexc('#c8402f')
    # paint per face (crisp): use face centres
    me = face.data
    cattr = me.color_attributes.new('Col', 'FLOAT_COLOR', 'CORNER')
    for poly in me.polygons:
        c = poly.center
        rgb = col(type(c)((c.x, c.z, -c.y)), None)
        for li in poly.loop_indices:
            cattr.data[li].color = (*rgb, 1)
    # straw boss behind: a thick, slightly domed round mat with a bound edge
    prof = [(0.0, -0.16), (0.9, -0.16), (1.06, -0.13), (1.1, -0.08), (1.08, -0.03), (1.02, -0.006), (0.0, -0.006)]
    boss = new_obj('boss', loft([[(math.cos(k / 32 * 2 * math.pi) * r, math.sin(k / 32 * 2 * math.pi) * r, z) for k in range(32)] for r, z in prof]))
    paint(boss, lambda p, n: mix(hexc('#c9a24e'), hexc('#a07a32'), 0.5 + 0.5 * math.sin(math.atan2(p.y, p.x) * 60 + math.hypot(p.x, p.y) * 30)))
    return join([face, boss], 'bullseye')


def main():
    reset('props_targets')
    roots = []
    for fn in (can, bottle, balloon, bullseye):
        root = empty(fn.__name__)
        o = fn()
        o.name = fn.__name__ + '_mesh'
        o.data.materials.append(material('target_' + fn.__name__, rough=0.4))
        o.parent = root
        roots.append(root)
        print(fn.__name__, tri_count(o))
    os.makedirs(os.path.dirname(os.path.abspath(OUT)), exist_ok=True)
    export(OUT)
    print('wrote', OUT)
    if PREVIEW:
        preview(PREVIEW, roots, cols=4, size=360, cam_dir=(0.5, 0.45, 1), fit=0.8)


main()
