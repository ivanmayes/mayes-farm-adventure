"""Cross the Creek props, modelled in Blender (src/games/creek/CreekView.tsx).

Contract (glTF axes, metres, +z forward, +y up). One empty root per id, one material per root,
vertex colours carry the colour.
  Stones: origin at the TOP CENTRE (where feet stand, y = 0), body below, 1 m across the top
  (the game scales by radius):
    stone_dry_a/_b    flat brown shale slab tops with layered sides, column ~1.5 m down to the bed
    stone_wet_a/_b    the same, darker and glossy
    stone_moss_a/_b   the same with a green moss cap
    stone_tippy       round-bottomed river boulder, rounded top, ~0.9 m deep
    stone_sink        thin flat slab, 0.12 m thick
    rock_big          wide flat checkpoint boulder, 1 m across the top, ~2 m deep
  log_sycamore        fallen sycamore, pale mottled bark, 3 m long along z, 0.4 m thick; origin at
                      the top centre too (y = 0 on top of the log, middle of its length)
  crawdad             ~0.18 m nose (+z) to tail, origin on the ground under the body. Children:
                      crawdad_tail (empty at the tail root: flick = rotate about its x),
                      crawdad_claw_l / crawdad_claw_r (empties at the shoulders: open/snap about y);
                      each has its mesh as a child <name>_mesh
  frog                ~0.1 m sitting frog facing +z, origin on the ground
  bell_post           2.2 m wooden post with a crossbar, origin at the post foot on the ground.
                      Child bell: an empty at the hanging point under the crossbar (swing =
                      rotate about its x), brass cow bell mesh bell_mesh under it

usage: python scripts/blender/props/creek.py public/models/props/creek.glb [preview.png]
"""
import os
import sys
import math
import random

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import bpy  # noqa: E402
import bmesh  # noqa: E402
from mathutils import Vector, Matrix  # noqa: E402
from lib import (P, reset, mix, hexc, smoothstep, fbm, vnoise, material, new_obj, empty, paint,  # noqa: E402
                 loft, cylinder, uv_sphere, join, export, preview, tri_count)

OUT = os.environ.get('PROPS_OUT') or (sys.argv[-2] if sys.argv[-1].endswith('.png') else sys.argv[-1])
PREVIEW = sys.argv[-1] if sys.argv[-1].endswith('.png') and bpy.app.background else None


def finish(objs, name, parent, rough, col, metal=0.0, at=None):
    o = join(list(objs), name)
    o.data.materials.append(material(name, rough=rough, metal=metal))
    paint(o, col)
    o.parent = parent
    if at is not None:  # a moving part: an empty named `name` at the pivot, the mesh under it
        o.name = name + '_mesh'
        piv = empty(name, parent=parent, at=at)  # (meshopt moves mesh nodes, so the pivot can't be one)
        a = P(*at)
        o.data.transform(Matrix.Translation(-a))
        o.parent = piv
        return piv
    return o


# ---------------------------------------------------------------------------- stones


def slab(seed, depth=1.5, flare=0.18, layers=7, segs=22, top_bump=0.02, round_bottom=False, thick=None):
    """An irregular shale column: top outline r ~0.5 with noise, sides stepping out in layers as they
    go down. Origin at the top centre."""
    rnd = random.Random(seed)
    ph = [rnd.uniform(0, 6.3) for _ in range(4)]

    def outline(a):
        return 0.5 * (1 + 0.1 * math.sin(a * 2 + ph[0]) + 0.06 * math.sin(a * 3 + ph[1]) + 0.04 * math.sin(a * 5 + ph[2]))
    rings = []
    # top: a slightly domed, flat plate in two rings (centre handled by loft cap)
    ys, ks = [], []
    if thick:
        ys = [0.0, -0.02, -thick + 0.02, -thick]
        ks = [0.96, 1.0, 1.0, 0.94]
    elif round_bottom:
        ys = [-0.0, -0.03] + [-0.03 - (depth - 0.03) * (j / 6) for j in range(1, 7)]
        ks = [0.97, 1.0] + [math.sqrt(max(0.02, 1 - ((j / 6) ** 1.6))) * (1.12 if j < 3 else 1.0) for j in range(1, 7)]
    else:
        for j in range(layers + 1):
            t = j / layers
            y = -depth * t ** 1.3
            k = 1.0 + flare * t + (0.04 * rnd.uniform(-1, 1) if 0 < j < layers else 0)
            ys += [y, y - 0.02] if 0 < j < layers else [y]
            ks += [k, k - 0.025] if 0 < j < layers else [k]  # a small ledge at each layer
        ks[0] = 0.97
    for y, k in zip(ys, ks):
        rings.append([(math.sin(a) * outline(a) * k, y + (top_bump * (1 - (math.sin(a * 2 + ph[3]) * 0.5 + 0.5)) if y == 0.0 else 0.0),
                       math.cos(a) * outline(a) * k * 0.92) for a in [i / segs * 2 * math.pi for i in range(segs)]])
    # per-layer jitter so each shale bed sticks out differently, and a slight tilt on the top
    tilt = (rnd.uniform(-0.04, 0.04), rnd.uniform(-0.04, 0.04))
    out = []
    for j, ring in enumerate(rings):
        jit = [rnd.uniform(-0.025, 0.025) for _ in ring] if 0 < j else [0.0] * len(ring)
        out.append([(x * (1 + d), y + (tilt[0] * x + tilt[1] * z if y > -0.03 else 0.0), z * (1 + d)) for (x, y, z), d in zip(ring, jit)])
    return new_obj('slab', loft(out, True, True), smooth=False)


