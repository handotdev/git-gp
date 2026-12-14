"""git.gp • Mare 07. Source dimensions in metres, +X forward, +Z up.
Run with Blender in background or the matching bpy Python distribution.
"""

import bpy, bmesh, math, os
from pathlib import Path
from math import sin, cos, pi, radians
from mathutils import Vector, Matrix
from collections import defaultdict

ROOT = Path(__file__).resolve().parent.parent
bpy.ops.wm.read_factory_settings(use_empty=True)
bpy.context.preferences.filepaths.save_version = 0
scene = bpy.context.scene
scene.unit_settings.system = "METRIC"
scene.render.film_transparent = True
scene.render.resolution_x = 1920
scene.render.resolution_y = 1080
scene.render.resolution_percentage = 100
M = {}


def material(name, col, metal, rough, emit=0):
    m = bpy.data.materials.new(name)
    m.use_nodes = True
    col = tuple((int(col[i : i + 2], 16) / 255) ** 2.2 for i in (0, 2, 4)) + (1,)
    m.diffuse_color = col
    p = m.node_tree.nodes.get("Principled BSDF")
    p.inputs["Base Color"].default_value = col
    p.inputs["Metallic"].default_value = metal
    p.inputs["Roughness"].default_value = rough
    if emit:
        p.inputs["Emission Color"].default_value = col
        p.inputs["Emission Strength"].default_value = emit
    m.use_backface_culling = False
    M[name] = m
    return name


red = material("Vermilion", "fb3214", 0.23, 0.205)
top = material("Flame", "ff5220", 0.2, 0.21)
wine = material("Oxblood", "8c120d", 0.29, 0.32)
carbon = material("Carbon", "161c20", 0.31, 0.365)
black = material("Rubber", "121517", 0.015, 0.68)
rubber = material("Slick", "20262a", 0.02, 0.625)
dark = material("Arches", "060b0d", 0.18, 0.51)
jade = material("Petrol", "09302b", 0.43, 0.25)
steel = material("Titanium", "9ea8a4", 0.84, 0.25)
gold = material("Magnesium", "efa74d", 0.72, 0.235)
cream = material("Porcelain", "fff5d8", 0.22, 0.22)
ink = material("Lettering", "fff9de", 0.03, 0.315, 0.18)
acid = material("Signal", "d5ff48", 0.13, 0.25, 0.35)
glass = material("Visor", "19626c", 0.78, 0.095)
light = material("Rain", "ff3418", 0.26, 0.29, 3.5)
MESH = defaultdict(lambda: [[], [], []])
group = "Coach"
origin = {"Coach": Vector((0, 0, 0))}


def add(mat, vs, fs, smooth=False):
    v, f, s = MESH[group, mat]
    k = len(v)
    o = origin[group]
    v.extend([Vector(q) - o for q in vs])
    f.extend([tuple(i + k for i in face) for face in fs])
    s.extend([smooth] * len(fs))


def grid(mat, rings, wrap=True, cap=True, smooth=True):
    n = len(rings[0])
    z = len(rings)
    fs = []
    for j in range(z - 1):
        for i in range(n if wrap else n - 1):
            a = j * n + i
            b = j * n + (i + 1) % n
            fs.append((a, b, b + n, a + n))
    if cap:
        fs.extend([tuple(reversed(range(n))), tuple(range((z - 1) * n, z * n))])
    add(mat, [q for ring in rings for q in ring], fs, smooth)


def basis(dir):
    z = Vector(dir).normalized()
    x = z.cross(Vector((0, 0, 1)) if abs(z.z) < 0.99 else Vector((0, 1, 0))).normalized()
    return x, z.cross(x)


def cyl(mat, p, q, r, n=10, r2=None):
    a, b = Vector(p), Vector(q)
    x, y = basis(b - a)
    if not r2:
        r2 = r
    R = [x * cos(2 * pi * i / n) + y * sin(2 * pi * i / n) for i in range(n)]
    grid(mat, [[a + d * r for d in R], [b + d * r2 for d in R]])


def line(mat, pts, r, n=9):
    rows = []
    prev = None
    for i, p in enumerate(pts):
        d = (Vector(pts[min(len(pts) - 1, i + 1)]) - Vector(pts[max(0, i - 1)])).normalized()
        if prev is None:
            x, y = basis(d)
        else:
            y = d.cross(prev).normalized()
            x = y.cross(d)
        rows.append([Vector(p) + r * (x * cos(2 * pi * j / n) + y * sin(2 * pi * j / n)) for j in range(n)])
        prev = x
    grid(mat, rows)


