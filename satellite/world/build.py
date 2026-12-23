"""Builds the place as one Blender scene. Cameras are added afterwards (shoot.py)."""
import gc
from math import atan2, cos, hypot, pi, radians, sin
from pathlib import Path

import bpy
import cv2
import numpy as np

import shapes as S
from maps import Ground, fbm, srgb8
from plan import SLOPE, WALK, WALL, inside, mix, scale


# ---- materials ----------------------------------------------------------------
class Nodes:
    """Short notation for shader trees."""

    def __init__(self, mat):
        self.t = mat.node_tree
        self.t.nodes.clear()

    def __call__(self, kind, out=0, **inputs):
        n = self.t.nodes.new("ShaderNode" + kind)
        for k, v in inputs.items():
            if hasattr(n, k) and k not in ("color",) and not isinstance(v, bpy.types.NodeSocket):
                setattr(n, k, v)
                continue
            s = next((q for q in n.inputs if q.enabled and q.name.replace(" ", "_") == k), None) if not k.startswith("i") or not k[1:].isdigit() else n.inputs[int(k[1:])]
            if isinstance(v, bpy.types.NodeSocket):
                self.t.links.new(v, s)
            else:
                s.default_value = (*v, 1) if s.type == "RGBA" and len(v) == 3 else v
        return n.outputs[out] if isinstance(out, int) else n.outputs[out]

    def math(self, op, a, b=0.0):
        return self("Math", operation=op, i0=a, i1=b)

    def noise(self, size, detail=4.0, rough=.6, where=None):
        c = where or self("NewGeometry", "Position")
        return self("TexNoise", "Fac" if "Fac" in bpy.types.ShaderNodeTexNoise.bl_rna.properties else 0, Vector=c, Scale=1 / size, Detail=detail, Roughness=rough)

    def times(self, colour, k):
        return self("VectorMath", operation="SCALE", i0=colour, Scale=k)

    def span(self, x, lo, hi):
        return self("MapRange", Value=x, From_Min=.25, From_Max=.75, To_Min=lo, To_Max=hi)

    def done(self, colour, rough=.95, height=None, amount=.02, leaf=0.0, spec=.2):
        kw = dict(Base_Color=colour, Roughness=rough)
        b = self.t.nodes.new("ShaderNodeBsdfPrincipled")
        self.t.links.new(colour, b.inputs["Base Color"]) if isinstance(colour, bpy.types.NodeSocket) else setattr(b.inputs["Base Color"], "default_value", (*colour, 1))
        b.inputs["Roughness"].default_value = rough
        b.inputs["Specular IOR Level"].default_value = spec
        if height is not None:
            self.t.links.new(self("Bump", Height=height, Distance=amount, Strength=1.0), b.inputs["Normal"])
        sh = b.outputs[0]
        if leaf:
            tr = self("BsdfTranslucent", Color=colour)
            sh = self("MixShader", i0=leaf, i1=sh, i2=tr)
        o = self.t.nodes.new("ShaderNodeOutputMaterial")
        self.t.links.new(sh, o.inputs["Surface"])


def material(name):
    m = bpy.data.materials.new(name)
    m.use_nodes = True
    return m, Nodes(m)


def tinted(name, rough=.95, grain=(.5, .06), depth=.35, bump=.006, colour=None, per_object=0.0, leaf=0.0, spec=.2):
    """Colour from the mesh (or fixed), with noise at two sizes given in metres."""
    m, n = material(name)
    c = n("Attribute", "Color", attribute_name="tint") if colour is None else n("RGB", 0)
    if colour is not None:
        c.default_value = (*colour, 1)
    a, b = n.noise(grain[0]), n.noise(grain[1], 3)
    k = n.math("MULTIPLY", n.span(a, 1 - depth, 1 + depth), n.span(b, 1 - depth * .7, 1 + depth * .7))
    if per_object:
        r = n("ObjectInfo", "Random")
        k = n.math("MULTIPLY", k, n("MapRange", Value=r, From_Min=0, From_Max=1, To_Min=1 - per_object, To_Max=1 + per_object))
    n.done(n.times(c, k), rough, b if bump else None, bump, leaf, spec)
    return m


def masonry(name, colour, joint, dirt):
    """Brickwork laid from the mesh's own (along, up) coordinates."""
    m, n = material(name)
    uv = n("UVMap", uv_map="UVMap")
    b = n.t.nodes.new("ShaderNodeTexBrick")
    n.t.links.new(uv, b.inputs["Vector"])
    for k, v in dict(Scale=1.0, Brick_Width=.24, Row_Height=.086, Mortar_Size=.007, Mortar_Smooth=.4, Bias=-.1).items():
        b.inputs[k.replace("_", " ")].default_value = v
    b.inputs["Color1"].default_value, b.inputs["Color2"].default_value, b.inputs["Mortar"].default_value = (*scale(colour, 1.15), 1), (*scale(colour, .72), 1), (*joint, 1)
    big, mid = n.noise(2.6, 5), n.noise(.35, 4)
    c = n("Mix", 2, data_type="RGBA", i0=n.span(big, 0, .75), i6=b.outputs["Color"], i7=dirt)
    n.done(n.times(c, n.span(mid, .68, 1.3)), .95, n.math("SUBTRACT", mid, n.math("MULTIPLY", b.outputs["Fac"], .4)), .015)
    return m