def shale(base, light, wet=False, moss=False):
    """Colour fn: brownish strata bands down the sides, lighter top, moss cap, waterline darkening."""
    b, l = hexc(base), hexc(light)
    mossc, moss2 = hexc('#5f7d2c'), hexc('#3f5a20')

    def col(p, n):
        band = 0.5 + 0.5 * math.sin(p.y * 38 + 3 * fbm(p.x * 3, p.y * 3, p.z * 3))
        c = mix(b, l, 0.45 * band + 0.4 * fbm(p.x * 12, p.y * 12, p.z * 12))
        if n.y < -0.3:
            c = mix(c, hexc('#241d16'), 0.7)      # dark undersides of each ledge
        c = mix(c, hexc('#3a3026'), 0.5 * smoothstep(0.55, 0.8, vnoise(p.x * 25, p.y * 60, p.z * 25)))
        if n.y > 0.7:
            c = mix(l, b, 0.45 * fbm(p.x * 6, 0, p.z * 6) + 0.2 * vnoise(p.x * 30, 0, p.z * 30))
        c = mix(c, hexc('#2b241c'), smoothstep(-0.12, -0.5, p.y) * 0.55)  # wet below the waterline
        if wet:
            c = mix(c, hexc('#1f1a14'), 0.35)
        if moss:
            m = smoothstep(0.25, 0.55, fbm(p.x * 5 + 2, p.y * 5, p.z * 5) + 0.35 * max(0.0, n.y)) * smoothstep(-0.35, -0.02, p.y)
            c = mix(c, mix(mossc, moss2, fbm(p.x * 40, p.y * 40, p.z * 40)), m)
        return c
    return col


def stone(id_, seed, kind):
    root = empty(id_)
    o = slab(seed)
    if kind == 'dry':
        finish([o], id_, root, 0.85, shale('#7a6650', '#a89276'))
    elif kind == 'wet':
        finish([o], id_, root, 0.22, shale('#5d4c3b', '#7f6a54', wet=True))
    else:
        finish([o], id_, root, 0.8, shale('#6e5c48', '#9a8670', moss=True))
    return root


def tippy():
    root = empty('stone_tippy')
    o = slab(31, depth=0.9, round_bottom=True, top_bump=0.05, segs=24)
    finish([o], 'stone_tippy', root, 0.6, lambda p, n: mix(hexc('#8b8478'), hexc('#5e584f'),
                                                          0.5 * fbm(p.x * 5, p.y * 5, p.z * 5) + smoothstep(-0.1, -0.4, p.y) * 0.4))
    return root


def sink():
    root = empty('stone_sink')
    o = slab(41, thick=0.12, segs=20, top_bump=0.0)
    finish([o], 'stone_sink', root, 0.7, shale('#6a5a49', '#8f7c66'))
    return root


def big():
    root = empty('rock_big')
    o = slab(51, depth=2.0, flare=0.35, layers=9, segs=28, top_bump=0.03)
    finish([o], 'rock_big', root, 0.85, shale('#75624d', '#a38d72'))
    return root


# ---------------------------------------------------------------------------- log