def box(mat, p, sz, angle=0, axis="Y"):
    R = Matrix.Rotation(angle, 3, axis)
    a, b, c = [s * 0.5 for s in sz]
    grid(
        mat,
        [
            [Vector(p) + R @ Vector((x, y, z)) for x, y in [(-a, -b), (a, -b), (a, b), (-a, b)]]
            for z in [-c, c]
        ],
        smooth=False,
    )


def oval(mat, c, r, n=20, m=12):
    a, b, d = r
    x, y, z = c
    grid(
        mat,
        [
            [
                (x + cos(2 * pi * i / n) * cos(t) * a, y + sin(2 * pi * i / n) * cos(t) * b, z + d * sin(t))
                for i in range(n)
            ]
            for t in [-1.569 + j * 3.138 / m for j in range(m + 1)]
        ],
    )


def sp(v, p):
    return math.copysign(abs(v) ** p, v)


def loft(mat, sections, n=20, p=0.65):
    # x, y, z, half-width, half-height. A superelliptic transverse section.
    rows = []
    for x, y, z, w, h in sections:
        rows.append(
            [(x, y + w * sp(cos(2 * pi * i / n), p), z + h * sp(sin(2 * pi * i / n), p)) for i in range(n)]
        )
    grid(mat, rows)


def plate(mat, points, z, h):
    grid(mat, [[(x, y, z + a) for x, y in points] for a in (0, h)], smooth=False)


def side(mat, points, y, d):
    grid(mat, [[(x, y + b, z) for x, z in points] for b in (0, d)], smooth=False)


def lathe(mat, xc, yc, zc, profile, n=40):
    rows = [
        [(xc + r * cos(2 * pi * i / n), yc + y, zc + r * sin(2 * pi * i / n)) for i in range(n)]
        for y, r in profile
    ]
    grid(mat, rows, cap=False)


def arc(mat, x, y, z, r, a, b, d, n=22):
    line(
        mat,
        [(x + cos(a + (b - a) * i / n) * r, y, z + sin(a + (b - a) * i / n) * r) for i in range(n + 1)],
        d,
        5,
    )


# Splitter, swept underfloor and tunnel edges.
plate(
    carbon,
    [
        (-2.26, -0.6),
        (-1.85, -0.67),
        (-1.1, -0.8),
        (0.72, -0.83),
        (0.99, -0.36),
        (1.8, -0.15),
        (1.8, 0.15),
        (0.99, 0.36),
        (0.72, 0.83),
        (-1.1, 0.8),
        (-1.85, 0.67),
        (-2.26, 0.6),
    ],
    0.072,
    0.042,
)
loft(
    dark,
    [
        (-2.37, 0, 0.224, 0.585, 0.087),
        (-2.11, 0, 0.195, 0.57, 0.08),
        (-1.48, 0, 0.144, 0.55, 0.07),
        (0.7, 0, 0.12, 0.48, 0.04),
    ],
    12,
    0.28,
)
for i in range(-4, 5):
    side(
        carbon,
        [(-2.435, 0.065), (-2.46, 0.234), (-2.22, 0.271), (-1.57, 0.121), (-1.54, 0.061)],
        i * 0.143 - 0.009,
        0.018,
    )
for s in (-1, 1):
    side(
        jade,
        [(-1.32, 0.10), (-1.05, 0.21), (-0.96, 0.24), (0.65, 0.19), (0.81, 0.068)],
        s * 0.795,
        0.027 * s,
    )
    line(
        top,
        [
            (-1.16, 0.805 * s, 0.137),
            (-0.94, 0.826 * s, 0.157),
            (0.52, 0.826 * s, 0.13),
            (0.76, 0.814 * s, 0.11),
        ],
        0.013,
    )