# ---- meshes ---------------------------------------------------------------------
def mesh(name, v, f, mat, tint=None, uv=None, smooth=False):
    v, f = np.asarray(v, np.float32), np.asarray(f)
    me = bpy.data.meshes.new(name)
    if len(f) and f.shape[1] == 4:
        tri = f[:, 2] == f[:, 3]
        sizes = np.where(tri, 3, 4)
        keep = np.ones(f.shape, bool)
        keep[tri, 3] = False
        loops = f[keep]
    else:
        sizes, loops = np.full(len(f), f.shape[1]), f.ravel()
    me.vertices.add(len(v)), me.loops.add(len(loops)), me.polygons.add(len(f))
    me.vertices.foreach_set("co", v.ravel())
    me.loops.foreach_set("vertex_index", loops.astype(np.int32))
    me.polygons.foreach_set("loop_start", np.concatenate([[0], np.cumsum(sizes)[:-1]]).astype(np.int32))
    me.polygons.foreach_set("use_smooth", np.full(len(f), bool(smooth)))
    if tint is not None:
        a = me.color_attributes.new("tint", "FLOAT_COLOR", "POINT")
        a.data.foreach_set("color", np.concatenate([np.asarray(tint, np.float32), np.ones((len(v), 1), np.float32)], 1).ravel())
    if uv is not None:
        me.uv_layers.new(name="UVMap").data.foreach_set("uv", np.asarray(uv, np.float32)[loops].ravel())
    me.update()
    me.materials.append(mat)
    return me


def put(me, at=(0, 0, 0), yaw=0.0, size=1.0):
    o = bpy.data.objects.new(me.name, me)
    o.location, o.rotation_euler = at, (0, 0, yaw)
    o.scale = (size,) * 3 if np.isscalar(size) else size
    bpy.context.scene.collection.objects.link(o)
    return o


def grid_faces(n, m, wrap=False):
    i, j = np.meshgrid(np.arange(n if wrap else n - 1), np.arange(m - 1), indexing="ij")
    a, b = i * m + j, ((i + 1) % n) * m + j
    return np.stack([a, b, b + 1, a + 1], -1).reshape(-1, 4)


