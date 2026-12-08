"""Virginia opossum for the wildlife system: about 0.75 m with its bare tail, white face, dark ears and legs.
Clips idle/eat/walk/run and dead (playing possum, rolled on its side).

usage: python scripts/blender/wildlife/opossum.py out/opossum.glb
"""
import os
import sys

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from rig import Rig, reset  # noqa: E402
from quad import Spec, build, clips  # noqa: E402
sys.path.insert(0, os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', 'props'))
from lib import mix, hexc, vnoise, smoothstep  # noqa: E402

GREY = hexc('#b3ada3')
DARK = hexc('#2a2624')
WHITE = hexc('#f0ece4')
PINK = hexc('#e2a8a6')

S = Spec(body_len=0.3, hip_h=0.2, chest_h=0.17, body_r=(0.1, 0.095), leg_r=0.02, head_r=(0.055, 0.05, 0.065),
         snout=(0.09, 0.03), neck=0.07, head_up=0.0, ear=(0.035, 0.026, 0.008), ear_tilt=0.3,
         tail=(0.3, 0.025, 0.008), tail_droop=0.55, gait='trot', walk_s=1.0, run_s=0.5, stride=0.45,
         fur=0.01, detail=2.0, tufts=4000, tuft_len=0.035, belly_fringe=0.04, tail_fur=False, paw_k=0.8)


def fur(p, n):
    c = mix(GREY, hexc('#8e887e'), 0.5 * vnoise(p.x * 45, p.y * 45, p.z * 45))
    return mix(c, hexc('#6b665e'), 0.3 * smoothstep(0.5, 0.95, n.y))


def head(p, n):
    hy, hz = S.chest_h + S.head_up, S.body_len / 2 + S.neck
    if abs(abs(p.x) - 0.032) < 0.01 and abs(p.y - hy - 0.012) < 0.01 and p.z > hz + 0.02:
        return hexc('#0e0c0a')
    return WHITE if p.z > hz - 0.02 else mix(WHITE, GREY, 0.5)


COL = {'body': fur, 'head': head, 'snout': lambda p, n: WHITE, 'nose': lambda p, n: PINK,
       'ear': lambda p, n: DARK, 'tail': lambda p, n: mix(DARK, PINK, smoothstep(0.0, 0.12, -(p.z + 0.2))),
       'leg': lambda p, n: DARK, 'paw': lambda p, n: mix(PINK, WHITE, 0.4)}

if __name__ == '__main__':
    reset('wild_opossum')
    r = build(Rig('opossum'), S, COL)
    r.texture('fur', tile=0.08, strength=1.0)
    print('opossum tris', r.tris())
    r.export(sys.argv[-1], clips(r, S, dead=True))
