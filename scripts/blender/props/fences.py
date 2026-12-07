"""Farm fence parts, modelled in Blender: the green steel T-post (studded, with its anchor
plate, white-painted top and wire clips), the cedar line post, the brace rail and the
galvanised tube gate. src/scene/Fences.tsx instances them along the fence lines.

Contract (glTF axes, metres; vertex colours carry the paint, one material each):
  tpost     ground at y = 0 (driven 0.15 m in), 1.35 m tall, face toward +z
  wood_post cedar post, ground at y = 0 (0.25 m in), 1.65 m out, about 0.17 m thick
  rail      brace rail, 2.4 m along x, centred
  gate      tube gate 4.6 m long along +x from its hinge end (the game scales x a little to
            fit each opening, 4.5 to 5.5 m), 1.3 m tall, bottom rail 0.25 m up, base at y = 0

usage: python scripts/blender/props/fences.py public/models/props/fences.glb [preview.png]
"""
import os
import sys
import math

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import bpy  # noqa: E402
import bmesh  # noqa: E402
from mathutils import Vector  # noqa: E402
from lib import (P, reset, mix, hexc, smoothstep, fbm, vnoise, material, new_obj, empty, paint,  # noqa: E402
                 loft, cylinder, join, export, preview, tri_count)

OUT = os.environ.get('PROPS_OUT') or (sys.argv[-2] if sys.argv[-1].endswith('.png') else sys.argv[-1])
PREVIEW = sys.argv[-1] if sys.argv[-1].endswith('.png') and bpy.app.background else None

GREEN = hexc('#2f5b3b')
WHITE = hexc('#e8e6df')


def box(name, sx, sy, sz, c=(0, 0, 0), cuts=()):
    """A box in glTF axes, sliced at the heights in cuts so vertex paint can change up it."""
    rings = []
    ys = sorted({c[1] - sy / 2, c[1] + sy / 2, *(y for y in cuts if c[1] - sy / 2 < y < c[1] + sy / 2)})
    for y in ys:
        rings.append([(c[0] + x * sx / 2, y, c[2] + z * sz / 2) for x, z in ((-1, -1), (1, -1), (1, 1), (-1, 1))])
    return new_obj(name, loft(rings), smooth=False)


CUTS = (0.04, 1.27)  # rust line at the ground, paint line at the top (~5,000 of these)


def tpost():
    # the T section: a flange facing the wire and a rib behind it, studded on the flange
    y0, y1 = -0.15, 1.35
    parts = [box('flange', 0.045, y1 - y0, 0.006, (0, (y0 + y1) / 2, 0.0), CUTS),
             box('rib', 0.006, y1 - y0, 0.036, (0, (y0 + y1) / 2, -0.018), CUTS)]
    o = join(parts, 'tpost_mesh')

    def col(p, n):
        if p.y > 1.27:
            return WHITE
        c = mix(GREEN, hexc('#26492f'), fbm(p.x * 30, p.y * 8, p.z * 30) * 0.6)
        c = mix(c, hexc('#7a4a26'), smoothstep(0.06, -0.05, p.y) * 0.8)  # rust at the ground
        if abs(p.z - 0.01) < 0.007 and abs(p.x) > 0.02 and any(abs(p.y - h) < 0.006 for h in (0.45, 0.72, 0.99, 1.26)):
            c = hexc('#a7adb0')
        return c
    paint(o, col)
    return o


def wood_post():
    # an old cedar post: a little crooked, tapering, checked and grey, cut flat on top
    rings = []
    N = 7
    for i in range(N + 1):
        t = i / N
        y = -0.25 + t * 1.9
        r = 0.09 - 0.016 * t
        cx = 0.012 * math.sin(t * 2.4 + 0.5)
        cz = 0.008 * math.sin(t * 3.1)
        ring = []
        for k in range(8):
            a = k / 8 * 2 * math.pi
            rr = r * (1 + 0.08 * (vnoise(math.cos(a) * 3, y * 4, math.sin(a) * 3) - 0.5) - 0.06 * max(0, math.cos(a * 3)) ** 8)
            ring.append((cx + math.cos(a) * rr, y, cz + math.sin(a) * rr))
        rings.append(ring)
    o = new_obj('wood_post_mesh', loft(rings))

    def col(p, n):
        grain = 0.5 + 0.5 * math.sin(math.atan2(p.z, p.x) * 9 + vnoise(p.x * 20, p.y * 3, p.z * 20) * 3)
        c = mix(hexc('#5f5344'), hexc('#857560'), grain * 0.7)
        c = mix(c, hexc('#5a4c3d'), smoothstep(0.62, 0.85, fbm(p.x * 8, p.y * 2, p.z * 8)) * 0.7)  # checks, dark streaks
        c = mix(c, hexc('#4e4436'), smoothstep(0.1, -0.05, p.y))  # wet at the ground
        if n.y > 0.8:
            c = mix(hexc('#a18c6e'), hexc('#7c6a54'), 0.5 + 0.5 * math.sin(math.hypot(p.x, p.z) * 160))  # end grain rings
        return c
    paint(o, col)
    return o


