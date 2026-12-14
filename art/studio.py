"""Bake one byte of soft ambient visibility per exported car vertex.
Run after art/car.py with the same Blender Python distribution.
"""

from pathlib import Path
from struct import unpack_from, iter_unpack
import bpy
from mathutils import Vector
from mathutils.bvhtree import BVHTree
from math import sqrt, cos, sin, pi
import json

root = Path(__file__).resolve().parent.parent
glb = (root / "public" / "mare.glb").read_bytes()
size = unpack_from("<I", glb, 12)[0]
data = json.loads(glb[20 : 20 + size])
offset = 28 + size


def read(index, kind="3f"):
    att = data["accessors"][index]
    view = data["bufferViews"][att["bufferView"]]
    start = offset + view.get("byteOffset", 0)
    return iter_unpack("<" + kind, glb[start : start + view["byteLength"]])


points = []
normals = []
triangles = []
for part in ["Coach", "FrontL", "FrontR", "RearL", "RearR"]:
    obj = next(item for item in data["nodes"] if item["name"] == part)
    base = Vector(obj.get("translation", (0, 0, 0)))
    for child in obj["children"]:
        item = data["nodes"][child]
        mesh = data["meshes"][item["mesh"]]["primitives"][0]
        k = len(points)
        points.extend(Vector(pt) + base for pt in read(mesh["attributes"]["POSITION"]))
        normals.extend(Vector(pt) for pt in read(mesh["attributes"]["NORMAL"]))
        assert data["accessors"][mesh["indices"]]["componentType"] == 5123
        triangles.extend((k + a, k + b, k + c) for a, b, c in read(mesh["indices"], "3H"))

tree = BVHTree.FromPolygons(points, triangles, all_triangles=True)
# A Fibonacci hemisphere for cosine-weighted diffuse light. Capture a
# rolloff in distance to preserve bounced light inside the intakes.
count = 108
dirs = []
for i in range(count):
    f = (i + 0.5) / count
    a = pi * (3 - sqrt(5)) * i
    dirs.append(Vector((sqrt(f) * cos(a), sqrt(f) * sin(a), sqrt(1 - f))))


def visible(p, n):
    light = 0.0
    t = n.orthogonal().normalized()
    b = n.cross(t)
    o = p + n * 0.0024
    for q in dirs:
        d = n * q.z + t * q.x + b * q.y
        r = tree.ray_cast(o, d, 1.42)[3]
        if r is None:
            light += 1.0 if d.y >= 0 else 0.47 + min(0.53, p.y * 1.2)
        else:
            light += min(1, r * 0.75) ** 0.64 * 0.85
    return min(255, round(light / count * 255))


result = bytes(visible(p, n) for p, n in zip(points, normals))
print(len(points), "vertices", len(triangles), "triangles", sum(result) / len(points))
out = root / ".work" / "covers"
out.mkdir(parents=True, exist_ok=True)
(out / "mare.ao").write_bytes(result)
