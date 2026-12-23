"""Build a detailed brick-setting scene in Blender from exported positions.

    npm run export:setting -- ndzz 3 chamber.json
    blender --background --python scripts/blender/chamber.py -- chamber.json out/

It also runs with the `bpy` package:  python scripts/blender/chamber.py chamber.json out/

Output: chamber.blend, chamber.glb and, with --render, chamber.png. The web
application does not need these files; they are for print figures and lectures.
"""
import json
import math
import random
import sys
from pathlib import Path

import bpy


def arguments():
    argv = sys.argv[sys.argv.index("--") + 1:] if "--" in sys.argv else sys.argv[1:]
    render = "--render" in argv
    paths = [a for a in argv if not a.startswith("--")]
    if len(paths) != 2:
        raise SystemExit("usage: chamber.py <chamber.json> <output directory> [--render]")
    return Path(paths[0]), Path(paths[1]), render


def clay(name, rgb):
    """Matt material with fine colour variation."""
    mat = bpy.data.materials.new(name)
    mat.use_nodes = True
    nodes, links = mat.node_tree.nodes, mat.node_tree.links
    shader = nodes["Principled BSDF"]
    shader.inputs["Roughness"].default_value = 0.92
    noise, ramp = nodes.new("ShaderNodeTexNoise"), nodes.new("ShaderNodeValToRGB")
    noise.inputs["Scale"].default_value = 38
    ramp.color_ramp.elements[0].color = (*[c * 0.62 for c in rgb], 1)
    ramp.color_ramp.elements[1].color = (*[min(1, c * 1.22) for c in rgb], 1)
    links.new(noise.outputs["Fac"], ramp.inputs["Fac"])
    links.new(ramp.outputs["Color"], shader.inputs["Base Color"])
    return mat


def brick_mesh(size, material):
    """One brick with worn edges, shared by all objects."""
    bpy.ops.mesh.primitive_cube_add(size=1)
    obj = bpy.context.object
    obj.scale = size
    bpy.ops.object.transform_apply(scale=True)
    bevel = obj.modifiers.new("edges", "BEVEL")
    bevel.width, bevel.segments = 0.005, 2
    bpy.ops.object.modifier_apply(modifier="edges")
    mesh = obj.data
    mesh.name = material.name
    mesh.materials.append(material)
    bpy.data.objects.remove(obj)
    return mesh


def main():
    source, out, render = arguments()
    data = json.loads(source.read_text())
    out.mkdir(parents=True, exist_ok=True)
    bpy.ops.wm.read_factory_settings(use_empty=True)
    scene = bpy.context.scene
    rng = random.Random(7)

    brick = data["brick"]
    size = (brick["length"], brick["thickness"] * 0.97, brick["height"] * 0.985)
    meshes = [brick_mesh(size, clay(f"brick_{i}", rgb)) for i, rgb in enumerate(
        [(0.42, 0.145, 0.08), (0.47, 0.17, 0.095), (0.38, 0.12, 0.07), (0.30, 0.10, 0.07)])]
    group = bpy.data.collections.new("bricks")
    scene.collection.children.link(group)
    for s, u, y, w in data["bricks"]:
        obj = bpy.data.objects.new("brick", rng.choices(meshes, (4, 4, 3, 1))[0])
        obj.location = (s + rng.gauss(0, 0.0015), u, y)
        obj.scale.y = w / brick["thickness"]
        obj.rotation_euler.z = rng.gauss(0, 0.006)
        group.objects.link(obj)

    bpy.ops.mesh.primitive_plane_add(size=1, location=(data["length"] / 2, data["width"] / 2, 0))
    floor = bpy.context.object
    floor.name, floor.scale = "floor", (data["length"] + 6, data["width"] + 6, 1)
    floor.data.materials.append(clay("floor", (0.42, 0.33, 0.24)))

    bpy.ops.wm.save_as_mainfile(filepath=str((out / "chamber.blend").resolve()))
    bpy.ops.export_scene.gltf(filepath=str((out / "chamber.glb").resolve()), export_format="GLB")

    if render:
        world = bpy.data.worlds.new("sky")
        scene.world = world
        world.use_nodes = True
        world.node_tree.nodes["Background"].inputs[0].default_value = (0.78, 0.82, 0.88, 1)
        world.node_tree.nodes["Background"].inputs[1].default_value = 0.7
        sun = bpy.data.objects.new("sun", bpy.data.lights.new("sun", "SUN"))
        sun.data.energy, sun.data.angle = 3.6, 0.02
        sun.rotation_euler = (math.radians(42), math.radians(-24), 0)
        cam = bpy.data.objects.new("camera", bpy.data.cameras.new("camera"))
        cam.location = (data["length"] + 7.5, -5.0, 7.2)
        target = bpy.data.objects.new("target", None)
        target.location = (data["length"] / 2, data["width"] * 0.42, 0.9)
        track = cam.constraints.new("TRACK_TO")
        track.target, track.track_axis, track.up_axis = target, "TRACK_NEGATIVE_Z", "UP_Y"
        cam.data.lens = 32
        for o in (sun, cam, target):
            scene.collection.objects.link(o)
        scene.camera = cam
        scene.render.engine = "CYCLES"
        scene.cycles.samples = 24
        scene.cycles.use_denoising = False
        scene.render.resolution_x, scene.render.resolution_y = 960, 640
        scene.render.filepath = str((out / "chamber.png").resolve())
        bpy.ops.render.render(write_still=True)
    print(f"{len(data['bricks'])} bricks placed in {out}")


main()
