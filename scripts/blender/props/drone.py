"""Haw's orange quadcopter for the drone game, modelled in Blender.

Contract with src/games/drone/DroneVisuals.tsx (buildDrone): nose along -z, model
units as before (motors at x +-0.16, z +-0.15, prop hubs at y 0.047, blades 0.085 m
radius) because the game scales it by DRONE_SCALE. Named nodes the code looks up:
  body          everything that doesn't move (one mesh, materials shell/dark/metal/lens)
  prop_0..3     one per ARMS entry (FR, FL, BR, BL), origin on the motor axis, spin about y
  nav_0..3      nav light lenses under the motors (code gives them glowing materials)
  stripe        the light strip on the battery, strobe = the white beacon on the antenna

usage: python scripts/blender/props/drone.py public/models/props/drone.glb [preview.png]
"""
import os
import sys
import math

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import bpy  # noqa: E402
from mathutils import Vector  # noqa: E402
from lib import (P, reset, mix, hexc, smoothstep, fbm, material, new_obj, empty, paint, subsurf, solidify,  # noqa: E402
                 loft, sheet, uv_sphere, cylinder, join, export, preview, tri_count)

OUT = os.environ.get('PROPS_OUT') or (sys.argv[-2] if sys.argv[-1].endswith('.png') else sys.argv[-1])
PREVIEW = sys.argv[-1] if sys.argv[-1].endswith('.png') and bpy.app.background else None

ARMS = [(1, -1), (-1, -1), (1, 1), (-1, 1)]  # FR, FL, BR, BL; -z is the nose
ORANGE = hexc('#e8792b')
DARK = hexc('#25292e')
CARBON = hexc('#17191c')
GREY = hexc('#3a3f45')


def superellipse_ring(cx, cy, z, hw, hh, n=2.6, segs=32, top_scale=1.0, bot_scale=1.0):
    ring = []
    for k in range(segs):
        a = k / segs * 2 * math.pi
        c, s = math.cos(a), math.sin(a)
        r = (abs(c) ** n + abs(s) ** n) ** (-1 / n)
        y = s * hh * r * (top_scale if s > 0 else bot_scale)
        ring.append((cx + c * hw * r, cy + y, z))
    return ring


def body_top(z):
    """Height of the top shell at z (same formulas as body())."""
    t = (z + 0.15) / 0.29
    nose = smoothstep(0.0, 0.3, t)
    tail = smoothstep(1.0, 0.82, t)
    hh = 0.006 + 0.026 * nose ** 0.7 * (0.65 + 0.35 * tail)
    return 0.006 + 0.01 * t + hh * 1.15


def body():
    """Fuselage: a rounded wedge, nose low and narrow, wider at the back."""
    rings = []
    N = 26
    for i in range(N + 1):
        t = i / N  # 0 nose .. 1 tail
        z = -0.15 + t * 0.29
        nose = smoothstep(0.0, 0.3, t)
        tail = smoothstep(1.0, 0.82, t)
        hw = 0.01 + 0.066 * nose ** 0.8 * (0.6 + 0.4 * tail)
        hh = 0.006 + 0.026 * nose ** 0.7 * (0.65 + 0.35 * tail)
        cy = 0.006 + 0.01 * t
        rings.append(superellipse_ring(0, cy, z, hw, hh, 2.4, 32, 1.15, 0.85))
    o = new_obj('fuselage', loft(rings))
    subsurf(o, 2)

    def col(p, n):
        mid = 0.005 + 0.01 * (p.z + 0.15) / 0.29
        c = ORANGE if p.y > mid else DARK
        if abs(p.y - mid) < 0.0025:
            c = hexc('#121417')  # panel seam round the waist
        g = 0.96 + 0.08 * fbm(p.x * 60, p.y * 60, p.z * 60)
        return tuple(x * g for x in c)
    paint(o, col)
    return o


def battery():
    rings = [superellipse_ring(0, 0.044, z, 0.03, 0.012, 4, 24) for z in (-0.01, 0.1)]
    o = new_obj('battery', loft(rings))
    subsurf(o, 1)

    def col(p, n):
        c = GREY
        if n.y > 0.6 and (math.sin(p.z * 260) > 0.85):  # grip ridges
            c = hexc('#2c3035')
        return c
    paint(o, col)
    return o


def arm(sx, sz):
    """Tapered arm from the body out to the motor, flattened top to bottom."""
    mx, mz = sx * 0.16, sz * 0.15
    a = Vector((sx * 0.045, 0.006, sz * 0.03))
    b = Vector((mx, 0.006, mz))
    d = (b - a).normalized()
    side = d.cross(Vector((0, 1, 0))).normalized()
    rings = []
    N = 10
    for i in range(N + 1):
        t = i / N
        c = a.lerp(b, t)
        c.y += 0.01 * math.sin(math.pi * t) * 0.3
        hw = 0.013 - 0.004 * t
        hh = 0.008 - 0.002 * t
        ring = []
        for k in range(16):
            ang = k / 16 * 2 * math.pi
            cc, ss = math.cos(ang), math.sin(ang)
            r = (abs(cc) ** 3 + abs(ss) ** 3) ** (-1 / 3)
            ring.append(tuple(c + side * cc * hw * r + Vector((0, ss * hh * r, 0))))
        rings.append(ring)
    o = new_obj('arm', loft(rings))
    subsurf(o, 1)
    paint(o, lambda p, n: CARBON if math.hypot(p.x, p.z) < 0.19 else ORANGE)
    return o


