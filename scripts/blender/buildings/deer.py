"""A white-tailed deer shoulder mount for the lodge's great room (Ivan, 2026-12-07: "make the deer head
more realistic"). Built from lofted cross-sections and smoothed: neck out of an oval walnut plaque,
head turned a little and tipped nose-down, ears cupped forward, glossy eyes, the whitetail markings
(throat patch, eye rings, muzzle band and chin, black nose) and an eight-point rack with a curved
main beam, brow tines and burrs. Hair is a fine streaked hide texture ('fur' in blib).

mount((x, y, z), side) puts the plaque's back on the wall at glTF (x, y, z); the head looks +x * side.
"""
import math

import bmesh
from mathutils import Vector, kdtree

import blib as B
from blib import finish
from lib import P, hexc, mix, loft, new_obj, uv_sphere
import lib

HIDE, HIDE_DK, CREAM, WHITE = hexc('#8d6a4b'), hexc('#5e4331'), hexc('#c9b89c'), hexc('#ebe5da')
NOSE, MUZZLE_TOP = hexc('#141010'), hexc('#4b3527')

# Spine of the neck and head in the mount's frame (out of the wall, up), with the half-width across
# and half-height of each cross-section. Rings 0-4 neck, 5-13 head back of the skull to the nose tip.
SPINE = [
    ((0.02, -0.30), 0.165, 0.195), ((0.065, -0.235), 0.150, 0.182), ((0.115, -0.155), 0.130, 0.160),
    ((0.165, -0.065), 0.112, 0.138), ((0.225, 0.03), 0.100, 0.122), ((0.29, 0.10), 0.094, 0.117),
    ((0.345, 0.12), 0.090, 0.112), ((0.40, 0.112), 0.074, 0.096), ((0.455, 0.095), 0.060, 0.078),
    ((0.505, 0.075), 0.048, 0.062), ((0.545, 0.058), 0.040, 0.050), ((0.575, 0.045), 0.036, 0.044),
    ((0.595, 0.037), 0.028, 0.034), ((0.606, 0.033), 0.012, 0.016),
]
SEGS = 20
TURN = 0.22  # the head turns a little toward the room (z offset per metre past the neck)


def _smooth(o, levels=1):
    m = o.modifiers.new('sub', 'SUBSURF')
    m.levels = levels
    m.render_levels = levels
    lib.apply_mods(o)


def _smooth_shade(o):
    for poly in o.data.polygons:
        poly.use_smooth = True


def _paint_from(o, pts, cols):
    """Colour each vertex from the nearest few seed points (seeded before smoothing)."""
    kd = kdtree.KDTree(len(pts))
    for i, p in enumerate(pts):
        kd.insert(p, i)
    kd.balance()

    def fn(p, n):
        found = kd.find_n(Vector(p), 3)
        acc, wsum = Vector((0, 0, 0)), 0.0
        for _, i, d in found:
            w = 1.0 / (d + 0.004) ** 2
            acc += Vector(cols[i]) * w
            wsum += w
        return tuple(acc / wsum)
    return fn


def _catmull(points, sub=4):
    out = []
    pts = [points[0]] + points + [points[-1]]
    for i in range(1, len(pts) - 2):
        p0, p1, p2, p3 = (Vector(pts[i + k]) for k in (-1, 0, 1, 2))
        for s in range(sub):
            t = s / sub
            out.append(0.5 * ((2 * p1) + (-p0 + p2) * t + (2 * p0 - 5 * p1 + 4 * p2 - p3) * t * t + (-p0 + 3 * p1 - 3 * p2 + p3) * t ** 3))
    out.append(Vector(points[-1]))
    return out


def _tube(path, r0, r1, segs=7):
    """Rings along a glTF polyline, radius r0 -> r1, closed at the tip."""
    rings = []
    n = len(path)
    for i, c in enumerate(path):
        d = (path[min(i + 1, n - 1)] - path[max(i - 1, 0)]).normalized()
        up = Vector((0, 1, 0)) if abs(d.y) < 0.9 else Vector((1, 0, 0))
        u = d.cross(up).normalized()
        w = d.cross(u).normalized()
        r = r0 + (r1 - r0) * (i / (n - 1)) ** 0.8
        rings.append([tuple(c + (u * math.cos(k * math.tau / segs) + w * math.sin(k * math.tau / segs)) * r) for k in range(segs)])
    return loft(rings, True, True)


