"""A four-legged animal from a handful of numbers, rigged and animated (raccoon, opossum, coyote).

Bones: root (body, at the middle of the back), head, jaw-less snout part of head, ear_l/ear_r,
tail_0..tail_2, and per leg upper_<leg> / lower_<leg> for legs fl, fr, bl, br.
Clips: idle, eat, walk (four-beat), run (trot or gallop), and optionally dead (rolled on its side).
"""
import math
from mathutils import Vector
from rig import Rig, ellipsoid, limb, cone, wave


class Spec:
    def __init__(self, **kw):
        # sizes in metres
        self.body_len = 0.45      # chest to rump
        self.hip_h = 0.3          # height of the back at the hips
        self.chest_h = 0.28
        self.body_r = (0.1, 0.1)  # half width, half height
        self.leg_r = 0.025
        self.head_r = (0.07, 0.065, 0.08)
        self.snout = (0.08, 0.035)  # length, radius at its base
        self.neck = 0.08          # head forward of the chest
        self.head_up = 0.05       # head above the chest line
        self.ear = (0.04, 0.03, 0.015)  # height, half width, thickness
        self.ear_tilt = 0.2
        self.tail = (0.3, 0.05, 0.03)  # length, radius at root, radius at tip
        self.tail_droop = 0.4      # 0 straight back, 1 hanging down
        self.hunch = 0.0          # rump higher than shoulders
        self.chest_k = 0.12       # how much deeper/wider the chest is than the rump
        self.gait = 'trot'        # trot | gallop
        self.walk_s = 0.9
        self.run_s = 0.45
        self.stride = 0.5         # leg swing, radians
        self.__dict__.update(kw)


