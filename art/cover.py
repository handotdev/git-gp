"""Editorial studio renders for the start screen. Run after art/car.py.
Uses the same chassis and wheels as the game plus print-detail materials.
"""

import bpy, os
from pathlib import Path
from math import sin, cos, radians
from mathutils import Vector

root = Path(__file__).resolve().parent.parent
bpy.ops.wm.open_mainfile(filepath=str(root / "art" / "Mare-07.blend"))
scene = bpy.context.scene
camera = scene.camera
scene.render.film_transparent = True
scene.render.engine = "CYCLES"
scene.cycles.samples = int(os.getenv("SAMPLES", "10"))
scene.cycles.max_bounces = 5
scene.cycles.use_denoising = True
scene.cycles.transparent_max_bounces = 3
scene.render.threads_mode = "FIXED"
scene.render.threads = 8
scene.render.resolution_x = int(os.getenv("WIDTH", "940"))
scene.render.image_settings.file_format = "PNG"
scene.render.image_settings.color_mode = "RGBA"
scene.render.image_settings.color_depth = "8"
scene.view_settings.view_transform = "Khronos PBR Neutral"
scene.view_settings.exposure = float(os.getenv("EXPOSURE", "-1.17"))
scene.world.color = (0.33, 0.36, 0.42)
for light in [o for o in scene.objects if o.type == "LIGHT"]:
    light.hide_render = True


def point(obj, v):
    obj.rotation_euler = (Vector(v) - obj.location).to_track_quat("-Z", "Y").to_euler()


def strip(position, power, width, height, color):
    data = bpy.data.lights.new("Strip", "AREA")
    lamp = bpy.data.objects.new("Strip", data)
    scene.collection.objects.link(lamp)
    data.energy = power
    data.shape = "RECTANGLE"
    data.size = width
    data.size_y = height
    data.color = color
    lamp.location = position
    point(lamp, (0, 0, 0.38))
    return lamp


strip((2.75, 2.25, 6.2), 680, 5, 0.85, (1, 0.97, 0.88))
strip((-1, -3.45, 3.95), 1570, 5.5, 1, (1, 0.97, 0.87))
strip((1, 6.65, 1.7), 270, 3.75, 2.75, (0.81, 0.91, 1))
strip((-5, 2.8, 1.9), 610, 2.45, 0.47, (1, 0.67, 0.41))
strip((5.8, -1.85, 1.26), 485, 0.65, 3.6, (0.81, 0.91, 1))
strip((0, 0.4, 8), 770, 2.75, 4.15, (1, 0.98, 0.96))


def bump(m, scale, amount, distance):
    nodes = m.node_tree.nodes
    link = m.node_tree.links.new
    p = nodes.get("Principled BSDF")
    noise = nodes.new("ShaderNodeTexNoise")
    noise.inputs["Scale"].default_value = scale
    noise.inputs["Detail"].default_value = 3.2
    noise.inputs["Roughness"].default_value = 0.69
    source = nodes.new("ShaderNodeTexCoord")
    link(source.outputs["Object"], noise.inputs["Vector"])
    b = nodes.new("ShaderNodeBump")
    b.inputs["Strength"].default_value = amount
    b.inputs["Distance"].default_value = distance
    link(noise.outputs["Fac"], b.inputs["Height"])
    link(b.outputs["Normal"], p.inputs["Normal"])


for name in ["Vermilion", "Flame", "Oxblood", "Petrol", "Porcelain", "Magnesium"]:
    if name not in bpy.data.materials:
        continue
    m = bpy.data.materials[name]
    p = m.node_tree.nodes.get("Principled BSDF")
    p.inputs["Coat Weight"].default_value = 0.48
    p.inputs["Coat Roughness"].default_value = 0.135
    if name in ["Vermilion", "Flame"]:
        p.inputs["Base Color"].default_value = (0.95, 0.021, 0.003, 1)
        p.inputs["Metallic"].default_value = 0.35
        p.inputs["Roughness"].default_value = 0.258
for name in ["Rubber", "Slick", "Carbon"]:
    m = bpy.data.materials[name]
    p = m.node_tree.nodes.get("Principled BSDF")
    if name == "Slick":
        p.inputs["Base Color"].default_value = (0.012, 0.014, 0.014, 1)
        p.inputs["Roughness"].default_value = 0.473
        bump(m, 143, 0.48, 0.0015)
    elif name == "Carbon":
        bump(m, 419, 0.27, 0.00097)
    else:
        bump(m, 221, 0.55, 0.0014)

points = [o.matrix_world @ Vector(pt) for o in scene.objects if o.type == "MESH" for pt in o.bound_box]
if not os.getenv("NO_FLOOR"):
    bpy.ops.mesh.primitive_plane_add(size=200, location=(0, 0, -0.002))
    floor = bpy.context.object
    floor.is_shadow_catcher = True
    floor.name = "Editorial shadow"


def aim(case, az, inc, dist, roll=0):
    at = Vector((0.04, 0, 0.44))
    v = Vector(
        (cos(radians(az)) * cos(radians(inc)), sin(radians(az)) * cos(radians(inc)), sin(radians(inc)))
    )
    camera.location = at + v * dist
    point(camera, at)
    camera.rotation_euler.rotate_axis("Z", radians(roll))
    bpy.context.view_layer.update()
    inv = camera.matrix_world.inverted()
    fp = [inv @ p for p in points]
    camera.data.type = "PERSP"
    camera.data.sensor_width = 36
    xs = [-p.x / p.z for p in fp]
    ys = [-p.y / p.z for p in fp]
    e = 1.077 * max(abs(min(xs)), abs(max(xs)))
    camera.data.lens = 18 / e
    print("EXTENT", case, e, min(ys), max(ys), min(xs), max(xs), flush=True)
    scene.render.resolution_y = round(scene.render.resolution_x * float(os.getenv("HEIGHT_RATIO", ".54")))
    target = Path(os.getenv("OUT", str(root / ".work" / "covers")))
    target.mkdir(parents=True, exist_ok=True)
    scene.render.filepath = str(target / (str(case) + ".png"))
    bpy.ops.render.render(write_still=True)


options = [
    (49, 14, 8.3, -1.75),
    (62, 12, 10, -2),
    (77, 7, 10.75, -3),
    (90, 3, 14, 0),
    (54, 22, 10, 0),
    (90, 89.999, 45, 0),
    (44, 10, 6.5, 1.4),
    (64, 20, 7.5, 4),
    (138, 12, 7.5, 0),
    (54, 13, 8.7, -1.6),
    (59, 11.8, 8.9, -1.65),
]
if os.getenv("SHADOW"):
    # Keep contact shadows aligned with the floor through every camera move.
    for o in scene.objects:
        if o.type == "MESH" and o != floor:
            o.visible_camera = False
    camera.location = (0, 0, 10)
    camera.rotation_euler = (0, 0, 0)
    camera.data.type = "ORTHO"
    camera.data.ortho_scale = 10
    scene.render.resolution_y = round(scene.render.resolution_x * 0.6875)
    (root / ".work" / "covers").mkdir(parents=True, exist_ok=True)
    scene.render.filepath = str(root / ".work" / "covers" / "shadow.png")
    bpy.ops.render.render(write_still=True)
else:
    for case in map(int, os.getenv("VIEWS", "9").split(",")):
        aim(case, *options[case])