class World:
    def __init__(self, plan, focus, near=300, near_px=3000, mesh_step=.30, tmp="."):
        bpy.ops.wm.read_factory_settings(use_empty=True)
        self.p, self.tmp, self.near = plan, Path(tmp), near
        self.r = np.random.default_rng(plan.seed + 5)
        w = plan.works[focus]
        self.c = (w["x"], w["y"])
        self.is_near = lambda x, y, m=0: abs(x - self.c[0]) < near / 2 - m and abs(y - self.c[1]) < near / 2 - m
        s = plan.soil
        k = np.random.default_rng(3)
        self.rough = fbm((2048, 2048), .1, 6, 6, k)
        self.m = dict(
            brick=tinted("fired brick", grain=(.9, .05), depth=.28), clay=tinted("green brick", grain=(.8, .05), depth=.16, colour=scale(s["green"], 1.5), per_object=.16),
            wall=masonry("kiln wall", scale(s["fired"], .80), scale(s["dust"], .62), scale(s["bank"], .95)), hutwall=masonry("hut wall", scale(s["fired"], .75), scale(s["yard"], .8), scale(s["yard"], .7)),
            face=masonry("worn face", scale(s["fired"], .72), scale(s["bank"], .75), scale(s["bank"], .95)),
            earth=tinted("kiln earth", grain=(.42, .06), depth=.26, bump=.025), tin=tinted("metal sheet", .5, grain=(1.1, .3), depth=.22, bump=0, spec=.5), plaster=tinted("plaster", grain=(1.5, .2), depth=.25),
            plastic=tinted("plastic sheet", .35, grain=(1.2, .3), depth=.2, bump=.02, spec=.5), dark=tinted("opening", colour=(.012, .010, .009)), bark=tinted("bark", colour=(.11, .085, .06)), paint=tinted("paint", .45, depth=.12, spec=.5), paint2=tinted("cloth", .9, depth=.2, bump=0),
            leaf=tinted("leaf", .6, grain=(1.4, .2), depth=.30, bump=0, colour=(.048, .075, .024), per_object=.35, leaf=.28), needle=tinted("tall leaf", .6, grain=(1.4, .2), depth=.3, bump=0, colour=(.040, .058, .026), per_object=.25, leaf=.25),
            frond=tinted("frond", .5, grain=(1.4, .2), depth=.25, bump=0, colour=(.060, .088, .028), per_object=.25, leaf=.25), grass=tinted("grass", .7, grain=(2, .3), depth=.35, bump=0, colour=(.085, .100, .036), per_object=.4, leaf=.3))
        self.solid = S.Bricks()
        self.ground(near_px, mesh_step), self.water()
        for q in plan.works:
            self.kiln(q)
        self.yards(), self.buildings(), self.trees(), self.litter(), self.crops(), self.traffic()
        if plan.spec.get("smoke", True):
            self.smoke()
        a = self.solid.arrays()
        put(mesh("bricks", a[0], a[1], self.m["brick"], a[2]))
        self.g = self.far = self.solid = self.flat = self.tin = None
        gc.collect()

    # ---- land ---------------------------------------------------------------
    def ground(self, near_px, step):
        p, E = self.p, self.p.extent
        self.g = g = Ground(p, *self.c, self.near, near_px, 1)
        self.sheet("near", g, round(self.near / step))
        self.far = f = Ground(p, 0, 0, E, 3400, 2)
        self.sheet("far", f, 800, hole=self.near / 2 - 1)
        f.A = f.crop = None
        # The same land repeated to the horizon
        t = 9000
        me = mesh("horizon", [[-t, -t, -1.5], [t, -t, -1.5], [t, t, -1.5], [-t, t, -1.5]], [[0, 1, 2, 3]], bpy.data.materials["far"], uv=[[.5 + a * t / E, .5 + b * t / E] for a, b in ((-1, -1), (1, -1), (1, 1), (-1, 1))])
        put(me)

    def sheet(self, name, g, cells, hole=0):
        path = str(self.tmp / f"{name}.png")
        cv2.imwrite(path, srgb8(g.A)[:, :, ::-1])
        m, n = material(name)
        img = bpy.data.images.load(path)
        c = n("TexImage", "Color", image=img, extension="MIRROR", interpolation="Cubic" if name == "near" else "Linear")
        a, b, d = n.noise(.55, 5), n.noise(.09, 4), n.noise(.022, 2)
        grit = n.t.nodes.new("ShaderNodeTexVoronoi")
        grit.inputs["Scale"].default_value = 7.5
        n.t.links.new(n("NewGeometry", "Position"), grit.inputs["Vector"])
        tone = n("SeparateColor", 0, i0=grit.outputs["Color"])
        clod = n("MapRange", Value=n.math("MULTIPLY", n("MapRange", Value=grit.outputs["Distance"], From_Min=.10, From_Max=.34, To_Min=1, To_Max=0), n("MapRange", Value=tone, From_Min=.62, From_Max=.70, To_Min=0, To_Max=1)), From_Min=0, From_Max=1, To_Min=1, To_Max=.62)
        k = n.math("MULTIPLY", clod, n.math("MULTIPLY", n.span(a, .92, 1.08), n.math("MULTIPLY", n.span(b, .66, 1.34), n.span(d, .70, 1.3))))
        n.done(n.times(c, k), .97, n.math("ADD", n.math("MULTIPLY", a, 1.0), n.math("ADD", n.math("MULTIPLY", b, .55), n.math("MULTIPLY", d, .16))), .055, spec=.12)
        q = cells + 1
        x = np.linspace(-.5, .5, q) * g.side
        X, Y = np.meshgrid(x + g.cx, x + g.cy, indexing="ij")
        z = cv2.GaussianBlur(g.Z, (0, 0), max(.3, g.side / cells / g.step * .35))
        px = np.stack([(X - g.cx + g.side / 2) / g.step, (g.cy + g.side / 2 - Y) / g.step], -1).astype(np.float32)
        Z = cv2.remap(z, px[..., 0] - .5, px[..., 1] - .5, cv2.INTER_LINEAR, borderMode=cv2.BORDER_REPLICATE)
        fc = grid_faces(q, q)
        if hole:
            out = (abs(X - self.c[0]) > hole) | (abs(Y - self.c[1]) > hole)
            fc = fc[out.ravel()[fc].any(1)]
            Z = np.where((abs(X - self.c[0]) < hole + 4) & (abs(Y - self.c[1]) < hole + 4), np.minimum(Z, 0) - .1, Z)
        v = np.stack([X, Y, Z], -1).reshape(-1, 3)
        uv = np.stack([(X - g.cx) / g.side + .5, (Y - g.cy) / g.side + .5], -1).reshape(-1, 2)
        put(mesh(name, v, fc, m, uv=uv, smooth=True))

    def z(self, x, y):
        near = self.is_near(x, y, 1)
        return float((self.g if near else self.far).height_at(x, y)[0])

    def water(self):
        for i, q in enumerate(self.p.ponds + [dict(poly=x["poly"], colour=mix(self.p.soil["water"], self.p.soil["yard"], .30), level=-x["depth"] * (.95 - .55 * x["water"])) for x in self.p.pits]):
            m, n = material(f"water{i}")
            tone = n("RGB")
            tone.default_value = (*q["colour"], 1)
            n.done(n.times(tone, n.span(n.noise(9, 3), .85, 1.15)), .06, n.noise(.5, 3), .006, spec=.5)
            c, h = q["poly"].mean(0), q.get("level", -.55)
            v = np.concatenate([c + (q["poly"] - c) * 1.02, [c]])
            k = len(v) - 1
            put(mesh("water", np.column_stack([v, np.full(k + 1, h)]), [[i, (i + 1) % k, k] for i in range(k)], m))

    # ---- kiln -----------------------------------------------------------------
    def bumps(self, x, y, size=1.0, k=0.0):
        """Repeatable unevenness at a plan position."""
        x, y = np.broadcast_arrays(np.asarray(x, float), np.asarray(y, float))
        u, v = (((q / size + k * o + 900) / .1 % 2047).astype(np.float32) for q, o in ((x, 31), (y, 17)))
        if len(x) > 30000:  # beyond what remap accepts
            return self.rough[v.astype(int), u.astype(int)]
        return cv2.remap(self.rough, u.reshape(len(x), -1), v.reshape(len(x), -1), cv2.INTER_LINEAR).reshape(x.shape)

    def kiln(self, w):
        core, p, soil, r = self.p.core, self.p, self.p.soil, np.random.default_rng(w["seed"] + 3)
        c = core["circuits"][w["id"]]
        A, B, H, L = np.array(c["inner"]), np.array(c["outer"]), c["height"], c["length"]
        N, ds = len(A), L / len(A)
        nb, cy, sy = S.ring(B), cos(w["yaw"]), sin(w["yaw"])
        if ((B + nb - A) ** 2).sum() < ((B - nb - A) ** 2).sum():
            nb = -nb
        s = np.arange(N) * ds
        fine = self.is_near(w["x"], w["y"], 20)
        world = lambda q: np.stack([w["x"] + cy * q[..., 0] - sy * q[..., 1], w["y"] + sy * q[..., 0] + cy * q[..., 1]], -1)

        def sweep(name, rows, mat, tint, keep=None, rough=0.0):
            """rows: (N,2) plan lines with a height each; joined into one skin."""
            m = len(rows)
            xy = np.stack([world(q) for q, _ in rows], 1)
            z = np.stack([np.broadcast_to(h, N) for _, h in rows], 1).astype(np.float32)
            u = np.concatenate([[0], np.cumsum(np.hypot(*(xy[0, 1:] - xy[0, :-1]).T) + abs(z[0, 1:] - z[0, :-1]))])
            uv = np.stack([np.repeat(s[:, None], m, 1), np.repeat(u[None], N, 0)], -1).reshape(-1, 2)
            f = grid_faces(N, m, True)
            if keep is not None:
                f = f[keep[f // m].all(1)]
            if rough:
                z = z + rough * self.bumps(xy[..., 0], xy[..., 1], .5)
            t = np.asarray(tint, np.float32)
            t = np.broadcast_to(t, (N * m, 3)) if t.ndim == 1 else t
            t = t * (1 + .16 * self.bumps(xy[..., 0], xy[..., 1], 1.1, 5).reshape(-1, 1) + .08 * self.bumps(xy[..., 0], xy[..., 1], .25, 7).reshape(-1, 1))
            return put(mesh(name, np.concatenate([xy, z[..., None]], -1).reshape(-1, 3), f, mat, np.clip(t, .005, 1), uv, smooth=mat is self.m["earth"]))

        lerp = lambda t: A + (B - A) * t
        out = lambda o: B + nb * o
        # Which part of the trench is loaded: distance ahead of the fire
        ahead = (s - w["front"] + L / 2) % L - L / 2
        tail, head = -w["cool"], w["preheat"]
        full = (ahead > tail) & (ahead < head) if w["firing"] else np.zeros(N, bool)
        dust, ash, fired = np.array(soil["dust"]), np.array(soil["ash"]), np.array(soil["fired"])

        # Floor of the trench with fallen dust and broken brick
        ts = np.linspace(0, 1, 34)
        lit = self.bumps(s * .2, s * 0, 1, 2)
        floor = [(lerp(t), .04 + .05 * self.bumps(s * .8 + 5, np.full(N, t * 8), .6)) for t in ts]
        sweep("floor", floor, self.m["earth"], mix(tuple(dust), tuple(ash), .45), rough=.04)
        if w["flooded"]:
            m, n = material("trench water")
            n.done(soil["water"], .06, n.noise(.5, 3), .004, spec=.5)
            sweep("puddles", [(lerp(t), .06) for t in (0, 1)], m, soil["water"])
        up = np.linspace(0, H, 14)
        lean = lambda k: .05 * self.bumps(s, np.full(N, k * 3.1), 1.4)[:, None]
        na = S.ring(A)
        if ((A + na - B) ** 2).sum() < ((A - na - B) ** 2).sum():
            na = -na  # towards the island
        sweep("inner wall", [(A - na * lean(k), z) for k, z in enumerate(up)], self.m["wall"], fired)
        crumble = .10 * np.minimum(self.bumps(s * 1.0, s * 0 + 3, .7), .2)
        sweep("outer wall", [(B + nb * lean(k + 20), z if z < H else H + crumble) for k, z in enumerate(up)], self.m["wall"], fired)
        # Top of the outer wall, a trodden walk, and a steep worn face of brick and earth
        prof = [(0, 0), (.25, 0), (WALL, -.01)] + [(WALL + WALK * t, -.03 - .10 * t) for t in (.3, .65, 1)]
        face = [(WALL + WALK + SLOPE * t, -.13 - (H - .13) * t ** .8) for t in np.linspace(.08, 1.04, 13)]
        sweep("rim", [(out(o), H + z + (crumble if i < 3 else 0)) for i, (o, z) in enumerate(prof)], self.m["earth"], mix(soil["bank"], soil["dust"], .5), rough=.05)
        slump = [self.bumps(s, np.full(N, 1.7), 1.5, 3) * .28 + self.bumps(s, np.full(N, 6.), .4, 4) * .12 for _ in face]
        sweep("face", [(out(prof[-1][0]), H + prof[-1][1])] + [(out(o) + nb * (sl * min(1, i / 3))[:, None], np.maximum(H + z, -.15) + .05 * sl) for i, ((o, z), sl) in enumerate(zip(face, slump))], self.m["face"], scale(soil["bank"], .92), rough=.10)
        # Island: earth and ash, slightly crowned, with a brick edge
        spine = np.stack([np.clip(A[:, 0], -c["leg"] / 2 * .98, c["leg"] / 2 * .98) if c["round"] else np.clip(A[:, 0], -(c["leg"] - c["island"]) / 2, (c["leg"] - c["island"]) / 2), np.zeros(N)], 1)
        isl = [(A + (spine - A) * t, H - .02 + (.22 * t if t > .12 else 0) - (.12 if .12 < t < .2 else 0)) for t in np.concatenate([[0, .06, .115], np.linspace(.14, 1, 18)])]
        cool = mix(soil["ash"], (.20, .175, .145), .55)
        tint = np.stack([np.broadcast_to(mix(soil["dust"], cool, min(1, t * 2.2)), (N, 3)) for t in np.concatenate([[0, .06, .115], np.linspace(.14, 1, 18)])], 1).reshape(-1, 3)
        sweep("island", isl, self.m["earth"], tint, rough=.07)

        # Ramps and stub walls between the bays outside
        for (s0, l, wide, hf, tall) in w["teeth"]:
            i = int(s0 / ds) % N
            o, d = B[i] + nb[i] * (WALL + WALK * .3), nb[i]
            t = np.array([-d[1], d[0]])
            nx, ny, nz = 12, 5, 7
            a, b, h = np.meshgrid(np.linspace(0, 1, nx), np.linspace(-.5, .5, ny), np.linspace(0, 1, nz), indexing="ij")
            topz = H * (1 - (1 - (1.0 if tall else .30)) * a ** 1.1) * (1 if tall else min(1, hf + .35))
            q = o + d * (a[..., None] * (l + WALK)) + t * ((b * wide * (1.25 - .25 * h))[..., None])
            q = world(q)
            z = h * topz - .1
            jit = .10 * self.bumps(q[..., 0] + z * .7, q[..., 1] + z * .5, .45, 9)
            q = q + jit[..., None] * .8
            idx = np.arange(nx * ny * nz).reshape(nx, ny, nz)
            fs = [grid_faces_of(idx[:, :, -1]), grid_faces_of(idx[:, 0, :]), grid_faces_of(idx[:, -1, :]), grid_faces_of(idx[-1, :, :])]
            top = (h.ravel() > .99)[:, None]
            col = np.where(top, np.array(mix(soil["bank"], soil["dust"], r.uniform(.3, 1))), fired * r.uniform(.55, .85))
            uv = np.stack([(a * l + b * wide).ravel(), z.ravel()], 1)
            put(mesh("ramp", np.concatenate([q, (z + jit * .6)[..., None]], -1).reshape(-1, 3), np.concatenate(fs), self.m["face"], col * (1 + .15 * self.bumps(q[..., 0], q[..., 1], .5).reshape(-1, 1)), uv))

        if w["firing"]:
            self.setting(w, c, s, ahead, full, lerp, sweep, world, tail, head, fine, r)
        self.chimney(w, c, r, soil)
        # Flue covers along the island, and a block of flue openings beside the stack of zigzag kilns
        for k in c["flues"]:
            i = int(k / ds) % N
            q = world(A[i] + na[i] * 1.0)
            self.solid.add([[*q, H + .10]], w["yaw"] + r.normal(0, .06), (.95, .95, .34), dust * r.uniform(.5, .8))
            self.solid.add([[*q, H + .275]], w["yaw"], (.55, .55, .03), (.05, .042, .036))
        if not c["round"]:
            sx = r.choice([-1, 1])
            for a in range(6):
                for b in range(3):
                    q = world(np.array([sx * (4.2 + a * 1.75), (b - 1) * 1.75]))
                    self.solid.add([[*q, H + .16]], w["yaw"], (1.25, 1.25, .30), dust * r.uniform(.6, .9))
                    self.solid.add([[*q, H + .32]], w["yaw"], (.85, .85, .03), (.03, .026, .023))

    def setting(self, w, c, s, ahead, full, lerp, sweep, world, tail, head, fine, r):
        """Bricks in the trench: covered with dust, bare where they are being drawn out or set."""
        soil, H, W, L = self.p.soil, c["height"], c["width"], c["length"]
        N, ds, top = len(s), L / len(s), self.p.core["brick"]["stack"]
        bare = full & ((ahead < tail + w["bare"]) | (ahead > head - 5))
        cover = full & ~bare
        ts = np.linspace(.004, .996, 40)
        lvl = H - .34
        rows = [(lerp(t), lvl + .06 * self.bumps(s, np.full(N, t * 9.), .8, 2) + .10 * np.exp(-(min(t, 1 - t) * 14) ** 2)) for t in ts]
        near_fire = np.exp(-((ahead + 3) / 9) ** 2)[:, None, None]
        base = np.array(mix(soil["ash"], soil["dust"], .55))
        tint = base * (1 - .38 * near_fire) * np.ones((N, len(ts), 1))
        sweep("cover", rows, self.m["earth"], tint.reshape(-1, 3), cover, rough=.05)
        # Feed holes in rows: collars with iron lids
        if fine:
            P = []
            for k in np.arange(0, L, .915):
                i = int(k / ds) % N
                if cover[i]:
                    for t in (np.arange(9) + .5) / 9:
                        P.append([*world(lerp(t)[i]), lvl + .13])
            if P:
                P = np.array(P)
                self.solid.add(P, r.random(len(P)) * 3, (.34, .34, .10), np.array(soil["ash"]) * .62)
                self.solid.add(P + [0, 0, .06], r.random(len(P)) * 3, (.21, .21, .03), (.035, .032, .030))
        # Individual bricks where the setting is open
        yaw0, chamber = w["yaw"], self.p.core["brick"]["chamber"]
        a_all, b_all = lerp(0), lerp(1)
        for which in (0, 1):
            q = np.array(c["chambers"][which])
            span = L / round(L / chamber)
            for j in range(round(L / chamber)):
                if j % 2 != which:
                    continue
                pos = (j * span + q[:, 0] * span / chamber) % L
                i = (pos / ds).astype(int) % N
                on = bare[i]
                if not on.any():
                    continue
                edge = np.minimum(abs(ahead[i] - tail), abs(ahead[i] - head))
                # Hidden bricks are left out: keep the top courses, and full faces at the ends
                keep = on & ((q[:, 2] > top - .36) | (edge < .9 + .5 * r.random(len(i))))
                keep &= ~((edge < 3.2) & (q[:, 2] > top * np.clip(edge / 3.2 + .15, 0, 1)))
                if not fine:
                    keep &= q[:, 2] > top - .13
                i, y, u = i[keep], q[keep, 2], q[keep, 1] / W
                xy = a_all[i] + (b_all[i] - a_all[i]) * u[:, None]
                d = b_all[i] - a_all[i]
                turn = np.arctan2(d[:, 1], d[:, 0]) - pi / 2
                raw = ahead[i] > 0
                col = np.where(raw[:, None], np.array(soil["green"]) * 1.15, np.array(soil["fired"])) * np.clip(r.normal(1, .17, len(i)), .5, 1.5)[:, None]
                self.solid.add(np.column_stack([world(xy) + r.normal(0, .006, (len(i), 2)), y + .06 + (H - .5 - top)]), turn + yaw0 + r.normal(0, .025, len(i)), (.229, .074, .112), col)
        i = np.flatnonzero(bare)
        lo = (lvl - .62) * np.clip(np.minimum(abs(ahead - tail), abs(ahead - head)) / 3.4, .02, 1)
        sweep("core of setting", [(lerp(t), lo) for t in (0, 1)], self.m["earth"], scale(soil["fired"], .22), bare)

    def chimney(self, w, c, r, soil):
        H, h, n = c["height"], c["chimney"] * r.uniform(.82, 1.05), 28 if c["round"] or r.random() < .6 else 4
        b0, b1 = (2.0, .85) if c["round"] else (1.9, .8)
        z = np.linspace(H - .3, h, 70)
        t = (z - z[0]) / (z[-1] - z[0])
        rad = b0 + (b1 - b0) * t ** .9
        rad = rad + .10 * (np.exp(-((t - .985) / .012) ** 2) + .7 * np.exp(-((t - .955) / .006) ** 2)) + (.07 * ((z % 6) < .22) if n > 4 else 0)
        a = np.arange(n) / n * 2 * pi + (pi / 4 if n == 4 else 0)
        k = 1.0 if n > 4 else 1.35
        v = np.stack([w["x"] + np.cos(a + w["yaw"]) * rad[:, None] * k, w["y"] + np.sin(a + w["yaw"]) * rad[:, None] * k, np.repeat(z[:, None], n, 1)], -1)
        uv = np.stack([np.repeat((np.arange(n) / n * 2 * pi * 1.4)[None], 70, 0), np.repeat(z[:, None], n, 1)], -1)
        soot = np.clip(1 - .75 * np.clip((t - .74) / .26, 0, 1)[:, None] ** 1.4 + .1 * r.standard_normal((70, n)), .12, 1.1)
        col = np.array(mix(soil["fired"], soil["yard"], r.uniform(.2, .8))) * .85
        put(mesh("chimney", v.reshape(-1, 3), ring_faces(70, n), self.m["earth"], (col * soot[..., None]).reshape(-1, 3), uv.reshape(-1, 2), smooth=n > 4))
        put(mesh("mouth", np.column_stack([v[-1, :, :2] * .999 + np.array([w["x"], w["y"]]) * .001, np.full(n, h - .1)]), [list(range(n))], self.m["dark"]))
        self.solid.add([[w["x"], w["y"], H + .35]], w["yaw"], (2 * b0 + 1.4, 2 * b0 + 1.4, 1.0), np.array(soil["dust"]) * .75)

    # ---- yard -------------------------------------------------------------------
    def yards(self):
        soil, r = self.p.soil, self.r
        tone = dict(fired=soil["fired"], dusty=mix(soil["fired"], soil["yard"], .45), burnt=scale(soil["fired"], .5))
        for q in self.p.stacks:
            z = self.z(q["x"], q["y"]) - .04
            col = np.array(tone[q["kind"]]) * q["tone"]
            if self.is_near(q["x"], q["y"]):
                S.stack(self.solid, q["x"], q["y"], z, q["w"], q["d"], q["h"], q["yaw"], col, np.random.default_rng(q["seed"]))
            else:
                self.solid.add([[q["x"], q["y"], q["h"] / 2]], q["yaw"], (q["w"], q["d"], q["h"]), col)
        # Drying rows: a few pieces repeated along each strip
        kinds, LEN = {}, 2.0
        for rows in (1, 2, 3, 4):
            for v in range(3):
                a = S.hack(rows, 5 + v * 2 - (v == 2), LEN, np.random.default_rng(rows * 10 + v))
                kinds[rows, v] = mesh(f"hack{rows}{v}", a[0], a[1], self.m["clay"])
        sheets = [(.05, .11, .34), (.05, .11, .34), (.03, .03, .032), (.42, .43, .42), (.16, .10, .28)]
        for q in self.p.strips:
            if not q["live"]:
                continue
            d = q["b"] - q["a"]
            n, yaw = int(np.hypot(*d) / LEN), atan2(d[1], d[0])
            rows = 1 if q["width"] < .7 else int(np.clip(round(q["width"] / .55), 2, 4))
            rr = np.random.default_rng(q["seed"])
            k0 = int(np.clip((q["h"] - .5) / .55 * 3, 0, 2))
            for j in range(n):
                if rr.random() < .06:
                    continue
                p = q["a"] + d * (j + .5) / n
                o = put(kinds[rows, k0 if rr.random() < .8 else rr.integers(3)], (*p, self.z(*p) - .02), yaw + pi * rr.integers(2) + rr.normal(0, .012), (1, 1, rr.uniform(.93, 1.05)))
            if q["tarp"] and n > 6:
                a, b = sorted(rr.uniform(0, 1, 2))
                l = max(5, (b - a) * n * LEN)
                v, f = S.cloth(l, rows * .55 + .5, (5 + k0 * 2) * .114 + .1, rr)
                p = q["a"] + d * np.clip((a + b) / 2, l / 2 / np.hypot(*d), 1 - l / 2 / np.hypot(*d))
                put(mesh("sheet", v, f, self.m["plastic"], np.broadcast_to(sheets[rr.integers(5)], (len(v), 3)), smooth=True), (*p, self.z(*p)), yaw)

    def buildings(self):
        soil, m, r = self.p.soil, self.m, self.r

        def block(q, roof, wall, over=.35, flat=False):
            c, s, w, d, h = cos(q["yaw"]), sin(q["yaw"]), q["w"] / 2, q["d"] / 2, q["h"]
            z0 = self.z(q["x"], q["y"]) if self.is_near(q["x"], q["y"]) else 0
            P = lambda x, y, z: [q["x"] + c * x - s * y, q["y"] + s * x + c * y, z0 + z]
            v = [P(*a, b) for b in (-.4, h) for a in ((-w, -d), (w, -d), (w, d), (-w, d))]
            f = [[i, (i + 1) % 4, (i + 1) % 4 + 4, i + 4] for i in range(4)]
            uv = [[(i % 2) * (2 * w) + (i > 1) * 2 * d, 0 if i < 4 else h] for i in range(8)]
            put(mesh("walls", v, f, wall, np.broadcast_to(mix(soil["yard"], soil["fired"], .3), (8, 3)), uv))
            # Roof of separate sheets or a slab with a parapet
            rr = np.random.default_rng(q["seed"] if "seed" in q else 1)
            if flat:
                col = np.array(roof) * rr.uniform(.75, 1.2)
                self.flat.add([P(0, 0, h + .08)], q["yaw"], (2 * w + .1, 2 * d + .1, .16), col)
                for (x, y, a, b) in ((0, d, 2 * w + .2, .14), (0, -d, 2 * w + .2, .14), (w, 0, .14, 2 * d + .2), (-w, 0, .14, 2 * d + .2)):
                    self.flat.add([P(x, y, h + .42)], q["yaw"], (a, b, .8), col * .9)
                if rr.random() < .5:
                    self.flat.add([P(w * .45, d * .3, h + 1.4)], q["yaw"], (2.6, 2.4, 2.6), col)
                if rr.random() < .5:
                    self.flat.add([P(-w * .5, -d * .4, h + .8)], q["yaw"], (1.1, 1.1, 1.3), (.02, .02, .022))
                return
            n = max(2, round(2 * (w + over) / .85))
            for i in range(n):
                x = -w - over + (i + .5) * 2 * (w + over) / n
                col = np.array(roof) * rr.uniform(.82, 1.12) if rr.random() < .93 else np.array([.15, .09, .06]) * rr.uniform(.8, 1.5)
                for sg in (-1, 1):
                    self.tin.add([P(x, sg * (d + over) / 2, h + .28)], q["yaw"] + rr.normal(0, .012), (2 * (w + over) / n * 1.04, d + over + .06, .03), col, [[-sg * .22, 0]])
            for _ in range(int(w * 2)):  # weights on the roof
                self.solid.add([P(rr.uniform(-w, w), rr.uniform(-d, d), h + .34)], rr.random() * 3, (.23, .11, .08), np.array(soil["fired"]) * .8)

        self.flat, self.tin = S.Bricks(), S.Bricks()
        for q in self.p.huts:
            block(q, (.30, .30, .30) if q["tin"] else mix(soil["yard"], soil["fired"], .35), m["hutwall"], .3, not q["tin"])
        for q in self.p.houses:
            block(q, [(.33, .34, .35), (.17, .10, .07), (.16, .20, .26)][q["seed"] % 3] if q["tin"] else [(.27, .245, .21), (.36, .345, .32), (.22, .14, .10)][q["seed"] % 3], m["hutwall"] if q["seed"] % 2 else m["plaster"], .4, not q["tin"])
        for q in self.p.sheds:
            block(dict(q, seed=4), q["colour"], m["hutwall"], .5)
        for a, k in ((self.flat, "plaster"), (self.tin, "tin")):
            a = a.arrays()
            if a:
                put(mesh(k, a[0], a[1], m[k], a[2]))

    def trees(self):
        kinds = {}
        for kind, leaf in (("broad", "leaf"), ("tall", "needle"), ("palm", "frond")):
            for v in range(4):
                (wv, wf), (lv, lf) = S.tree(kind, np.random.default_rng(v * 7 + len(kind)))
                kinds[kind, v] = mesh("wood", wv, wf, self.m["bark"], smooth=True), mesh("crown", lv, lf, self.m[leaf])
        for i, t in enumerate(self.p.trees):
            z = self.z(t["x"], t["y"])
            for me in kinds[t["kind"], i % 4]:
                put(me, (t["x"], t["y"], max(z, -.2)), t["yaw"], (t["s"], t["s"], t["s"] * (.9 + .2 * ((i * 7) % 5) / 5)))

    def litter(self):
        """Broken brick, grass tufts and bushes near the kiln in focus."""
        r, soil, p = self.r, self.p.soil, self.p
        w = min(p.works, key=lambda q: hypot(q["x"] - self.c[0], q["y"] - self.c[1]))
        P = r.normal(0, 1, (26000, 2)) * [w["ex"] * .78, w["ey"] * 1.25]
        d = np.maximum(abs(P[:, 0]) - w["ex"], abs(P[:, 1]) - w["ey"])
        P = P[(d > -.6) & (d < 24) & (r.random(len(P)) < np.exp(-np.maximum(d, 0) / 7))]
        c, s = cos(w["yaw"]), sin(w["yaw"])
        X, Y = w["x"] + c * P[:, 0] - s * P[:, 1], w["y"] + s * P[:, 0] + c * P[:, 1]
        n = len(X)
        self.solid.add(np.column_stack([X, Y, self.g.height_at(X, Y) + .02]), r.random(n) * 6.3, np.array([.2, .11, .075]) * r.uniform(.35, 1.05, (n, 1)), np.array(soil["fired"]) * r.uniform(.5, 1.25, (n, 1)), r.normal(0, .3, (n, 2)))
        m = 22000
        half = self.near / 2
        X, Y = self.c[0] + r.uniform(-half, half, m), self.c[1] + r.uniform(-half, half, m)
        on = np.zeros(m, bool)
        for q in p.pads + p.aprons:
            on |= inside(q["poly"], X, Y)
        X, Y = X[on], Y[on]
        n = len(X)
        col = np.where(r.random((n, 1)) < .3, np.array(soil["fired"]) * .8, np.array(soil["green"]) * 1.1)
        self.solid.add(np.column_stack([X, Y, self.g.height_at(X, Y) + .01]), r.random(n) * 6.3, np.array([.16, .12, .08]) * r.uniform(.3, 1.3, (n, 1)), col * r.uniform(.6, 1.2, (n, 1)), r.normal(0, .4, (n, 2)))
        tufts = [mesh(f"tuft{i}", *S.tuft(np.random.default_rng(i), (.16, .22, .30, .42)[i], 60, (.3, .34, .3, .24)[i]), self.m["grass"]) for i in range(4)]
        half = self.near / 2
        m = 110000
        X, Y = self.c[0] + r.uniform(-half, half, m), self.c[1] + r.uniform(-half, half, m)
        clear = np.ones(m, bool)
        for q in p.pads + p.aprons:
            clear &= ~inside(q["poly"], X, Y)
        for q in p.ponds:
            clear &= ~inside(q["poly"], X, Y)
        g = self.g.A[tuple(np.clip(self.g.px(np.column_stack([X, Y])).astype(int)[:, ::-1], 0, self.g.n - 1).T)]
        leafy = g[:, 1] > g[:, 0] * 1.02
        keep = clear & leafy & (self.bumps(X, Y, 1.3, 4) > .1)
        z = self.g.height_at(X, Y)
        for i in np.flatnonzero(keep)[:24000]:
            put(tufts[i % 4], (X[i], Y[i], z[i] - .05), r.random() * 6.3, r.uniform(.6, 1.5))

    def crops(self):
        """Standing plants on every parcel near the works, thinned as the ground map says."""
        import regions as R
        g, p, r, size = self.g, self.p, self.r, 1.6
        kinds = {}
        for name in {q["crop"] for q in p.parcels}:
            leaf, cover, _, _, _, tall = R.CROPS[name]
            if name in ("ploughed",):
                continue
            m = tinted(f"crop {name}", .65, grain=(5, .3), depth=.22, bump=0, colour=scale(leaf, 1.55), per_object=.14, leaf=.3)
            kinds[name] = [mesh(f"{name}{v}", *S.crop(name, tall, size * 1.08, np.random.default_rng(v)), m) for v in range(3)]
        half = self.near / 2 - 1
        x = np.arange(-half, half, size)
        X, Y = (q.ravel() + r.uniform(-.2, .2, len(x) ** 2) for q in np.meshgrid(x, x))
        X, Y = X + self.c[0], Y + self.c[1]
        k = np.clip(g.px(np.column_stack([X, Y])).astype(int), 0, g.n - 1)
        idx = g.crop[k[:, 1], k[:, 0]]
        for i in np.flatnonzero(idx):
            q = p.parcels[idx[i] - 1]
            if q["crop"] in kinds:
                put(kinds[q["crop"]][i % 3], (X[i], Y[i], self.ground_z(X[i], Y[i])), q["dir"] + pi * (i % 2), (1, 1, q["tone"] ** .5 * r.uniform(.85, 1.12)))

    def ground_z(self, x, y):
        """Soil level: the height map includes part of the canopy, which the plants replace."""
        return min(self.z(x, y) * .25, .3)

    def traffic(self):
        r, soil = self.r, self.p.soil
        people = [mesh(f"person{i}", *(lambda a: (a[0], a[1], self.m["paint2"], a[2]))(S.person(np.random.default_rng(i)))) for i in range(14)]
        for q in self.p.people:
            z = q["z"] + .15 if q["z"] else self.z(*q["p"])
            if self.is_near(*q["p"]):
                put(people[q["seed"] % 14], (*q["p"], z), q["yaw"], .97)
        for q in self.p.vehicles:
            v, f, c = S.vehicle(q["kind"], q["load"], np.random.default_rng(q["seed"]), soil)
            put(mesh("vehicle", v, f, self.m["paint"], c), (*q["p"], self.z(*q["p"])), q["yaw"])

    def smoke(self):
        """A thin plume carried off by the wind."""
        r = np.random.default_rng(self.p.seed + 77)
        wind = r.uniform(0, 6.283)
        for w in self.p.works:
            if not w["firing"] or not self.is_near(w["x"], w["y"]):
                continue
            h = self.p.core["circuits"][w["id"]]["chimney"]
            t = np.linspace(0, 1, 26)
            path = np.stack([w["x"] + cos(wind) * 95 * t ** 1.25, w["y"] + sin(wind) * 95 * t ** 1.25, h + .4 + 20 * t ** .55], 1)
            rad = .8 + 11 * t ** .9
            a = np.arange(16) / 16 * 2 * pi
            v = np.concatenate([p + np.stack([-sin(wind) * np.cos(a) * q, cos(wind) * np.cos(a) * q, np.sin(a) * q * .7], 1) for p, q in zip(path, rad)])
            m, n = material("smoke")
            g, tc = n.t, n("NewGeometry", "Position")
            puff = n("MapRange", Value=n.noise(7, 6, .62), From_Min=.46, From_Max=.72, To_Min=0, To_Max=1)
            sep = n("SeparateXYZ", 0, i0=tc), n("SeparateXYZ", 1, i0=tc)
            along = n.math("ADD", n.math("MULTIPLY", n.math("SUBTRACT", sep[0], w["x"]), cos(wind) / 95), n.math("MULTIPLY", n.math("SUBTRACT", sep[1], w["y"]), sin(wind) / 95))
            fall = n("MapRange", Value=along, From_Min=0, From_Max=.9, To_Min=1, To_Max=0)
            vol = g.nodes.new("ShaderNodeVolumePrincipled")
            vol.inputs["Color"].default_value = (.62, .61, .60, 1)
            g.links.new(n.math("MULTIPLY", puff, n.math("MULTIPLY", n.math("POWER", fall, 3.0), .16)), vol.inputs["Density"])
            o = g.nodes.new("ShaderNodeOutputMaterial")
            g.links.new(vol.outputs[0], o.inputs["Volume"])
            f = ring_faces(26, 16)
            caps = [[i, i + 1, 15 - i - 1 if i < 7 else 8, 15 - i if i < 8 else 8] for i in range(7)]
            fs = np.concatenate([f, np.array(caps), np.array(caps)[:, ::-1] + 25 * 16])
            put(mesh("plume", v, fs, m, smooth=True)).visible_shadow = False


def grid_faces_of(idx):
    a = idx
    return np.stack([a[:-1, :-1], a[1:, :-1], a[1:, 1:], a[:-1, 1:]], -1).reshape(-1, 4)


def ring_faces(m, n):
    i, j = np.meshgrid(np.arange(m - 1), np.arange(n), indexing="ij")
    k = (j + 1) % n
    return np.stack([i * n + j, i * n + k, (i + 1) * n + k, (i + 1) * n + j], -1).reshape(-1, 4)
