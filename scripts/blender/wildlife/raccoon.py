"""Raccoon for the wildlife system: about 0.8 m nose to tail tip, hunched, black mask, ringed tail.

usage: python scripts/blender/wildlife/raccoon.py out/raccoon.glb
"""
import os
import sys
import math

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from rig import Rig, reset  # noqa: E402
from quad import Spec, build, clips  # noqa: E402
sys.path.insert(0, os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', 'props'))
from lib import mix, hexc, vnoise, smoothstep  # noqa: E402

GREY = hexc('#a19c92')
DARK = hexc('#2e2b28')
PALE = hexc('#d9d4c8')
BROWN = hexc('#8c8070')

S = Spec(body_len=0.32, hip_h=0.27, chest_h=0.21, body_r=(0.13, 0.125), leg_r=0.028, head_r=(0.08, 0.065, 0.07),
         snout=(0.065, 0.034), neck=0.07, head_up=0.03, ear=(0.045, 0.03, 0.012), ear_tilt=0.35,
         tail=(0.26, 0.055, 0.045), tail_droop=0.35, gait='trot', walk_s=0.95, run_s=0.45, stride=0.45,
         chest_k=-0.12, fur=0.014, detail=2.2, cheek_ruff=0.05, belly_fringe=0.05, tufts=3500, tuft_len=0.04, paw_k=0.75)


def fur(p, n):
    c = mix(GREY, BROWN, 0.4 * vnoise(p.x * 30, p.y * 30, p.z * 30))
    c = mix(c, hexc('#5e5a54'), 0.3 * smoothstep(0.5, 0.95, n.y))   # darker along the back
    return mix(c, PALE, 0.35 * smoothstep(-0.2, -0.7, n.y))


def head(p, n):
    hy, hz = S.chest_h + S.head_up, S.body_len / 2 + S.neck
    dx, dy = abs(p.x), p.y - hy
    # the bandit mask across the eyes, white brows and cheeks, dark eye beads
    if 0.024 < dx < 0.05 and abs(dy - 0.008) < 0.009 and p.z > hz + 0.03:
        return hexc('#0e0c0a')
    if dy > -0.025 and dy < 0.028 and p.z > hz + 0.01 and dx < 0.07:
        if dy > 0.018:
            return PALE
        return DARK
    if dy < -0.02 and p.z > hz:
        return PALE
    return fur(p, n)


def tail(p, n):
    # rings: count along the distance from the rump
    d = math.hypot(p.y - S.hip_h, p.z + S.body_len / 2)
    return DARK if math.sin(d * 75) > 0.1 else mix(GREY, PALE, 0.4)


COL = {'body': fur, 'head': head, 'snout': lambda p, n: mix(PALE, GREY, 0.2), 'nose': lambda p, n: DARK,
       'ear': lambda p, n: PALE if n.z > 0.3 else DARK, 'tail': tail, 'leg': lambda p, n: mix(DARK, GREY, 0.3) if p.y > 0.08 else DARK,
       'paw': lambda p, n: DARK}

if __name__ == '__main__':
    reset('wild_raccoon')
    r = build(Rig('raccoon'), S, COL)
    r.texture('fur', tile=0.09, strength=1.0)
    print('raccoon tris', r.tris())
    r.export(sys.argv[-1], clips(r, S))