def log():
    root = empty('log_sycamore')
    R, L = 0.2, 3.0
    rings = []
    rnd = random.Random(7)
    for j in range(13):
        t = j / 12
        z = (t - 0.5) * L
        r = R * (1.08 - 0.12 * t + 0.03 * math.sin(t * 17))
        rings.append([(math.sin(a) * r, -R + math.cos(a) * r * 0.97 + 0.0, z) for a in [i / 16 * 2 * math.pi for i in range(16)]])
    parts = [new_obj('log', loft(rings, True, True))]
    # a broken limb stub
    parts.append(new_obj('stub', cylinder((0.12, -0.12, 0.6), (0.4, 0.05, 0.85), 0.06, 0.045, 8)))
    white, olive, grey = hexc('#e8e4d6'), hexc('#8f8a62'), hexc('#a7a294')

    def col(p, n):
        if abs(p.z) > L / 2 - 0.01 and abs(n.z) > 0.7:  # cut ends: pale wood with rings
            return mix(hexc('#d8c39a'), hexc('#a88a5c'), 0.5 + 0.5 * math.sin(math.hypot(p.x, p.y + R) * 140))
        v = vnoise(p.x * 9, p.y * 9, p.z * 4)
        c = white if v > 0.55 else (olive if v < 0.3 else grey)   # sycamore's patchy camouflage bark
        return mix(c, hexc('#4c4a3c'), smoothstep(-0.25, -0.4, p.y) * 0.4)
    finish(parts, 'log_sycamore', root, 0.8, col)
    return root


# ---------------------------------------------------------------------------- critters


def blob(c, r, segs=10, rings=6):
    return new_obj('b', uv_sphere(c, 1.0, segs, rings, scale=r))


def crawdad():
    root = empty('crawdad')
    red, dark = hexc('#8e3b22'), hexc('#4d1f12')
    col = lambda p, n: mix(red, dark, 0.5 * fbm(p.x * 90, p.y * 90, p.z * 90) + 0.3 * max(0.0, n.y))  # noqa: E731
    y0 = 0.018
    body = [blob((0, y0, 0.035), (0.017, 0.014, 0.04), 10, 6),          # carapace
            blob((0, y0 - 0.002, 0.08), (0.009, 0.008, 0.015), 8, 5),  # head / rostrum
            new_obj('ant', cylinder((0.004, y0, 0.09), (0.03, y0 + 0.02, 0.17), 0.0012, 0.0006, 4)),
            new_obj('ant', cylinder((-0.004, y0, 0.09), (-0.03, y0 + 0.02, 0.17), 0.0012, 0.0006, 4))]
    for sd in (-1, 1):
        body.append(blob((sd * 0.006, y0 + 0.008, 0.088), (0.003, 0.003, 0.003), 6, 4))  # eyes
        for k in range(4):  # walking legs
            z = 0.045 - k * 0.012
            body.append(new_obj('leg', cylinder((sd * 0.012, y0 - 0.004, z), (sd * 0.032, 0.0, z - 0.006), 0.0018, 0.001, 4)))
    finish(body, 'crawdad_body', root, 0.5, col)
    tail = []
    for k in range(5):  # segmented tail, then the fan
        tail.append(blob((0, y0 - 0.001 - k * 0.0015, -0.008 - k * 0.012), (0.013 - k * 0.0012, 0.008, 0.008), 8, 5))
    for a in (-0.5, 0, 0.5):
        tail.append(blob((math.sin(a) * 0.01, y0 - 0.008, -0.07 - math.cos(a) * 0.008), (0.007, 0.002, 0.01), 6, 4))
    finish(tail, 'crawdad_tail', root, 0.5, col, at=(0, y0, 0.0))
    for sd, nm in ((1, 'l'), (-1, 'r')):
        claw = [new_obj('arm', cylinder((sd * 0.013, y0, 0.06), (sd * 0.028, y0 + 0.002, 0.09), 0.003, 0.0035, 5)),
                blob((sd * 0.032, y0 + 0.002, 0.11), (0.008, 0.005, 0.017), 8, 5),
                new_obj('pin', cylinder((sd * 0.036, y0 + 0.002, 0.118), (sd * 0.04, y0 + 0.002, 0.135), 0.0025, 0.0008, 4)),
                new_obj('pin', cylinder((sd * 0.028, y0 + 0.002, 0.118), (sd * 0.03, y0 + 0.002, 0.133), 0.0022, 0.0008, 4))]
        finish(claw, f'crawdad_claw_{nm}', root, 0.5, col, at=(sd * 0.013, y0, 0.06))
    return root