# Monocoque, rolled cockpit lip and shark-cut engine fairing.
loft(
    red,
    [
        (-2.12, 0, 0.395, 0.18, 0.12),
        (-1.85, 0, 0.418, 0.216, 0.186),
        (-1.21, 0, 0.447, 0.333, 0.27),
        (-0.54, 0, 0.462, 0.437, 0.312),
        (-0.12, 0, 0.47, 0.425, 0.287),
        (0.33, 0, 0.455, 0.366, 0.264),
        (0.99, 0, 0.425, 0.28, 0.207),
        (1.54, 0, 0.356, 0.206, 0.143),
        (2.15, 0, 0.276, 0.139, 0.106),
        (2.45, 0, 0.221, 0.121, 0.103),
        (2.52, 0, 0.207, 0.102, 0.085),
        (2.55, 0, 0.197, 0.061, 0.062),
    ],
    28,
    0.73,
)
loft(
    top,
    [
        (-2.085, 0, 0.534, 0.094, 0.037),
        (-1.73, 0, 0.59, 0.145, 0.1),
        (-1.17, 0, 0.72, 0.19, 0.167),
        (-0.86, 0, 0.791, 0.217, 0.231),
        (-0.53, 0, 0.832, 0.196, 0.283),
        (-0.414, 0, 0.838, 0.184, 0.271),
    ],
    24,
    0.91,
)
side(red, [(-1.955, 0.54), (-1.63, 0.91), (-0.62, 1.04), (-0.56, 0.72), (-1.22, 0.64)], -0.017, 0.034)
side(cream, [(-1.83, 0.76), (-1.62, 0.909), (-0.799, 1.02), (-0.88, 0.95), (-1.46, 0.827)], -0.021, 0.042)
loft(
    carbon,
    [
        (-0.616, 0, 1.044, 0.147, 0.096),
        (-0.5, 0, 1.062, 0.159, 0.103),
        (-0.4, 0, 1.063, 0.146, 0.091),
        (-0.365, 0, 1.056, 0.117, 0.073),
    ],
    20,
    0.8,
)
oval(dark, (-0.365, 0, 1.056), (0.034, 0.109, 0.063))
cyl(steel, (-0.5, 0, 1.127), (-0.5, 0, 1.205), 0.018)
box(acid, (-0.5, 0, 1.2), (0.074, 0.205, 0.042))
# Roof graphic and cockpit tub.
oval(dark, (-0.035, 0, 0.736), (0.45, 0.279, 0.13), 28)
oval(carbon, (-0.15, 0, 0.809), (0.254, 0.245, 0.12), 24)
oval(cream, (-0.062, 0, 0.875), (0.18, 0.179, 0.188), 32)
oval(glass, (-0.002, 0, 0.9), (0.15, 0.184, 0.082), 28)


# Paint follows the crown of the helmet, especially visible on the onboard camera.
def crown(u, v, k=1.0):
    return (-0.062 + k * 0.18 * sin(v) * cos(u), k * 0.179 * sin(u), 0.875 + k * 0.188 * cos(v) * cos(u))


grid(
    red,
    [
        [crown(0.91 * cos(i * pi / 20) * a, 0.91 * sin(i * pi / 20) * a, 1.015) for i in range(40)]
        for a in [0.001, 0.19, 0.4, 0.68, 0.82, 1]
    ],
    cap=False,
)
for u, v, color in [(-0.163, 0.163, jade), (-0.235, -0.194, acid), (0.194, 0.235, acid)]:
    grid(
        color,
        [
            [crown(x, theta, 1.029) for x in [u, (u + v) / 2, v]]
            for theta in [-1.43 + j * 2.43 / 28 for j in range(29)]
        ],
        wrap=False,
        cap=False,
    )
for color, z0, rx, ry, r in [(jade, 0.863, 0.184, 0.18, 0.009), (acid, 0.842, 0.18, 0.177, 0.005)]:
    line(
        color,
        [
            (-0.062 + cos(i * pi / 16) * rx, sin(i * pi / 16) * ry, z0 - 0.021 * cos(i * pi / 16))
            for i in range(33)
        ],
        r,
        6,
    )
for s in (-1, 1):
    cyl(carbon, (-0.048, 0.176 * s, 0.915), (-0.048, 0.191 * s, 0.915), 0.025, 12)
    cyl(steel, (-0.048, 0.19 * s, 0.915), (-0.048, 0.193 * s, 0.915), 0.015, 12)
