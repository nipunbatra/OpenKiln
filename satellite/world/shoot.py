"""Light and cameras. Any number of views can be taken of one built world."""
from math import atan2, cos, pi, radians, sin, tan

import bpy
import cv2
import numpy as np
from mathutils import Matrix, Vector


def light(elevation, azimuth, haze):
    """Sun and sky. Strengths are scaled so that level white ground has radiance 1 (reflectance units)."""
    sc = bpy.context.scene
    sc.world = bpy.data.worlds.new("sky")
    sc.world.use_nodes = True
    t = sc.world.node_tree
    sky = t.nodes.new("ShaderNodeTexSky")
    sky.sky_type = "MULTIPLE_SCATTERING"
    sky.sun_disc = False
    sky.sun_elevation, sky.sun_rotation = radians(elevation), radians(azimuth)
    sky.aerosol_density = 1 + 5 * haze
    t.links.new(sky.outputs[0], t.nodes["Background"].inputs[0])
    diffuse = min(.7, (.13 + .30 * haze) / sin(radians(elevation)) ** .5)
    # Measure the sky on a white card, then set its share
    env = card(sc)
    t.nodes["Background"].inputs[1].default_value = diffuse / max(env, 1e-6)
    lamp = bpy.data.lights.new("sun", "SUN")
    lamp.angle = radians(.53 + 1.5 * haze)
    lamp.color = (1.06, 1.0, .90 - .12 * max(0, 1 - elevation / 45))
    lamp.energy = (1 - diffuse) * pi / sin(radians(elevation))
    o = bpy.data.objects.new("sun", lamp)
    a, e = radians(azimuth), radians(elevation)
    d = Vector((sin(a) * cos(e), cos(a) * cos(e), sin(e)))
    o.rotation_euler = d.to_track_quat("Z", "Y").to_euler()
    sc.collection.objects.link(o)
    return diffuse


def engine(sc, samples):
    sc.render.engine = "CYCLES"
    c = sc.cycles
    c.device, c.samples, c.use_adaptive_sampling, c.adaptive_threshold = "CPU", samples, True, .03
    c.max_bounces, c.diffuse_bounces, c.glossy_bounces, c.transmission_bounces, c.transparent_max_bounces = 4, 3, 2, 2, 4
    c.volume_bounces, c.volume_step_rate, c.volume_max_steps = 0, 4.0, 64
    c.use_denoising, c.denoiser = True, "OPENIMAGEDENOISE"
    c.caustics_reflective = c.caustics_refractive = False
    sc.render.use_persistent_data = False
    sc.view_settings.view_transform = "Raw"
    sc.render.image_settings.file_format = "OPEN_EXR"
    sc.render.image_settings.color_depth = "16"
    sc.render.film_transparent = False


def read(path):
    img = bpy.data.images.load(path)
    w, h = img.size
    a = np.empty(w * h * 4, np.float32)
    img.pixels.foreach_get(a)
    bpy.data.images.remove(img)
    return a.reshape(h, w, 4)[::-1, :, :3].copy()


def card(sc):
    """Mean radiance of a white card lit by the current world only."""
    import tempfile
    keep = [o for o in sc.collection.objects if not o.hide_render]
    for o in keep:
        o.hide_render = True
    me = bpy.data.meshes.new("card")
    me.from_pydata([(-1, -1, 9000), (1, -1, 9000), (1, 1, 9000), (-1, 1, 9000)], [], [(0, 1, 2, 3)])
    m = bpy.data.materials.new("white")
    m.use_nodes = True
    m.node_tree.nodes.clear()
    b, q = m.node_tree.nodes.new("ShaderNodeBsdfDiffuse"), m.node_tree.nodes.new("ShaderNodeOutputMaterial")
    b.inputs[0].default_value = (1, 1, 1, 1)
    m.node_tree.links.new(b.outputs[0], q.inputs[0])
    me.materials.append(m)
    o = bpy.data.objects.new("card", me)
    sc.collection.objects.link(o)
    cam = bpy.data.cameras.new("card")
    cam.type, cam.ortho_scale = "ORTHO", 1
    k = bpy.data.objects.new("cardcam", cam)
    k.location = (0, 0, 9002)
    sc.collection.objects.link(k)
    sc.camera = k
    engine(sc, 256)
    sc.cycles.use_denoising = False
    sc.render.resolution_x = sc.render.resolution_y = 8
    sc.render.filepath = tempfile.mktemp(suffix=".exr")
    bpy.ops.render.render(write_still=True)
    v = float(read(sc.render.filepath).mean())
    bpy.data.objects.remove(o), bpy.data.objects.remove(k)
    for o in keep:
        o.hide_render = False
    return v