def rail():
    rings = []
    for i in range(5):
        t = i / 4
        x = -1.2 + t * 2.4
        ring = []
        for k in range(7):
            a = k / 7 * 2 * math.pi
            r = 0.06 * (1 + 0.06 * (vnoise(x * 3, math.cos(a) * 2, math.sin(a) * 2) - 0.5))
            ring.append((x, math.cos(a) * r + 0.01 * math.sin(t * 3), math.sin(a) * r))
        rings.append(ring)
    o = new_obj('rail_mesh', loft(rings))
    paint(o, lambda p, n: mix(hexc('#5f5344'), hexc('#857560'), vnoise(p.x * 6, p.y * 30, p.z * 30) * 0.7))
    return o


GATE_LEN = 4.6


def gate():
    parts = []
    L = GATE_LEN
    for h in (0.25, 0.5, 0.75, 1.0, 1.25):
        parts.append(new_obj('bar', cylinder((0.0, h, 0), (L, h, 0), 0.022, 0.022, 8)))
    for x in (0.02, L / 3, 2 * L / 3, L - 0.02):
        parts.append(new_obj('up', cylinder((x, 0.22, 0), (x, 1.28, 0), 0.02, 0.02, 8)))
    parts.append(new_obj('brace', cylinder((0.02, 0.25, 0), (L / 3, 1.25, 0), 0.016, 0.016, 6)))
    for h in (0.35, 1.15):  # hinge pins and straps
        parts.append(new_obj('hinge', cylinder((-0.05, h - 0.04, 0), (-0.05, h + 0.04, 0), 0.018, 0.018, 8)))
        parts.append(new_obj('strap', cylinder((-0.05, h, 0), (0.02, h, 0), 0.012, 0.012, 6)))
    # latch chain hanging off the free end
    for k in range(5):
        parts.append(new_obj('link', cylinder((L + 0.02, 1.0 - k * 0.035, 0), (L + 0.02, 1.0 - k * 0.035 - 0.03, 0), 0.006, 0.006, 5)))
    o = join(parts, 'gate_mesh')

    def col(p, n):
        c = mix(hexc('#b1b8ba'), hexc('#8f9799'), fbm(p.x * 12, p.y * 12, p.z * 12) * 0.7)
        c = mix(c, hexc('#d2d6d4'), smoothstep(0.75, 0.9, vnoise(p.x * 40, p.y * 40, 3)) * 0.5)  # white zinc bloom
        c = mix(c, hexc('#7d5435'), smoothstep(0.32, 0.2, p.y) * 0.35)  # rust splash low down
        return c
    paint(o, col)
    return o


def main():
    reset('props_fences')
    roots = []
    for fn, rough, metal in ((tpost, 0.55, 0.3), (wood_post, 0.95, 0.0), (rail, 0.95, 0.0), (gate, 0.4, 0.6)):
        root = empty(fn.__name__)
        o = fn()
        o.data.materials.append(material('fence_' + fn.__name__, rough=rough, metal=metal))
        o.parent = root
        roots.append(root)
        print(fn.__name__, tri_count(o))
    os.makedirs(os.path.dirname(os.path.abspath(OUT)), exist_ok=True)
    from surface import texture_all
    print('textured materials:', texture_all(keys=[('fence_tpost', 'metal'), ('fence_wood_post', 'wood'), ('fence_rail', 'wood'), ('fence_gate', 'metal')]))
    export(OUT)
    print('wrote', OUT)
    if PREVIEW:
        preview(PREVIEW, roots, cols=4, size=360, cam_dir=(0.6, 0.35, 1), fit=0.75)


main()