for s in (-1, 1):
    line(
        carbon,
        [
            (-0.37, 0.267 * s, 0.63),
            (-0.315, 0.285 * s, 0.924),
            (-0.17, 0.272 * s, 0.973),
            (0.104, 0.219 * s, 0.973),
            (0.253, 0.119 * s, 0.964),
            (0.321, 0, 0.95),
        ],
        0.025,
    )
    cyl(steel, (-0.31, 0.278 * s, 0.916), (-0.28, 0.277 * s, 0.941), 0.027)
    # Deep undercut radiators with a white slash and rear cooling gills.
    loft(
        jade,
        [
            (-1.873, 0.23 * s, 0.322, 0.072, 0.076),
            (-1.352, 0.356 * s, 0.345, 0.153, 0.138),
            (-0.915, 0.474 * s, 0.345, 0.241, 0.176),
            (-0.15, 0.494 * s, 0.38, 0.264, 0.192),
            (0.424, 0.532 * s, 0.413, 0.226, 0.174),
            (0.606, 0.53 * s, 0.454, 0.195, 0.139),
        ],
        22,
        0.56,
    )
    loft(
        red,
        [
            (-1.775, 0.235 * s, 0.425, 0.079, 0.064),
            (-1.254, 0.329 * s, 0.456, 0.181, 0.115),
            (-0.798, 0.46 * s, 0.515, 0.237, 0.149),
            (-0.401, 0.51 * s, 0.558, 0.254, 0.153),
            (0.166, 0.545 * s, 0.577, 0.25, 0.144),
            (0.517, 0.555 * s, 0.577, 0.23, 0.131),
            (0.628, 0.55 * s, 0.581, 0.207, 0.117),
        ],
        22,
        0.54,
    )
    loft(
        cream,
        [
            (-1.20, 0.347 * s, 0.454, 0.179, 0.014),
            (-0.81, 0.471 * s, 0.492, 0.232, 0.017),
            (-0.35, 0.516 * s, 0.531, 0.255, 0.028),
            (0.151, 0.564 * s, 0.593, 0.243, 0.033),
            (0.423, 0.579 * s, 0.649, 0.207, 0.022),
        ],
        14,
        0.32,
    )
    loft(dark, [(0.61, 0.555 * s, 0.562, 0.181, 0.104), (0.657, 0.555 * s, 0.567, 0.145, 0.078)], 14, 0.48)
    for i in range(7):
        x = -0.98 + i * 0.091
        box(carbon, (x, (0.426 + i * 0.014) * s, 0.635 + i * 0.011), (0.041, 0.21, 0.029), -0.171)
    line(carbon, [(0.313, 0.307 * s, 0.617), (0.272, 0.61 * s, 0.76), (0.214, 0.683 * s, 0.754)], 0.015)
    oval(red, (0.212, 0.687 * s, 0.782), (0.074, 0.116, 0.049), 12, 6)
    box(carbon, (0.142, 0.688 * s, 0.783), (0.021, 0.176, 0.074))
    box(glass, (0.13, 0.688 * s, 0.783), (0.008, 0.158, 0.057))