def build(r: Rig, s: Spec, col):
    """col: {'body', 'head', 'ear', 'leg', 'tail', 'snout'} -> fn(p, n)."""
    L = s.body_len
    zc, zr = L / 2, -L / 2                     # chest and rump z
    yc, yr = s.chest_h, s.hip_h
    ymid = (yc + yr) / 2
    r.bone('root', (0, ymid, -0.05 * L), (0, ymid, 0.15 * L))
    hz = zc + s.neck
    hy = yc + s.head_up
    r.bone('head', (0, yc + s.body_r[1] * 0.3, zc - 0.02), (0, hy, hz), 'root')
    for sx, sd in ((1, 'l'), (-1, 'r')):
        eb = (sx * s.head_r[0] * 0.6, hy + s.head_r[1] * 0.7, hz - s.head_r[2] * 0.2)
        r.bone(f'ear_{sd}', eb, (eb[0] + sx * s.ear[0] * s.ear_tilt, eb[1] + s.ear[0], eb[2]), 'head')
    # tail: three bones from the rump
    tl, t0, t1 = s.tail
    prev = 'root'
    pts = []
    for k in range(4):
        u = k / 3
        a = s.tail_droop * u * 1.2
        pts.append((0, yr + s.body_r[1] * 0.3 - math.sin(a) * tl * u * 0.8, zr - 0.02 - math.cos(a * 0.6) * tl * u))
    for k in range(3):
        r.bone(f'tail_{k}', pts[k], pts[k + 1], prev)
        prev = f'tail_{k}'
    legs = {}
    for leg, sx, z, top in (('fl', 1, zc - 0.03, yc), ('fr', -1, zc - 0.03, yc), ('bl', 1, zr + 0.06, yr), ('br', -1, zr + 0.06, yr)):
        x = sx * s.body_r[0] * 0.62
        knee = top * 0.5
        back = leg[0] == 'b'
        kz = z + (-0.03 if back else 0.015)
        r.bone(f'upper_{leg}', (x, top - s.body_r[1] * 0.3, z), (x, knee, kz), 'root')
        r.bone(f'lower_{leg}', (x, knee, kz), (x, 0.0, z + (0.01 if back else 0.02)), f'upper_{leg}')
        legs[leg] = (x, top, z, knee, kz, back)

    # ---- meshes ----
    def body_shape(g):
        # rounder chest, a little taper to the rump, back line from chest height to hip height
        return g
    body_bm = ellipsoid((0, ymid, 0), (s.body_r[0], s.body_r[1], L / 2 + s.body_r[0] * 0.4), 18, 12)
    from rig import P  # noqa
    for v in body_bm.verts:
        g = Vector((v.co.x, v.co.z, -v.co.y))
        u = (g.z / (L / 2 + s.body_r[0] * 0.4))  # -1 rump .. 1 chest
        g.y += (yr - yc) * (-u) * 0.5           # back slopes between chest and hips
        k = 1.0 + s.chest_k * u                 # deeper chest
        g.x *= k
        g.y = ymid + (g.y - ymid) * k + (yr - yc) * (-u) * 0.0
        v.co = P(g.x, g.y, g.z)
    r.part('root', body_bm, col['body'])
    # neck: a tube from the chest to the head
    r.part('head', limb([(0, yc + s.body_r[1] * 0.2, zc - 0.03), (0, (yc + hy) / 2 + 0.01, (zc + hz) / 2), (0, hy - 0.01, hz - s.head_r[2] * 0.4)],
                        [s.body_r[0] * 0.65, s.head_r[0] * 0.8, s.head_r[0] * 0.75], 10), col['body'])
    r.part('head', ellipsoid((0, hy, hz), s.head_r, 16, 12), col['head'])
    sl, sr = s.snout
    r.part('head', limb([(0, hy - s.head_r[1] * 0.25, hz + s.head_r[2] * 0.6), (0, hy - s.head_r[1] * 0.35, hz + s.head_r[2] * 0.6 + sl * 0.7),
                         (0, hy - s.head_r[1] * 0.4, hz + s.head_r[2] * 0.6 + sl)], [sr, sr * 0.7, sr * 0.45], 10), col['snout'])
    r.part('head', ellipsoid((0, hy - s.head_r[1] * 0.38, hz + s.head_r[2] * 0.6 + sl + 0.004), (sr * 0.45, sr * 0.38, sr * 0.3), 8, 6), col['nose'])
    for sx, sd in ((1, 'l'), (-1, 'r')):
        eh, ew, et = s.ear
        b = Vector((sx * s.head_r[0] * 0.6, hy + s.head_r[1] * 0.6, hz - s.head_r[2] * 0.2))
        tip = b + Vector((sx * eh * s.ear_tilt, eh, -et))
        r.part(f'ear_{sd}', ellipsoid(tuple((b + tip) / 2), (ew, eh * 0.55, et), 10, 8), col['ear'])
    # tail
    rad = [t0, (t0 + t1) / 2 * 1.1, t1 * 1.1, t1 * 0.6]
    for k in range(3):
        r.part(f'tail_{k}', limb([pts[k], pts[k + 1]], [rad[k], rad[k + 1]], 10), col['tail'])
    # legs
    for leg, (x, top, z, knee, kz, back) in legs.items():
        up_r = s.leg_r * (1.5 if back else 1.25)
        r.part(f'upper_{leg}', limb([(x, top - s.body_r[1] * 0.1, z), (x, knee, kz)], [up_r * 1.4, s.leg_r], 8), col['leg'])
        r.part(f'lower_{leg}', limb([(x, knee, kz), (x, 0.025, z + 0.01)], [s.leg_r, s.leg_r * 0.8], 8), col['leg'])
        r.part(f'lower_{leg}', ellipsoid((x, s.leg_r * 0.8, z + 0.02 + s.leg_r), (s.leg_r * 1.2, s.leg_r * 0.8, s.leg_r * 1.7), 8, 6), col['paw'])
    return r.build()


