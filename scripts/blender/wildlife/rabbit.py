"""Cottontail rabbit for the wildlife system: about 0.4 m nose to tail, rigged, clips idle/eat/walk/run.

usage: python scripts/blender/wildlife/rabbit.py out/rabbit.glb [preview.png]
"""
import os
import sys
import math

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from rig import Rig, ellipsoid, limb, wave, reset  # noqa: E402
from quad import tuft_shell  # noqa: E402
sys.path.insert(0, os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', 'props'))
from lib import mix, hexc, vnoise, smoothstep  # noqa: E402

OUT = sys.argv[-2] if sys.argv[-1].endswith('.png') else sys.argv[-1]
PREVIEW = sys.argv[-1] if sys.argv[-1].endswith('.png') else None

FUR = hexc('#8a6f55')
FUR_DK = hexc('#5e4a38')
GREY = hexc('#9a9080')
WHITE = hexc('#efe8dc')
PINK = hexc('#d89a9a')
EYE = hexc('#1a120c')


def fur(p, n):
    c = mix(FUR, GREY, 0.35 * vnoise(p.x * 40, p.y * 40, p.z * 40))
    c = mix(c, FUR_DK, 0.3 * smoothstep(0.3, 0.9, n.y))
    return mix(c, WHITE, smoothstep(-0.2, -0.6, n.y))


def head_col(p, n):
    for sx in (-1, 1):  # big dark eyes on the sides, with a pale ring
        d = math.dist((p.x, p.y, p.z), (sx * 0.045, 0.188, 0.155))
        if d < 0.016:
            return EYE
        if d < 0.022:
            return hexc('#d8c8b0')
    if p.z > 0.19 and abs(p.x) < 0.012 and 0.165 < p.y < 0.18:
        return PINK
    if p.z > 0.17 and p.y < 0.165:
        return WHITE
    return fur(p, n)


def build():
    r = Rig('rabbit')
    r.bone('root', (0, 0.11, -0.02), (0, 0.11, 0.06))
    r.bone('head', (0, 0.15, 0.08), (0, 0.2, 0.13), 'root')
    for s, sd in ((1, 'l'), (-1, 'r')):
        r.bone(f'ear_{sd}', (s * 0.022, 0.215, 0.115), (s * 0.04, 0.31, 0.085), 'head')
        r.bone(f'thigh_{sd}', (s * 0.06, 0.1, -0.07), (s * 0.06, 0.04, -0.05), 'root')
        r.bone(f'foot_{sd}', (s * 0.06, 0.035, -0.08), (s * 0.06, 0.012, 0.0), f'thigh_{sd}')
        r.bone(f'arm_{sd}', (s * 0.035, 0.09, 0.075), (s * 0.035, 0.0, 0.085), 'root')
    r.bone('tail', (0, 0.12, -0.14), (0, 0.15, -0.17), 'root')

    def furry(bone, bm, col, density, ln, fringe=None, seed=1, lie=0.12, front=1.0):
        t = tuft_shell(bm, density, ln, ln if fringe is None else fringe, seed=seed, lie=lie, front=front)
        r.part(bone, bm, col, fur=ln * 0.3)
        r.part(bone, t, col)

    furry('root', ellipsoid((0, 0.125, -0.02), (0.085, 0.09, 0.12), 30, 22,
                            squash=lambda g: g * (1 + 0.12 * max(0.0, -g.z)) + type(g)((0, 0.15 * max(0.0, -g.z) * (g.y > -0.3), 0))), fur,
          6000, 0.02, 0.026, seed=2)
    furry('head', ellipsoid((0, 0.18, 0.135), (0.055, 0.05, 0.065), 22, 16), head_col, 5000, 0.012, 0.018, seed=3, front=0.3)
    r.part('head', ellipsoid((0, 0.163, 0.175), (0.035, 0.028, 0.03), 10, 6), head_col)  # muzzle
    for s, sd in ((1, 'l'), (-1, 'r')):
        def ear_col(p, n, s=s):
            return mix(PINK, FUR, 0.3) if n.z > 0.45 and abs(abs(p.x) - 0.031) < 0.012 else mix(fur(p, n), FUR_DK, smoothstep(0.29, 0.31, p.y))
        r.part(f'ear_{sd}', ellipsoid((s * 0.031, 0.262, 0.1), (0.018, 0.055, 0.008), 10, 8,
                                     squash=lambda g: g * (1.0 - 0.25 * max(0.0, g.y))), ear_col)
        furry(f'thigh_{sd}', ellipsoid((s * 0.064, 0.075, -0.06), (0.038, 0.056, 0.068), 14, 10), fur, 6000, 0.016, seed=4 + s)
        r.part(f'foot_{sd}', ellipsoid((s * 0.062, 0.014, -0.035), (0.02, 0.014, 0.058), 8, 6), lambda p, n: mix(fur(p, n), WHITE, 0.5))
        r.part(f'arm_{sd}', limb([(s * 0.035, 0.09, 0.075), (s * 0.034, 0.04, 0.08), (s * 0.033, 0.012, 0.088)], [0.018, 0.014, 0.013], 7),
               lambda p, n: mix(fur(p, n), WHITE, 0.4))
    furry('tail', ellipsoid((0, 0.135, -0.155), (0.03, 0.028, 0.026), 10, 8), lambda p, n: WHITE, 12000, 0.016, seed=9, lie=0.6)
    return r.build()


def clips(r):
    def idle(t):
        twitch = 0.05 * max(0.0, wave(t * 4)) if t < 0.5 else 0.0
        return {'root': {'rot': ('x', 0.0), 'loc': (0, 0.003 * wave(t * 2), 0)},
                'head': [('x', -0.05 + twitch * 0.4), ('y', 0.15 * wave(t, 0.2))],
                'ear_l': ('z', 0.08 * wave(t, 0.1)), 'ear_r': ('z', -0.08 * wave(t, 0.35))}

    def eat(t):
        chew = 0.04 * wave(t * 4)
        return {'root': {'rot': ('x', 0.12), 'loc': (0, -0.01, 0)},
                'head': ('x', 0.8 + chew), 'ear_l': ('x', -0.25), 'ear_r': ('x', -0.25),
                'arm_l': ('x', -0.1), 'arm_r': ('x', -0.1)}

    def hop(height, stretch):
        def f(t):
            air = max(0.0, math.sin(t * 2 * math.pi)) if t < 0.5 else 0.0  # airborne in the first half
            push = wave(t)
            return {'root': {'rot': ('x', -0.18 * push * stretch), 'loc': (0, height * air, 0)},
                    'head': ('x', 0.12 * push * stretch),
                    'thigh_l': ('x', 0.7 * push * stretch), 'thigh_r': ('x', 0.7 * push * stretch),
                    'foot_l': ('x', 0.4 * max(0.0, push) * stretch), 'foot_r': ('x', 0.4 * max(0.0, push) * stretch),
                    'arm_l': ('x', -0.6 * wave(t, 0.25) * stretch), 'arm_r': ('x', -0.6 * wave(t, 0.25) * stretch),
                    'ear_l': ('x', -0.35 * air - 0.1), 'ear_r': ('x', -0.35 * air - 0.1),
                    'tail': ('x', -0.3 * air)}
        return f
    return [r.clip('idle', 2.0, idle), r.clip('eat', 1.5, eat), r.clip('walk', 0.55, hop(0.035, 0.6)), r.clip('run', 0.32, hop(0.07, 1.0))]


if __name__ == '__main__':
    reset('wild_rabbit')
    r = build()
    r.texture('fur', tile=0.06, strength=0.9)
    print('rabbit tris', r.tris())
    acts = clips(r)
    r.export(OUT, acts)