cyl(carbon, (0.31, 0, 0.942), (0.45, 0, 0.679), 0.021)
for s in [-1, 1]:
    line(
        cream,
        [
            (0.481, 0.239 * s, 0.671),
            (0.945, 0.182 * s, 0.601),
            (1.567, 0.123 * s, 0.481),
            (2.29, 0.071 * s, 0.339),
            (2.529, 0.06 * s, 0.254),
        ],
        0.016,
        7,
    )

    # Spanwise twist, tucked tips and cambered sections. Thin side fences
    # tie the slotted foils together without hiding the negative space.
    def foil(n, u, v, lift=0):
        # Root to wingtip, leading to trailing edge, offset above skin.
        sweep = 0.164 * u + 0.033 * sin(u * 2.53)
        chord = (0.317 if n == 0 else 0.186) - 0.025 * u
        le = 2.667 - sweep - (0.232 + 0.118 * (n - 1) if n else 0)
        bow = 0.022 * (1 - u) * sin(pi * u)
        z = 0.094 + 0.058 * v * v if not n else 0.137 + 0.064 * (n - 1) + (0.083 - 0.019 * u) * v**1.58
        z += bow - 0.009 * u + 0.019 * n * sin(pi * u * 0.78)
        y = (0.09 + 0.952 * u) * s
        return (le - v * chord, y, z + lift)

    for n in range(4):
        rings = []
        for u in (0, 0.12, 0.28, 0.51, 0.73, 0.86, 0.965, 1):
            profile = [
                (0, -0.009),
                (0.057, 0),
                (0.25, 0.004),
                (0.65, 0.003),
                (1, 0.001),
                (1, -0.008),
                (0.65, -0.015),
                (0.25, -0.024),
                (0.057, -0.019),
            ]
            rings.append([foil(n, u, v, h) for v, h in profile])
        grid(carbon if n < 3 else red, rings)
    for u in (0.118, 0.556, 0.849):
        for n in range(3):
            cyl(jade, foil(n, u, 0.806), foil(n + 1, u, 0.459), 0.012, 5)
            cyl(steel, foil(n, u, 0.783), foil(n, u, 0.783, 0.01), 0.016, 6)
    for u in (0.134, 0.768):
        rows = [[foil(3, x, v, 0.008) for v in (0.08, 0.38, 0.74, 0.99)] for x in (u, u + 0.042)]
        grid(cream, rows, wrap=False, cap=False, smooth=False)
    edge = [foil(0, u, 0.056, 0.004) for u in (0, 0.12, 0.28, 0.51, 0.73, 0.86, 1)]
    line(top, edge, 0.008, 6)
    side(
        red,
        [(1.972, 0.069), (2.495, 0.064), (2.473, 0.124), (2.32, 0.212), (2.106, 0.324), (1.987, 0.315)],
        1.022 * s,
        0.033 * s,
    )
    side(ink, [(2.048, 0.116), (2.117, 0.116), (2.225, 0.25), (2.155, 0.285)], 1.056 * s, 0.003 * s)
    side(carbon, [(1.964, 0.061), (2.487, 0.06), (2.426, 0.089), (1.964, 0.098)], 1.038 * s, 0.034 * s)
    for x, z in ((2.013, 0.267), (2.403, 0.123), (2.314, 0.114)):
        cyl(steel, (x, 1.054 * s, z), (x, 1.061 * s, z), 0.013, 7)
    # Double wishbones, brake ducts, driveshafts.
    for x in (-1.619, 1.578):
        for z in (0.228, 0.519):
            for j in (-1, 1):
                a = (x + j * 0.37, 0.107 * s, z + 0.03)
                if x > 0 and z > 0.4:
                    a = (x - 0.421 + j * 0.235, 0.099 * s, 0.526 - j * 0.062)
                if x < 0 and z > 0.4:
                    a = (x + j * 0.314, 0.129 * s, 0.516 + j * 0.048)
                cyl(carbon, a, (x + j * 0.092, 0.866 * s, z - 0.014), 0.03, 8, 0.022)
                cyl(steel, (x + j * 0.13, 0.754 * s, z), (x + j * 0.092, 0.831 * s, z - 0.013), 0.023)
        cyl(
            steel,
            (x - 0.32 if x > 0 else x + 0.22, 0.125 * s, 0.521),
            (x + 0.035, 0.79 * s, 0.259),
            0.021,
            8,
        )
        cyl(carbon, (x, 0.24 * s, 0.39), (x, 0.889 * s, 0.39), 0.048, 12)
        box(carbon, (x - 0.11, 0.691 * s, 0.415), (0.172, 0.068, 0.274), radians(-9))
        box(red, (x + 0.20, 0.702 * s, 0.371), (0.139, 0.049, 0.145))
# Rear transmission, pyrometer, exhaust and rain lamp.
box(carbon, (-2.112, 0, 0.383), (0.433, 0.315, 0.33))
for s in (-1, 1):
    cyl(steel, (-2.36, 0.127 * s, 0.332), (-2, 0.218 * s, 0.47), 0.023)
    cyl(gold, (-2.32, 0.147 * s, 0.376), (-1.781, 0.38 * s, 0.32), 0.033)
    # Twin swan necks and beam wing.
    side(
        carbon,
        [
            (-2.266, 0.285),
            (-2.34, 0.774),
            (-2.182, 1.049),
            (-2.054, 1.078),
            (-2.154, 0.771),
            (-2.129, 0.417),
        ],
        s * 0.191,
        0.033 * s,
    )
    box(carbon, (-2.312, 0.35 * s, 0.461), (0.194, 0.63, 0.041), -0.28)
    box(red, (-2.389, 0.37 * s, 0.485), (0.05, 0.594, 0.042), -0.28)
cyl(steel, (-2.178, 0, 0.566), (-2.408, 0, 0.592), 0.101, 24, 0.088)
cyl(dark, (-2.41, 0, 0.592), (-2.416, 0, 0.592), 0.074, 24)
box(dark, (-2.343, 0, 0.327), (0.054, 0.127, 0.203))
for i in range(3):
    for j in range(5):
        box(light, (-2.381, (i - 1) * 0.035, 0.265 + j * 0.033), (0.018, 0.026, 0.024))