def motor(sx, sz):
    mx, mz = sx * 0.16, sz * 0.15
    parts = []
    mount = new_obj('mount', cylinder((mx, -0.004, mz), (mx, 0.012, mz), 0.022, 0.022, 20))
    paint(mount, lambda p, n: CARBON)
    bell = new_obj('bell', cylinder((mx, 0.012, mz), (mx, 0.032, mz), 0.019, 0.017, 24))
    cx, cz = mx, mz

    def bell_col(p, n):
        ang = math.atan2(p.z - cz, p.x - cx)
        slot = math.sin(ang * 9) > 0.55 and 0.018 < p.y < 0.03 and abs(n.y) < 0.5
        return hexc('#0d0e10') if slot else hexc('#5d656d')
    paint(bell, bell_col)
    cap = new_obj('cap', cylinder((mx, 0.032, mz), (mx, 0.037, mz), 0.012, 0.009, 16))
    paint(cap, lambda p, n: ORANGE)
    shaft = new_obj('shaft', cylinder((mx, 0.04, mz), (mx, 0.05, mz), 0.004, 0.004, 8))
    paint(shaft, lambda p, n: hexc('#c8ccd0'))
    parts += [mount, bell, cap, shaft]
    # a short landing leg under each motor, rubber foot
    foot = Vector((mx * 1.01, -0.042, mz * 1.01))
    leg = new_obj('leg', cylinder((mx, -0.004, mz), tuple(foot + Vector((0, 0.008, 0))), 0.007, 0.0045, 10))
    paint(leg, lambda p, n: CARBON)
    pad = new_obj('foot', uv_sphere(tuple(foot), 0.009, 10, 6, (1, 0.7, 1)))
    paint(pad, lambda p, n: hexc('#0b0b0b'))
    parts += [leg, pad]
    return parts


def prop(i, sx, sz):
    """Two curved, twisted blades around the origin (moved to the hub after)."""
    root = empty(f'prop_{i}', at=(sx * 0.16, 0.047, sz * 0.15))
    parts = []
    spin = -1 if (sx * sz) > 0 else 1  # neighbours counter-rotate: mirror the twist
    for b in (0, 1):
        def blade(u, v, b=b):
            r = 0.01 + u * 0.075
            chord = 0.016 * (1.1 - 0.5 * u) * (1 - 0.6 * u ** 4)
            sweep = 0.012 * u * u  # swept-back tip
            c = (v - 0.5) * chord
            twist = (0.35 - 0.25 * u) * spin
            ang = b * math.pi
            x = r
            z = c * math.cos(twist) + sweep
            y = c * math.sin(twist) + 0.004 * u
            ca, sa = math.cos(ang), math.sin(ang)
            return (x * ca - z * sa, y, x * sa + z * ca)
        o = new_obj('blade', sheet(blade, 14, 3))
        solidify(o, 0.0022, 0)
        paint(o, lambda p, n: ORANGE if math.hypot(p.x, p.z) > 0.074 else hexc('#1e2125'))
        parts.append(o)
    hub = new_obj('hub', cylinder((0, -0.004, 0), (0, 0.006, 0), 0.011, 0.008, 16))
    paint(hub, lambda p, n: hexc('#1e2125'))
    parts.append(hub)
    o = join(parts, f'prop_{i}_mesh')
    o.data.materials.append(material('prop', rough=0.45))
    # built around the world origin: hang it under the hub empty without moving it
    o.parent = root
    return root


def gimbal():
    parts = []
    yoke = new_obj('yoke', cylinder((0, -0.012, -0.12), (0, -0.032, -0.125), 0.016, 0.012, 16))
    paint(yoke, lambda p, n: DARK)
    ball = new_obj('cam', uv_sphere((0, -0.034, -0.13), 0.022, 20, 14, (1.15, 1, 1)))
    paint(ball, lambda p, n: hexc('#1b1e22'))
    ring = new_obj('lensring', cylinder((0, -0.034, -0.143), (0, -0.034, -0.156), 0.017, 0.016, 24))
    paint(ring, lambda p, n: hexc('#8d949b'))
    parts += [yoke, ball, ring]
    lens = new_obj('lens', cylinder((0, -0.034, -0.153), (0, -0.034, -0.159), 0.0125, 0.0125, 24))
    paint(lens, lambda p, n: hexc('#0d1a2a'))
    lens.data.materials.append(material('lens', rough=0.05, metal=0.6, emissive=(0.02, 0.07, 0.2), strength=0.6))
    return parts, lens