def frog():
    root = empty('frog')
    g, dk, belly = hexc('#5d7f37'), hexc('#2f4a1c'), hexc('#d9d2a4')

    def col(p, n):
        if n.y < -0.3:
            return belly
        if p.y > 0.035 and abs(p.x) > 0.012 and p.z > 0.03 and n.z > 0.2 and p.y > 0.045:
            return hexc('#c9a22e')
        return mix(g, dk, smoothstep(0.55, 0.75, vnoise(p.x * 160, p.y * 160, p.z * 160)))
    parts = [blob((0, 0.026, 0.0), (0.028, 0.022, 0.04), 12, 8),     # body, tilted up at the front
             blob((0, 0.04, 0.032), (0.024, 0.016, 0.022), 12, 8)]   # head
    for sd in (-1, 1):
        parts.append(blob((sd * 0.013, 0.053, 0.035), (0.007, 0.007, 0.007), 8, 6))      # eyes
        parts.append(blob((sd * 0.026, 0.012, -0.012), (0.012, 0.011, 0.026), 8, 6))     # folded hind leg
        parts.append(blob((sd * 0.034, 0.003, 0.004), (0.01, 0.003, 0.018), 8, 4))      # hind foot
        parts.append(new_obj('arm', cylinder((sd * 0.014, 0.022, 0.03), (sd * 0.017, 0.002, 0.042), 0.004, 0.003, 5)))
    finish(parts, 'frog', root, 0.3, col)
    eyes = [blob((sd * 0.016, 0.055, 0.039), (0.0035, 0.0035, 0.003), 6, 4) for sd in (-1, 1)]
    o = finish(eyes, 'frog_eyes', root, 0.2, lambda p, n: hexc('#111111'))
    return root


def bell_post():
    root = empty('bell_post')
    wood = lambda p, n: mix(hexc('#7d6a52'), hexc('#4f4232'), fbm(p.x * 20, p.y * 4, p.z * 20) * 0.8)  # noqa: E731
    post = [new_obj('post', cylinder((0, 0, 0), (0, 2.2, 0), 0.075, 0.065, 10)),
            new_obj('bar', cylinder((-0.08, 2.0, 0), (0.45, 2.0, 0), 0.045, 0.04, 8)),
            new_obj('brace', cylinder((0, 1.7, 0), (0.28, 2.0, 0), 0.03, 0.03, 6)),
            new_obj('cap', cylinder((0, 2.2, 0), (0, 2.24, 0), 0.08, 0.02, 10))]
    finish(post, 'bell_post_wood', root, 0.9, wood)
    hang = (0.38, 1.955, 0.0)
    bell = [new_obj('shell', loft([[(hang[0] + math.sin(a) * r, y, math.cos(a) * r * 0.7) for a in [i / 16 * 2 * math.pi for i in range(16)]]
                                   for r, y in ((0.035, hang[1] - 0.04), (0.05, hang[1] - 0.1), (0.07, hang[1] - 0.2), (0.075, hang[1] - 0.22))],
                                  True, False)),
            new_obj('loop', cylinder((hang[0], hang[1], 0), (hang[0], hang[1] - 0.045, 0), 0.008, 0.008, 6)),
            blob((hang[0], hang[1] - 0.2, 0), (0.016, 0.016, 0.016), 8, 6)]  # clapper
    b = finish(bell, 'bell', root, 0.3, lambda p, n: mix(hexc('#c9993c'), hexc('#7a5a22'), fbm(p.x * 50, p.y * 50, p.z * 50) * 0.7),
               metal=0.85, at=hang)
    return root


def main():
    reset('props_creek')
    roots = []
    for kind in ('dry', 'wet', 'moss'):
        for v, seed in (('a', 1), ('b', 2)):
            roots.append(stone(f'stone_{kind}_{v}', seed * 10 + len(kind), kind))
    roots += [tippy(), sink(), big(), log(), crawdad(), frog(), bell_post()]
    for r in roots:
        print(r.name, sum(tri_count(c) for c in r.children_recursive if c.type == 'MESH'), 'tris')
    from surface import texture_all
    print('textured:', texture_all(keys=[('log_sycamore', 'bark', 0.5, 0.4), ('bell_post_wood', 'wood', 0.4, 0.5)]))
    export(OUT)
    if PREVIEW:
        preview(PREVIEW, roots, cols=5, size=360, cam_dir=(0.8, 0.6, 1.0), fit=0.8)


main()