# Rear wing. The slanted strokes are real geometry on the foil.
box(carbon, (-2.256, 0, 0.861), (0.335, 1.794, 0.072), 0.222)
box(top, (-2.461, 0, 1.044), (0.076, 1.852, 0.277), 0.19)
box(carbon, (-2.498, 0, 1.031), (0.042, 1.655, 0.247), 0.19)
box(red, (-2.326, 0, 1.17), (0.34, 1.803, 0.04), 0.087)
for s in (-1, 1):
    side(
        red,
        [
            (-2.56, 0.797),
            (-2.081, 0.699),
            (-1.991, 0.862),
            (-2.113, 1.101),
            (-2.246, 1.166),
            (-2.539, 1.201),
        ],
        0.875 * s,
        0.061 * s,
    )
    side(ink, [(-2.519, 0.842), (-2.394, 0.809), (-2.153, 1.065), (-2.209, 1.124)], 0.938 * s, 0.006 * s)
    side(carbon, [(-2.522, 0.762), (-2.071, 0.675), (-1.998, 0.749), (-2.557, 0.869)], 0.873 * s, 0.047 * s)
    box(cream, (-2.465, 0.84 * s, 1.046), (0.095, 0.035, 0.266), 0.19)
# Custom single weight motorsport lettering. Local y increases to camera left.
glyph = {
    "C": [[(1, 0.96), (0.18, 0.96), (0, 0.78), (0, 0.18), (0.16, 0.04), (1, 0.04)]],
    "O": [
        [
            (0.18, 0.96),
            (0.8, 0.96),
            (1, 0.77),
            (1, 0.22),
            (0.8, 0.04),
            (0.18, 0.04),
            (0, 0.21),
            (0, 0.79),
            (0.18, 0.96),
        ]
    ],
    "M": [[(0, 0.04), (0, 0.96), (0.5, 0.44), (1, 0.96), (1, 0.04)]],
    "I": [[(0.5, 0.96), (0.5, 0.04)]],
    "T": [[(0, 0.96), (1, 0.96)], [(0.5, 0.96), (0.5, 0.04)]],
    "G": [
        [(1, 0.96), (0.16, 0.96), (0, 0.76), (0, 0.19), (0.16, 0.04), (1, 0.04), (1, 0.47), (0.52, 0.47)]
    ],
    ".": [[(0.25, 0.079), (0.75, 0.079)]],
    "P": [[(0, 0.04), (0, 0.96), (0.84, 0.96), (1, 0.8), (1, 0.62), (0.82, 0.43), (0, 0.43)]],
    "0": [
        [
            (0.18, 0.96),
            (0.8, 0.96),
            (1, 0.77),
            (1, 0.22),
            (0.8, 0.04),
            (0.18, 0.04),
            (0, 0.21),
            (0, 0.79),
            (0.18, 0.96),
        ]
    ],
    "7": [[(0, 0.96), (1, 0.96), (0.4, 0.04)]],
}


def word(text, scale, width, center, pos, stroke):
    widths = [(0.43 if c == "I" else 0.59 if c == " " else 0.32 if c == "." else 1) * width for c in text]
    gap = width * 0.41
    offset = -(sum(widths) + gap * (len(text) - 1)) * 0.5 + center
    for c, w in zip(text, widths):

        def place(pt):
            u, v = pt
            return pos(offset + float(u) * w + (v - 0.5) * 0.21 * scale, (v - 0.5) * scale)

        for chain in glyph.get(c, []):
            for a, b in zip(chain[:-1], chain[1:]):
                dx, dy = (b[0] - a[0]) * w, (b[1] - a[1]) * scale
                dl = math.hypot(dx, dy)
                u = dx / dl * stroke
                v = dy / dl * stroke
                pts = [
                    place((pt[0] + (u * end - v * lr) / w, pt[1] + (v * end + u * lr) / scale))
                    for pt, end, lr in [(a, -0.62, -1), (b, 0.62, -1), (b, 0.62, 1), (a, -0.62, 1)]
                ]
                add(top if c == "." else ink, pts, [(0, 1, 2, 3)])

        offset += w + gap


word("GIT.GP", 0.148, 0.133, 0, lambda x, z: (-2.524 + 0.19 * z, -x, 1.041 + z), 0.019)
for j in (-1, 1):
    # Secondary race numbers face forward on either side of the airbox.
    word("07", 0.143, 0.089, 0.631 * j, lambda x, z: (-2.418 + 0.191 * z, x, 1.038 + z), 0.015)
