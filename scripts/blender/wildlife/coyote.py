"""Coyote for the wildlife system: about 1.15 m nose to tail tip, slim, big ears, bushy black-tipped tail.
Clips idle/eat/walk/run (gallop).

usage: python scripts/blender/wildlife/coyote.py out/coyote.glb
"""
import os
import sys

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from rig import Rig, reset  # noqa: E402
from quad import Spec, build, clips  # noqa: E402
sys.path.insert(0, os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', 'props'))
from lib import mix, hexc, vnoise, smoothstep  # noqa: E402

TAN = hexc('#a88a64')
GREY = hexc('#8a8074')
CREAM = hexc('#e6dcc8')
DARK = hexc('#2e2822')

S = Spec(body_len=0.46, hip_h=0.5, chest_h=0.5, body_r=(0.1, 0.13), leg_r=0.03, head_r=(0.08, 0.072, 0.09),
         snout=(0.13, 0.042), neck=0.13, head_up=0.12, ear=(0.09, 0.04, 0.012), ear_tilt=0.15, chest_k=0.3,
         tail=(0.38, 0.06, 0.055), tail_droop=1.3, gait='gallop', walk_s=0.85, run_s=0.42, stride=0.55)


def fur(p, n):
    c = mix(TAN, GREY, 0.45 * vnoise(p.x * 18, p.y * 18, p.z * 18))
    c = mix(c, hexc('#5a5046'), 0.4 * smoothstep(0.6, 0.98, n.y))   # grizzled saddle
    return mix(c, CREAM, smoothstep(-0.3, -0.75, n.y))


def head(p, n):
    hy, hz = S.chest_h + S.head_up, S.body_len / 2 + S.neck
    if abs(abs(p.x) - 0.035) < 0.01 and abs(p.y - hy - 0.015) < 0.009 and p.z > hz + 0.03:
        return hexc('#1a140e')
    return mix(fur(p, n), CREAM, smoothstep(-0.2, -0.6, n.y))


def tail(p, n):
    tip = smoothstep(0.24, 0.3, -(p.z + 0.25)) if p.y < 0.35 else 0.0
    return mix(fur(p, n), DARK, tip)


COL = {'body': fur, 'head': head, 'snout': lambda p, n: mix(TAN, CREAM, 0.4 + 0.5 * (n.y < -0.2)), 'nose': lambda p, n: DARK,
       'ear': lambda p, n: mix(CREAM, TAN, 0.4) if n.z > 0.4 else TAN, 'tail': tail,
       'leg': lambda p, n: mix(TAN, CREAM, 0.3), 'paw': lambda p, n: mix(TAN, DARK, 0.3)}

if __name__ == '__main__':
    reset('wild_coyote')
    r = build(Rig('coyote'), S, COL)
    print('coyote tris', r.tris())
    r.export(sys.argv[-1], clips(r, S))