def overhead(centre, side, px, off_nadir=0.0, azimuth=0.0):
    """Satellite view: parallel rays, north up. Off nadir the ground stays in place and tall objects lean."""
    cam = bpy.data.cameras.new("satellite")
    k, a = tan(radians(off_nadir)), radians(azimuth)
    cam.type, cam.clip_end = "ORTHO", 20000
    f = Vector((-sin(a) * k, -cos(a) * k, -1)).normalized()
    r = f.cross(Vector((0, 1, 0))).normalized()
    u = r.cross(f)
    # The tilted camera sees the ground foreshortened; `fix` maps its picture back to ground coordinates
    G = np.array([[r.x, r.y], [u.x, u.y]]) - np.outer([r.z, u.z], [0, 0])
    wide = side * 1.06
    cam.ortho_scale = wide
    o = bpy.data.objects.new("satellite", cam)
    loc = Vector((*centre, 0)) - f * 1500
    o.matrix_world = Matrix(((r.x, u.x, -f.x, loc.x), (r.y, u.y, -f.y, loc.y), (r.z, u.z, -f.z, loc.z), (0, 0, 0, 1)))
    bpy.context.scene.collection.objects.link(o)
    n = round(px * 1.06)

    def fix(img):
        s, d = side / px, wide / n
        flip = np.diag([1, -1])
        M = flip @ G @ flip * s / d
        t0 = np.array([(n - 1) / 2] * 2) - M @ np.array([(px - 1) / 2] * 2)
        return cv2.warpAffine(img, np.column_stack([M, t0]).astype(np.float64), (px, px), flags=cv2.INTER_CUBIC | cv2.WARP_INVERSE_MAP, borderMode=cv2.BORDER_REFLECT)
    return o, (n, n), fix


def drone(target, distance, pitch, heading, size=(1600, 1000), lens=24.0):
    """Perspective view of `target` from `distance` m; pitch 90 looks straight down, heading is the viewing azimuth."""
    cam = bpy.data.cameras.new("drone")
    cam.lens, cam.sensor_width, cam.clip_end = lens, 36, 20000
    o = bpy.data.objects.new("drone", cam)
    p, h = radians(pitch), radians(heading)
    f = Vector((sin(h) * cos(p), cos(h) * cos(p), -sin(p)))
    up = Vector((sin(h) * sin(p), cos(h) * sin(p), cos(p)))
    r = f.cross(up)
    loc = Vector(target) - f * distance
    o.matrix_world = Matrix(((r.x, up.x, -f.x, loc.x), (r.y, up.y, -f.y, loc.y), (r.z, up.z, -f.z, loc.z), (0, 0, 0, 1)))
    bpy.context.scene.collection.objects.link(o)
    return o, size, lambda img: img


def take(view, path, samples=48):
    """Radiance of a view on a scale where level white ground is 1."""
    sc = bpy.context.scene
    o, (w, h), fix = view
    sc.camera = o
    engine(sc, samples)
    sc.render.resolution_x, sc.render.resolution_y, sc.render.resolution_percentage = w, h, 100
    sc.render.filepath = path
    bpy.ops.render.render(write_still=True)
    return np.maximum(fix(read(path)), 0)