for j in [-1, 1]:
    for i in range(3):
        X = j * (0.561 + 0.064 * i)
        pts = [
            (-2.525 + 0.19 * dz, -X - dx - dz * 0.21, 1.041 + dz)
            for dx, dz in [(-0.019, -0.072), (0.019, -0.072), (0.019, 0.072), (-0.019, 0.072)]
        ]
        add(ink if i == 0 else top, pts, [(0, 1, 2, 3)])


# Wrap the race number around the tapered nose between both ivory pinstripes.
def nose(x, z):
    f = (1.117 - z - 0.99) / 0.55
    w = 0.28 - 0.074 * f
    height = 0.425 - 0.069 * f + (0.207 - 0.064 * f) * (1 - (abs(x) / w) ** (2 / 0.73)) ** (0.73 / 2)
    return (1.117 - z, x, height + 0.004)


word("07", 0.185, 0.080, 0, nose, 0.014)


# A tiny green-and-ivory calendar crest above the front wing.
def enamel(x, y, lift):
    q = (x - 1.54) / 0.61
    w = 0.206 - 0.067 * q
    z = 0.356 - 0.08 * q + (0.143 - 0.037 * q) * (1 - (abs(y) / w) ** (2 / 0.73)) ** (0.73 / 2)
    return (x, y, z + lift)


grid(
    jade,
    [[enamel(x, y, 0.003) for y in (-0.078, -0.04, 0, 0.04, 0.078)] for x in (1.683, 1.805, 1.927)],
    wrap=False,
    cap=False,
    smooth=False,
)
for row, pattern in enumerate(("1001", "0110", "1011", "0101", "1000", "0010")):
    for col, pixel in enumerate(pattern):
        x = 1.698 + row * 0.036
        y = -0.066 + col * 0.034
        add(
            cream if pixel == "1" else acid,
            [enamel(x + i, y + j, 0.005) for i, j in [(0, 0), (0.031, 0), (0.031, 0.029), (0, 0.029)]],
            [(0, 1, 2, 3)],
        )
for s in (-1, 1):
    for j in range(3):
        side(
            ink,
            [
                (-1.611 + 0.135 * j, 0.778),
                (-1.525 + 0.135 * j, 0.787),
                (-1.348 + 0.135 * j, 0.93),
                (-1.451 + 0.135 * j, 0.919),
            ],
            0.023 * s,
            0.002 * s,
        )
    line(
        carbon, [(-0.352, 0.273 * s, 0.659), (-0.315, 0.286 * s, 0.924), (-0.172, 0.273 * s, 0.974)], 0.034
    )
    for j in range(4):
        x = 0.355 - j * 0.20
        y = 0.77 + min(0.027, j * 0.013) - 0.019 * max(0, j - 1)
        side(
            ink, [(x - 0.093, 0.402), (x, 0.402), (x + 0.098, 0.539), (x + 0.007, 0.539)], s * y, s * 0.006
        )