def mount(at, side=1, group='interior'):
    x0, y0, z0 = at
    sx = side

    def W(dx, dy, dz=0.0):
        return Vector((x0 + dx * sx, y0 + dy, z0 + dz))

    # Oval walnut plaque, its front edge rounded over.
    rings = []
    for dx, k in ((0.0, 1.0), (0.03, 1.0), (0.045, 0.93), (0.05, 0.82)):
        rings.append([tuple(W(dx, -0.15 + 0.34 * k * math.sin(a), 0.24 * k * math.cos(a))) for a in (i * math.tau / 28 for i in range(28))])
    finish(new_obj('plaque', loft(rings, True, True)), 'in_wood', '#4a2e1c', 'wood', group=group)

    # Neck and head: lofted cross-sections, seeded colours, smoothed.
    centres = []
    for i, ((dx, dy), w, h) in enumerate(SPINE):
        dz = TURN * max(0.0, dx - 0.25)
        centres.append(W(dx, dy, dz))
    rings, seeds, cols = [], [], []
    eye_ring = 6
    eyes = []
    for i, c in enumerate(centres):
        (_, _), w, h = SPINE[i]
        t = (centres[min(i + 1, len(centres) - 1)] - centres[max(i - 1, 0)]).normalized()
        Z = Vector((0, 0, 1))
        N = Z.cross(t).normalized() if sx > 0 else t.cross(Z).normalized()
        if N.y < -0.2 or (N.x * sx > 0.5 and i < 5):  # keep "top" toward the back of the neck / top of head
            N = -N
        ring = []
        for k in range(SEGS):
            a = k * math.tau / SEGS
            ca, sa = math.cos(a), math.sin(a)
            wj = w * (1 - 0.22 * max(0.0, -sa)) if i >= 5 else w  # narrower jaw under the skull
            hj = h * (1.08 if (i >= 5 and sa > 0) else 1.0)
            p = c + Z * wj * ca + N * hj * sa
            ring.append(tuple(p))
            # whitetail markings
            col = mix(HIDE, HIDE_DK, max(0.0, sa) * (0.55 if i >= 5 else 0.25))
            if 4 <= i <= 5 and sa < -0.55 and abs(ca) < 0.6:
                col = WHITE  # throat patch
            if i >= 8 and sa < -0.3:
                col = WHITE  # chin and lower lip
            if i >= 8 and sa > 0.4:
                col = MUZZLE_TOP
            if i == 10:
                col = mix(WHITE, MUZZLE_TOP, max(0.0, sa)) if sa < 0.7 else MUZZLE_TOP  # band behind the nose
            if i >= 11:
                col = NOSE
            seeds.append(p)
            cols.append(col)
        rings.append(ring)
        if i == eye_ring:
            for s in (-1, 1):
                eyes.append(c + Z * w * 0.9 * s + N * h * 0.32 + t * 0.005)
    # eye rings: pale hide round each eye
    for e in eyes:
        for k in range(10):
            a = k * math.tau / 10
            seeds.append(e + Vector((math.cos(a) * 0.026 * 0.3, math.sin(a) * 0.026, math.cos(a) * 0.026)))
            cols.append(CREAM)
    head = new_obj('deer_head', loft(rings, False, True))
    _smooth(head, 1)
    finish(head, 'in_fur', _paint_from(head, seeds, cols), 'fur', group=group)
    _smooth_shade(head)

    for e in eyes:
        o = finish(new_obj('eye', uv_sphere(tuple(e), 0.017, 12, 8)), 'in_eye', '#0b0807', None, group=group, var=0, rough=0.08)
        _smooth_shade(o)

    # Ears: cupped leaves, up and back and out, pale inside.
    c5 = centres[5]
    for s in (-1, 1):
        base = c5 + Vector((-0.01 * sx, 0.085, 0.06 * s))
        d = Vector((-0.28 * sx, 0.78, 0.62 * s)).normalized()
        across = d.cross(Vector((sx, 0, 0))).normalized()
        face = across.cross(d).normalized()
        if face.x * sx < 0:
            face = -face
        rings, seeds, cols = [], [], []
        L = 0.18
        for j in range(9):
            t = j / 8
            wdt = 0.062 * math.sin(math.pi * (0.12 + 0.88 * t)) ** 0.75 + 0.004
            cup = 0.012 * math.sin(math.pi * t)
            ring = []
            for k in range(10):
                a = k * math.tau / 10
                ca, sa = math.cos(a), math.sin(a)
                p = base + d * (L * t) + across * wdt * ca + face * (0.008 * sa - cup * (1 - ca * ca))
                ring.append(tuple(p))
                seeds.append(p)
                cols.append(mix(CREAM, WHITE, 0.3) if sa > 0.2 and abs(ca) < 0.8 else (HIDE_DK if t > 0.85 else HIDE))
            rings.append(ring)
        ear = new_obj('ear', loft(rings, True, True))
        _smooth(ear, 1)
        finish(ear, 'in_fur', _paint_from(ear, seeds, cols), 'fur', group=group)
        _smooth_shade(ear)

    # Antlers: burr, curved main beam with three points up off it, and a brow tine.
    for s in (-1, 1):
        def A(dx, dy, dz):
            return W(dx, dy, dz * s + TURN * max(0.0, dx - 0.25))
        beam = _catmull([A(0.31, 0.19, 0.045), A(0.295, 0.27, 0.11), A(0.315, 0.35, 0.19), A(0.37, 0.41, 0.24),
                         A(0.45, 0.44, 0.245), A(0.53, 0.44, 0.195), A(0.585, 0.415, 0.13)], 4)
        root = beam[0]
        tubes = [_tube(beam, 0.021, 0.006, 8)]
        n = len(beam)
        for tpar, ln, lean in ((0.13, 0.06, 0.6), (0.36, 0.13, 0.22), (0.55, 0.15, 0.15), (0.74, 0.10, 0.25)):
            p = beam[int(tpar * (n - 1))]
            tip = p + Vector((lean * sx, 1.0, -0.12 * s)).normalized() * ln
            mid = p.lerp(tip, 0.5) + Vector((0.012 * sx, 0, 0.01 * s))
            tubes.append(_tube(_catmull([p, mid, tip], 3), 0.013 if tpar > 0.2 else 0.011, 0.0035, 7))
        burr = lib.cylinder(tuple(root + Vector((-0.004 * sx, -0.01, 0))), tuple(root + Vector((0.004 * sx, 0.012, 0))), 0.03, segs=10)
        for bm_ in tubes + [burr]:
            o = new_obj('antler', bm_)

            def ant(p, nrm, root=root):
                f = min(1.0, (Vector(p) - root).length / 0.32)
                return mix(hexc('#5d4a36'), hexc('#e9dfc8'), f ** 0.7)
            finish(o, 'in_antler', ant, None, group=group, rough=0.45)
            _smooth_shade(o)