def clips(r: Rig, s: Spec, dead=False):
    out = []

    def idle(t):
        return {'root': {'rot': ('x', 0.0), 'loc': (0, 0.004 * wave(t * 2), 0)},
                'head': [('y', 0.35 * wave(t, 0.1)), ('x', 0.08 * wave(t * 2, 0.3))],
                'ear_l': ('z', 0.1 * max(0.0, wave(t * 3))), 'ear_r': ('z', -0.1 * max(0.0, wave(t * 3, 0.5))),
                'tail_0': ('y', 0.15 * wave(t)), 'tail_1': ('y', 0.2 * wave(t, 0.1)), 'tail_2': ('y', 0.25 * wave(t, 0.2))}
    out.append(r.clip('idle', 3.0, idle))

    def eat(t):
        return {'root': {'rot': ('x', 0.1), 'loc': (0, -0.01, 0)},
                'head': [('x', 0.95 + 0.06 * wave(t * 3)), ('y', 0.1 * wave(t))],
                'upper_fl': ('x', -0.15), 'upper_fr': ('x', -0.15), 'lower_fl': ('x', 0.15), 'lower_fr': ('x', 0.15),
                'tail_0': ('y', 0.2 * wave(t)), 'tail_1': ('y', 0.2 * wave(t, 0.1))}
    out.append(r.clip('eat', 2.0, eat))

    def gait(phases, swing, bob, lift, tail_up):
        def f(t):
            pose = {'root': {'rot': ('z', 0.03 * wave(t * 2)), 'loc': (0, bob * abs(wave(t)), 0)},
                    'head': ('x', -0.05 + 0.05 * wave(t * 2)),
                    'tail_0': [('x', -tail_up), ('y', 0.12 * wave(t))], 'tail_1': ('y', 0.15 * wave(t, 0.1)), 'tail_2': ('y', 0.18 * wave(t, 0.2))}
            for leg, ph in phases.items():
                w = wave(t, ph)
                # forward swing (negative x) while lifted, the lower leg folds as it comes forward
                pose[f'upper_{leg}'] = ('x', -swing * w)
                fold = max(0.0, math.cos((t + ph) * 2 * math.pi)) * lift
                pose[f'lower_{leg}'] = ('x', fold if leg[0] == 'f' else -fold * 0.8)
            return pose
        return f
    walk = {'bl': 0.0, 'fl': 0.25, 'br': 0.5, 'fr': 0.75}
    out.append(r.clip('walk', s.walk_s, gait(walk, s.stride * 0.6, 0.01, 0.5, 0.1)))
    if s.gait == 'gallop':
        run = {'bl': 0.0, 'br': 0.08, 'fl': 0.45, 'fr': 0.53}
        f = gait(run, s.stride * 1.1, 0.03, 0.9, 0.35)

        def gallop(t):
            p = f(t)
            p['root'] = {'rot': ('x', 0.12 * wave(t, 0.2)), 'loc': (0, 0.04 * max(0.0, wave(t, 0.1)), 0)}
            return p
        out.append(r.clip('run', s.run_s, gallop))
    else:
        run = {'bl': 0.0, 'fr': 0.0, 'br': 0.5, 'fl': 0.5}
        out.append(r.clip('run', s.run_s, gait(run, s.stride, 0.02, 0.8, 0.25)))
    if dead:
        def lie(t):
            return {'root': {'rot': ('z', math.pi / 2), 'loc': (0, -(s.chest_h + s.hip_h) / 2 + s.body_r[0] * 1.05, 0)},
                    'head': [('x', 0.25), ('y', -0.2)],
                    'upper_fl': ('x', -0.5), 'upper_fr': ('x', -0.35), 'upper_bl': ('x', 0.4), 'upper_br': ('x', 0.3),
                    'lower_fl': ('x', 0.6), 'lower_fr': ('x', 0.5), 'lower_bl': ('x', -0.4), 'lower_br': ('x', -0.3),
                    'tail_0': ('x', -0.2), 'tail_1': ('x', 0.1)}
        out.append(r.clip('dead', 1.0, lie))
    return out