# Wheel assemblies, export as four independently rotating groups.
for sideSign in [-1, 1]:
    for rear in [False, True]:
        x = -1.619 if rear else 1.578
        w = 0.219 if rear else 0.175
        y = sideSign * (1.119 - w)
        z = 0.397
        group = ("Rear" if rear else "Front") + ("L" if sideSign > 0 else "R")
        origin[group] = Vector((x, y, z))
        lathe(
            rubber,
            x,
            y,
            z,
            [
                (-w, 0.343),
                (-w + 0.006, 0.372),
                (-w + 0.019, 0.391),
                (-w + 0.036, 0.397),
                (0, 0.401),
                (w - 0.036, 0.397),
                (w - 0.019, 0.391),
                (w - 0.006, 0.372),
                (w, 0.343),
            ],
            48,
        )
        for s in [-1, 1]:
            lathe(
                black,
                x,
                y,
                z,
                [(s * w, 0.355), (s * (w + 0.007), 0.329), (s * (w + 0.004), 0.298), (s * w, 0.249)],
                40,
            )
            lathe(
                carbon,
                x,
                y,
                z,
                [
                    (s * (w + 0.001), 0.26),
                    (s * (w + 0.012), 0.242),
                    (s * (w + 0.012), 0.226),
                    (s * (w - 0.059), 0.217),
                ],
                40,
            )
            lathe(steel, x, y, z, [(s * (w + 0.013), 0.236), (s * (w + 0.013), 0.245)], 40)
            lathe(
                ink if s == sideSign else red,
                x,
                y,
                z,
                [(s * (w + 0.011), 0.315), (s * (w + 0.011), 0.324)],
                48,
            )
            lathe(dark, x, y, z, [(s * (w - 0.032), 0.001), (s * (w - 0.031), 0.221)], 26)
            yy = y + s * (w + 0.012)
            cyl(gold, (x, yy - s * 0.088, z), (x, yy + s * 0.004, z), 0.073, 14, 0.047)
            if s == sideSign:
                cyl(steel, (x, yy + 0.004 * s, z), (x, yy + 0.012 * s, z), 0.039, 6)
                cyl(dark, (x, yy + 0.013 * s, z), (x, yy + 0.015 * s, z), 0.024, 8)
                cyl(gold, (x, yy + 0.014 * s, z), (x, yy + 0.019 * s, z), 0.012, 8)
                for i in range(12):
                    a = i * pi / 6
                    cyl(
                        carbon,
                        (x + 0.055 * cos(a), yy - 0.027 * s, z + 0.055 * sin(a)),
                        (x + 0.228 * cos(a + 0.17), yy, z + 0.228 * sin(a + 0.17)),
                        0.022,
                        5,
                        0.012,
                    )
                for i in (0, pi):
                    arc(ink, x, yy, z, 0.347, 0.22 + i, 1.14 + i, 0.015, 10)
                    arc(red, x, yy, z, 0.347, 1.24 + i, 1.59 + i, 0.015, 5)
                    for j in range(4):
                        arc(cream, x, yy, z, 0.347, 1.66 + j * 0.098 + i, 1.72 + j * 0.098 + i, 0.013, 2)
# Data-block construction. One draw per occupied material per part.
roots = {}
for part, o in origin.items():
    parent = bpy.data.objects.new(part, None)
    scene.collection.objects.link(parent)
    parent.location = o
    roots[part] = parent
for (part, mat), (verts, faces, smooth) in MESH.items():
    name = part + "_" + mat
    me = bpy.data.meshes.new(name)
    me.from_pydata(verts, [], faces)
    me.materials.append(M[mat])
    for p, s in zip(me.polygons, smooth):
        p.use_smooth = s
    bm = bmesh.new()
    bm.from_mesh(me)
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces[:])
    bm.to_mesh(me)
    bm.free()
    me.update()
    o = bpy.data.objects.new(name, me)
    scene.collection.objects.link(o)
    o.parent = roots[part]
print("Mare 07", sum(len(m.vertices) for m in bpy.data.meshes), "vertices")
bpy.ops.export_scene.gltf(
    filepath=str(ROOT / "public" / "mare.glb"),
    export_format="GLB",
    export_yup=True,
    export_texcoords=False,
    export_animations=False,
    export_cameras=False,
    export_lights=False,
)
# Studio scene ships with the blend, outside the game asset.
scene.world = bpy.data.worlds.new("Pearl studio")
scene.world.color = (0.24, 0.27, 0.31)


def point(o, v):
    o.rotation_euler = (Vector(v) - o.location).to_track_quat("-Z", "Y").to_euler()


for p, power, size, color in [
    ((3, 2, 7), 960, 6, (1, 0.84, 0.69)),
    ((-3, -4, 5), 860, 5, (1, 0.98, 0.92)),
    ((2, 6, 2.5), 490, 4, (0.54, 0.81, 1)),
]:
    bpy.ops.object.light_add(type="AREA", location=p)
    lamp = bpy.context.object
    lamp.data.energy = power
    lamp.data.shape = "DISK"
    lamp.data.size = size
    lamp.data.color = color
    point(lamp, (0, 0, 0))
bpy.ops.object.camera_add(location=(-8.1, 5.6, 3.5))
scene.camera = bpy.context.object
scene.camera.data.lens = 64
point(scene.camera, (0, 0, 0.44))
scene.render.engine = "CYCLES"
scene.cycles.samples = 32
bpy.ops.wm.save_as_mainfile(filepath=str(ROOT / "art" / "Mare-07.blend"), compress=True)
if os.environ.get("RENDER"):
    scene.render.filepath = str(ROOT / "review" / "Mare-07.png")
    bpy.ops.render.render(write_still=True)