def antennas():
    """Two short stubby antennas folded back off the rear corners (out of the chase camera's way)."""
    parts = []
    for sx in (-1, 1):
        a = new_obj('ant', cylinder((sx * 0.04, 0.02, 0.13), (sx * 0.055, 0.03, 0.175), 0.0035, 0.003, 8))
        paint(a, lambda p, n: CARBON)
        parts.append(a)
    return parts


def top_details():
    """A white chevron on the top shell pointing at the nose, a rounded rear vent and two
    white headlights, so you can tell which way is forward from the chase camera."""
    parts = []
    # chevron: two bars meeting at the front
    for sx in (-1, 1):
        a, b = (0, -0.095), (sx * 0.032, -0.06)
        bar = new_obj('chev', cylinder((a[0], body_top(a[1]) + 0.0005, a[1]), (b[0], body_top(b[1]) - 0.001, b[1]), 0.0045, 0.0045, 10))
        paint(bar, lambda p, n: hexc('#f4f1e8'))
        parts.append(bar)
    vent = rings = [superellipse_ring(0, 0.03, z, 0.026, 0.006, 4, 24) for z in (0.122, 0.142)]
    vent = new_obj('vent', loft(rings))
    subsurf(vent, 1)
    paint(vent, lambda p, n: hexc('#101214') if math.sin(p.x * 900) > 0 else hexc('#262a2f'))
    parts.append(vent)
    for sx in (-1, 1):
        led = new_obj('headlight', uv_sphere((sx * 0.03, 0.013, -0.134), 0.006, 12, 8, (1.4, 0.8, 1)))
        paint(led, lambda p, n: (1.0, 0.95, 0.8))
        parts.append(led)
    # belly: a lighter sensor pad so the underside isn't one black blob
    pad = new_obj('pad', cylinder((0, -0.012, 0.02), (0, -0.0175, 0.02), 0.03, 0.028, 24))
    paint(pad, lambda p, n: hexc('#6b737b') if n.y > -0.9 else hexc('#3d434a'))
    parts.append(pad)
    return parts


def main():
    reset('props_drone')
    root = empty('drone')
    static = [body(), battery()] + antennas() + top_details()
    for sx, sz in ARMS:
        static.append(arm(sx, sz))
        static += motor(sx, sz)
    gparts, lens = gimbal()
    static += gparts
    for sx in (-1, 1):  # front obstacle sensor pair (shows which way is forward)
        s = new_obj('sensor', cylinder((sx * 0.016, 0.02, -0.128), (sx * 0.016, 0.02, -0.142), 0.0065, 0.0065, 16))
        paint(s, lambda p, n: hexc('#06080a') if n.z < -0.9 else hexc('#202326'))
        static.append(s)
    b = join(static, 'body')
    b.data.materials.append(material('shell', rough=0.35))
    b.parent = root
    lens.name = 'lens'
    lens.parent = root
    for i, (sx, sz) in enumerate(ARMS):
        pr = prop(i, sx, sz)
        pr.rotation_euler = (0, 0, math.radians(25 + i * 47))  # parked at different angles
        pr.parent = root
        nav = new_obj(f'nav_{i}', uv_sphere((sx * 0.16 * 0.82, -0.006, sz * 0.15 * 0.82), 0.008, 10, 6, (1, 0.6, 1.4)))
        paint(nav, lambda p, n, f=sz < 0: (1.0, 0.1, 0.05) if f else (0.1, 0.9, 0.2))
        nav.data.materials.append(material('nav', rough=0.2, emissive=(1, 1, 1), strength=0.0))
        nav.parent = root
    stripe = new_obj('stripe', cylinder((-0.024, 0.0565, 0.075), (0.024, 0.0565, 0.075), 0.0035, 0.0035, 8))
    paint(stripe, lambda p, n: (0.1, 0.85, 0.25))
    stripe.data.materials.append(material('stripe', rough=0.3))
    stripe.parent = root
    strobe = new_obj('strobe', uv_sphere((0, 0.058, 0.104), 0.006, 10, 6))
    paint(strobe, lambda p, n: (1, 1, 1))
    strobe.data.materials.append(material('strobe', rough=0.3))
    strobe.parent = root
    for c in root.children_recursive:
        if c.type == 'MESH':
            print(c.name, tri_count(c))
    os.makedirs(os.path.dirname(os.path.abspath(OUT)), exist_ok=True)
    export(OUT)
    print('wrote', OUT)
    if PREVIEW:
        preview(PREVIEW, [root], cols=1, size=640, cam_dir=(0.9, 0.7, -1.0), fit=0.7)
        preview(PREVIEW.replace('.png', '-top.png'), [root], cols=1, size=640, cam_dir=(0.05, 1, 0.02), fit=0.75)


main()
