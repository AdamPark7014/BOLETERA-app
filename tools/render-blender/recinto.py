"""
Render fotorrealista de un recinto de Black Ticket con Blender (Cycles en la tarjeta de video).

Uso (Blender 5.x):
  blender -b -P tools/render-blender/recinto.py -- <escena.json> <salida.png> [toma] [ancho] [alto] [muestras]

  escena.json  lo genera packages/venue-engine/scripts/export-escena-3d.cjs (metros, misma proyección que el visor).
  toma         portada | arriba | platea   (por omisión portada)

Coordenadas: el visor usa three.js (Y arriba); aquí Z arriba. (x, y, z)_blender = (px, -pz, py).
La butaca se modela mirando a +Y y el giro del visor se usa tal cual (rotY).
"""

import bpy
import json
import math
import random
import sys
from mathutils import Vector

argv = sys.argv[sys.argv.index("--") + 1 :] if "--" in sys.argv else []
if len(argv) < 2:
    raise SystemExit("Uso: blender -b -P recinto.py -- escena.json salida.png [toma] [ancho] [alto] [muestras]")
SCENE_JSON, OUT = argv[0], argv[1]
SHOT = argv[2] if len(argv) > 2 else "portada"
W = int(argv[3]) if len(argv) > 3 else 2880
H = int(argv[4]) if len(argv) > 4 else 1200
SAMPLES = int(argv[5]) if len(argv) > 5 else 128
# concierto: pantallas LED, haces y teléfonos; teatro: telón, luz cálida y sala atenta.
STYLE = argv[6] if len(argv) > 6 else "concierto"

data = json.load(open(SCENE_JSON, encoding="utf-8"))
rng = random.Random(7)

# ---------------------------------------------------------------- escena limpia
bpy.ops.wm.read_factory_settings(use_empty=True)
scene = bpy.context.scene
col = scene.collection


def hex_rgb(h, mul=1.0):
    h = (h or "#808080").lstrip("#")
    if len(h) == 3:
        h = "".join(c * 2 for c in h)
    r, g, b = (int(h[i : i + 2], 16) / 255 for i in (0, 2, 4))
    # sRGB → lineal
    lin = lambda c: c / 12.92 if c <= 0.04045 else ((c + 0.055) / 1.055) ** 2.4
    return (lin(r) * mul, lin(g) * mul, lin(b) * mul, 1.0)


def link(obj):
    col.objects.link(obj)
    return obj


def mesh_obj(name, verts, faces):
    me = bpy.data.meshes.new(name)
    me.from_pydata(verts, [], faces)
    me.update()
    return link(bpy.data.objects.new(name, me))


def box(name, cx, cy, cz, sx, sy, sz):
    """Caja con centro (cx, cy, cz) y medidas totales (sx, sy, sz)."""
    x0, x1, y0, y1, z0, z1 = cx - sx / 2, cx + sx / 2, cy - sy / 2, cy + sy / 2, cz - sz / 2, cz + sz / 2
    v = [(x0, y0, z0), (x1, y0, z0), (x1, y1, z0), (x0, y1, z0), (x0, y0, z1), (x1, y0, z1), (x1, y1, z1), (x0, y1, z1)]
    f = [(0, 3, 2, 1), (4, 5, 6, 7), (0, 1, 5, 4), (1, 2, 6, 5), (2, 3, 7, 6), (3, 0, 4, 7)]
    return mesh_obj(name, v, f)


def bevel(obj, width=0.01, segments=2):
    m = obj.modifiers.new("bisel", "BEVEL")
    m.width = width
    m.segments = segments
    m.limit_method = "ANGLE"
    return m


def join(objs, name):
    bpy.ops.object.select_all(action="DESELECT")
    for o in objs:
        for m in list(o.modifiers):
            bpy.context.view_layer.objects.active = o
            bpy.ops.object.modifier_apply(modifier=m.name)
        o.select_set(True)
    bpy.context.view_layer.objects.active = objs[0]
    bpy.ops.object.join()
    objs[0].name = name
    return objs[0]


def principled(name, color=(0.5, 0.5, 0.5, 1), rough=0.5, metal=0.0, sheen=0.0, emit=None, strength=0.0):
    m = bpy.data.materials.new(name)
    m.use_nodes = True
    b = m.node_tree.nodes["Principled BSDF"]
    b.inputs["Base Color"].default_value = color
    b.inputs["Roughness"].default_value = rough
    b.inputs["Metallic"].default_value = metal
    if sheen:
        b.inputs["Sheen Weight"].default_value = sheen
    if emit:
        b.inputs["Emission Color"].default_value = emit
        b.inputs["Emission Strength"].default_value = strength
    return m


def instancer_color_material(name, fallback, rough=0.7, sheen=0.4, darken=1.0):
    """Material que toma el color de cada instancia (atributo «col» del instanciador)."""
    m = principled(name, fallback, rough=rough, sheen=sheen)
    nt = m.node_tree
    attr = nt.nodes.new("ShaderNodeAttribute")
    attr.attribute_type = "INSTANCER"
    attr.attribute_name = "col"
    mix = nt.nodes.new("ShaderNodeMix")
    mix.data_type = "RGBA"
    mix.blend_type = "MULTIPLY"
    mix.inputs["Factor"].default_value = 1.0
    mix.inputs[7].default_value = (darken, darken, darken, 1)
    nt.links.new(attr.outputs["Color"], mix.inputs[6])
    nt.links.new(mix.outputs[2], nt.nodes["Principled BSDF"].inputs["Base Color"])
    return m


def random_cloth_material(name, palette, rough=0.8):
    """Ropa variada: cada instancia toma un color de la paleta según su número aleatorio."""
    m = principled(name, palette[0], rough=rough, sheen=0.5)
    nt = m.node_tree
    info = nt.nodes.new("ShaderNodeObjectInfo")
    ramp = nt.nodes.new("ShaderNodeValToRGB")
    ramp.color_ramp.interpolation = "CONSTANT"
    els = ramp.color_ramp.elements
    els[0].color = palette[0]
    els[1].position = 0.999
    els[1].color = palette[-1]
    for i, c in enumerate(palette[1:-1], start=1):
        e = els.new(i / len(palette))
        e.color = c
    nt.links.new(info.outputs["Random"], ramp.inputs["Fac"])
    nt.links.new(ramp.outputs["Color"], nt.nodes["Principled BSDF"].inputs["Base Color"])
    return m


def scatter(name, points, inst_obj, rots=None, scales=None, colors=None):
    """Instancia `inst_obj` en cada punto con giro en Z (rot) y escala (vec3) por punto."""
    me = bpy.data.meshes.new(name)
    me.from_pydata(points, [], [])
    me.update()
    if rots is not None:
        a = me.attributes.new("rot", "FLOAT", "POINT")
        a.data.foreach_set("value", rots)
    if scales is not None:
        a = me.attributes.new("scl", "FLOAT_VECTOR", "POINT")
        a.data.foreach_set("vector", [c for s in scales for c in s])
    if colors is not None:
        a = me.attributes.new("col", "FLOAT_COLOR", "POINT")
        a.data.foreach_set("color", [c for s in colors for c in s])
    obj = link(bpy.data.objects.new(name, me))
    ng = bpy.data.node_groups.new(name + "_gn", "GeometryNodeTree")
    ng.interface.new_socket("Geometry", in_out="INPUT", socket_type="NodeSocketGeometry")
    ng.interface.new_socket("Geometry", in_out="OUTPUT", socket_type="NodeSocketGeometry")
    n = ng.nodes
    gi, go = n.new("NodeGroupInput"), n.new("NodeGroupOutput")
    iop = n.new("GeometryNodeInstanceOnPoints")
    info = n.new("GeometryNodeObjectInfo")
    info.inputs["Object"].default_value = inst_obj
    ng.links.new(gi.outputs[0], iop.inputs["Points"])
    ng.links.new(info.outputs["Geometry"], iop.inputs["Instance"])
    if rots is not None:
        na = n.new("GeometryNodeInputNamedAttribute")
        na.data_type = "FLOAT"
        na.inputs["Name"].default_value = "rot"
        cx = n.new("ShaderNodeCombineXYZ")
        ng.links.new(na.outputs["Attribute"], cx.inputs["Z"])
        e2r = n.new("FunctionNodeEulerToRotation")
        ng.links.new(cx.outputs[0], e2r.inputs[0])
        ng.links.new(e2r.outputs[0], iop.inputs["Rotation"])
    if scales is not None:
        ns = n.new("GeometryNodeInputNamedAttribute")
        ns.data_type = "FLOAT_VECTOR"
        ns.inputs["Name"].default_value = "scl"
        ng.links.new(ns.outputs["Attribute"], iop.inputs["Scale"])
    ng.links.new(iop.outputs["Instances"], go.inputs[0])
    mod = obj.modifiers.new("instancias", "NODES")
    mod.node_group = ng
    return obj


def hide_source(obj):
    obj.hide_render = True
    obj.hide_viewport = True
    obj.location.z -= 500


# ---------------------------------------------------------------- datos
seats = data["seats"]
pitch = max(0.42, min(0.62, data.get("seatSize") or 0.5))
xs = [s[0] for s in seats]
ys = [-s[2] for s in seats]
zs = [s[1] for s in seats]
stage = data.get("stage")
# El edificio envuelve butacas Y escenario (en un teatro el escenario queda fuera de la sala de butacas).
bx, by = list(xs), list(ys)
if stage:
    for sx_ in (-1, 1):
        for sy_ in (-1, 1):
            bx.append(stage["x"] + sx_ * stage["width"] / 2)
            by.append(-stage["z"] + sy_ * (stage["depth"] / 2 + 6))
minx, maxx, miny, maxy = min(bx), max(bx), min(by), max(by)
rx, ry = (maxx - minx) / 2 * 1.08 + 6, (maxy - miny) / 2 * 1.08 + 6
cx0, cy0 = (minx + maxx) / 2, (miny + maxy) / 2
top = max(zs)
stage = data.get("stage")
st_x, st_y = (stage["x"], -stage["z"]) if stage else (0.0, maxy)
# Escenario al centro (360°): hay público también detrás del escenario.
CENTER = bool(stage) and sum(1 for y in ys if y > st_y + stage["depth"] / 2) > 0.15 * len(ys)
# Alto del recinto: arriba de la última fila hay techo y parrilla.
roof_z = top + 14

# ---------------------------------------------------------------- materiales
M_CONCRETE = principled("concreto", hex_rgb("#5d5a56"), rough=0.82)
M_STEP_NOSE = principled("nariz", hex_rgb("#d9cbb0"), rough=0.5)
M_FLOOR = principled("piso", hex_rgb("#151416"), rough=0.32)
M_WALL = principled("muro", hex_rgb("#1c1b1e"), rough=0.7)
M_METAL = principled("metal", hex_rgb("#3a3a3e"), rough=0.35, metal=1.0)
M_TRUSS = principled("truss", hex_rgb("#9a9aa0"), rough=0.3, metal=1.0)
M_STAGE = principled("tarima", hex_rgb("#0d0d0e"), rough=0.25)
M_SKIN = random_cloth_material(
    "piel", [hex_rgb(c) for c in ("#8d5a3b", "#c18a64", "#e0ac84", "#6b4129", "#a8714d", "#f1c19c")], rough=0.55
)
M_CLOTH = random_cloth_material(
    "ropa",
    [
        hex_rgb(c)
        for c in (
            "#111114", "#1b1d24", "#2a2a2e", "#8f8a80", "#1f2d4a", "#4a161b",
            "#0f0f10", "#30333a", "#5d574e", "#1a1a1a", "#4e1446", "#22303f",
        )
    ],
)
M_HAIR = principled("pelo", hex_rgb("#151210"), rough=0.6)
M_SEAT = instancer_color_material("tapiz", hex_rgb("#3a2430"), rough=0.75, sheen=0.6, darken=0.55)
M_PHONE = principled("pantalla", (1, 1, 1, 1), emit=(0.85, 0.92, 1.0, 1), strength=9)

# ---------------------------------------------------------------- piezas base (fuente de las instancias)
# Butaca: mira a +Y; el respaldo queda atrás (−Y).
cush = box("cojin", 0, 0.02, 0.43, 0.46, 0.44, 0.09)
bevel(cush, 0.03, 3)
back = box("respaldo", 0, -0.2, 0.78, 0.46, 0.08, 0.62)
back.rotation_euler.x = math.radians(-12)
bevel(back, 0.03, 3)
pedestal = box("pata", 0, -0.08, 0.2, 0.06, 0.06, 0.4)
arm_l = box("brazo_i", -0.255, -0.02, 0.62, 0.04, 0.42, 0.04)
arm_r = box("brazo_d", 0.255, -0.02, 0.62, 0.04, 0.42, 0.04)
for o in (cush, back):
    o.data.materials.append(M_SEAT)
for o in (pedestal, arm_l, arm_r):
    o.data.materials.append(M_METAL)
CHAIR = join([cush, back, pedestal, arm_l, arm_r], "butaca")
bpy.ops.object.shade_smooth()
hide_source(CHAIR)

# Escalón de gradas: tapa con la cara de arriba en z=0 y alto 1 (se escala con la altura de la fila).
STEP = box("escalon", 0, -0.12, -0.5, 1.0, 0.98, 1.0)
STEP.data.materials.append(M_CONCRETE)
nose = box("nariz_esc", 0, 0.36, -0.006, 1.0, 0.025, 0.012)
nose.data.materials.append(M_STEP_NOSE)
STEP = join([STEP, nose], "escalon")
hide_source(STEP)


def person(name, seated):
    parts = []
    if seated:
        legs = box(name + "_piernas", 0, 0.16, 0.5, 0.34, 0.42, 0.14)
        shins = box(name + "_canillas", 0, 0.36, 0.25, 0.3, 0.12, 0.45)
        torso = box(name + "_torso", 0, -0.08, 0.83, 0.4, 0.24, 0.58)
        z_head = 1.27
    else:
        legs = box(name + "_piernas", 0, 0, 0.45, 0.3, 0.2, 0.9)
        shins = box(name + "_pies", 0, 0.05, 0.04, 0.3, 0.28, 0.08)
        torso = box(name + "_torso", 0, 0, 1.2, 0.42, 0.24, 0.6)
        z_head = 1.64
    for o in (legs, shins):
        o.data.materials.append(M_CLOTH)
        bevel(o, 0.04, 2)
    torso.data.materials.append(M_CLOTH)
    bevel(torso, 0.08, 3)
    bpy.ops.mesh.primitive_uv_sphere_add(radius=0.11, location=(0, 0, z_head), segments=16, ring_count=10)
    head = bpy.context.active_object
    head.scale = (0.92, 1.0, 1.12)
    head.data.materials.append(M_SKIN)
    bpy.ops.mesh.primitive_uv_sphere_add(radius=0.118, location=(0, -0.02, z_head + 0.04), segments=16, ring_count=10)
    hair = bpy.context.active_object
    hair.scale = (0.95, 1.0, 0.85)
    hair.data.materials.append(M_HAIR)
    bpy.ops.mesh.primitive_cylinder_add(radius=0.05, depth=0.12, location=(0, 0, z_head - 0.16))
    neck = bpy.context.active_object
    neck.data.materials.append(M_SKIN)
    arms = []
    for side in (-1, 1):
        a = box(f"{name}_brazo{side}", side * 0.25, 0.02 if seated else 0, (0.78 if seated else 1.12), 0.1, 0.12, 0.5)
        a.data.materials.append(M_CLOTH)
        bevel(a, 0.04, 2)
        arms.append(a)
    parts = [torso, legs, shins, head, hair, neck, *arms]
    for p in parts:
        p.parent = None
    o = join(parts, name)
    bpy.ops.object.shade_smooth()
    hide_source(o)
    return o


SEATED = person("sentado", True)
STANDING = person("de_pie", False)

PHONE = mesh_obj("telefono", [(-0.035, 0, -0.07), (0.035, 0, -0.07), (0.035, 0, 0.07), (-0.035, 0, 0.07)], [(0, 1, 2, 3)])
PHONE.data.materials.append(M_PHONE)
hide_source(PHONE)

# ---------------------------------------------------------------- gradas, butacas y público
seat_pts, seat_rot, seat_col = [], [], []
step_pts, step_scl, step_rot = [], [], []
ppl_pts, ppl_rot = [], []
phone_pts, phone_rot = [], []
for x, py, pz, rot, color, taken in seats:
    y = -pz
    z = py - 0.16  # el visor sube la butaca 0.16 sobre su escalón
    seat_pts.append((x, y, z))
    seat_rot.append(rot)
    c = hex_rgb(color)
    # Tapiz real: el color de la zona apagado y algo desaturado (no el color plano del plano 2D).
    g = (c[0] + c[1] + c[2]) / 3
    seat_col.append(((c[0] * 0.75 + g * 0.25), (c[1] * 0.75 + g * 0.25), (c[2] * 0.75 + g * 0.25), 1))
    if z > 0.05:
        step_pts.append((x, y, z))
        # Losa de la grada: solo el peralte de la fila y un canto de losa, no una torre hasta el piso
        # (los niveles altos van en voladizo sobre el pasillo, como en una arena real).
        step_scl.append((pitch * 1.04, 1.0, min(z, 1.1)))
        step_rot.append(rot)
    if taken:
        ppl_pts.append((x, y, z))
        ppl_rot.append(rot + rng.uniform(-0.18, 0.18))
        if STYLE == "concierto" and rng.random() < 0.035:
            fx, fy = -math.sin(rot), math.cos(rot)
            phone_pts.append((x + fx * 0.25 + rng.uniform(-0.1, 0.1), y + fy * 0.25, z + 1.45 + rng.uniform(0, 0.35)))
            phone_rot.append(rot)

scatter("gradas", step_pts, STEP, rots=step_rot, scales=step_scl)
scatter("butacas", seat_pts, CHAIR, rots=seat_rot, colors=seat_col)
scatter("publico", ppl_pts, SEATED, rots=ppl_rot)


# Pista de pie: gente repartida en el polígono, más apretada cerca del escenario.
def inside(px, py, poly):
    hit = False
    j = len(poly) - 1
    for i in range(len(poly)):
        xi, yi = poly[i]
        xj, yj = poly[j]
        if (yi > py) != (yj > py) and px < (xj - xi) * (py - yi) / (yj - yi + 1e-12) + xi:
            hit = not hit
        j = i
    return hit


stand_pts, stand_rot = [], []
for zone in data.get("ga", []):
    poly = [(p[0], -p[1]) for p in zone["points"]]
    zx = [p[0] for p in poly]
    zy = [p[1] for p in poly]
    want = int(min(7000, zone.get("capacity", 0) * 0.62))
    tries = 0
    span_y = max(zy) - min(zy) or 1
    while len(stand_pts) < want and tries < want * 40:
        tries += 1
        px, py = rng.uniform(min(zx), max(zx)), rng.uniform(min(zy), max(zy))
        if not inside(px, py, poly):
            continue
        # Cuanto más cerca del escenario, más gente.
        near = 1 - min(1, abs(py - st_y) / span_y)
        if rng.random() > 0.35 + 0.65 * near:
            continue
        stand_pts.append((px, py, 0.0))
        ang = math.atan2(-(st_x - px), (st_y - py))  # mirar al escenario
        stand_rot.append(ang + rng.uniform(-0.35, 0.35))
        if STYLE == "concierto" and rng.random() < 0.05:
            fx, fy = -math.sin(ang), math.cos(ang)
            phone_pts.append((px + fx * 0.3, py + fy * 0.3, 1.85 + rng.uniform(0, 0.3)))
            phone_rot.append(ang)
    floor_poly = mesh_obj("pista_" + zone["name"], [(p[0], p[1], 0.012) for p in poly], [tuple(range(len(poly)))])
    floor_poly.data.materials.append(principled("pista", hex_rgb("#0c0c0d"), rough=0.6))

if stand_pts:
    scatter("publico_pie", stand_pts, STANDING, rots=stand_rot)
if phone_pts:
    scatter("telefonos", phone_pts, PHONE, rots=phone_rot)

# ---------------------------------------------------------------- recinto
floor = mesh_obj("piso", [(cx0 - rx * 2, cy0 - ry * 2, 0), (cx0 + rx * 2, cy0 - ry * 2, 0), (cx0 + rx * 2, cy0 + ry * 2, 0), (cx0 - rx * 2, cy0 + ry * 2, 0)], [(0, 1, 2, 3)])
floor.data.materials.append(M_FLOOR)

# Muro perimetral y techo: elipse alrededor de las gradas.
N = 96
ring = [(cx0 + math.cos(2 * math.pi * i / N) * rx, cy0 + math.sin(2 * math.pi * i / N) * ry) for i in range(N)]
wall_v = [(x, y, 0) for x, y in ring] + [(x, y, roof_z) for x, y in ring]
wall_f = [(i, (i + 1) % N, N + (i + 1) % N, N + i) for i in range(N)]
wall = mesh_obj("muro", wall_v, wall_f)
wall.data.materials.append(M_WALL)
roof = mesh_obj("techo", [(x, y, roof_z) for x, y in ring], [tuple(range(N))])
roof.data.materials.append(principled("techo", hex_rgb("#08080a"), rough=0.9))

# Cinta LED alrededor, en la parte alta del muro (como en las arenas reales).
band_z = top + 2.5
band_v = [(cx0 + math.cos(2 * math.pi * i / N) * (rx - 0.3), cy0 + math.sin(2 * math.pi * i / N) * (ry - 0.3), band_z) for i in range(N)]
band_v += [(x, y, band_z + 1.4) for x, y, _ in band_v]
band = mesh_obj("cinta_led", band_v, [(i, (i + 1) % N, N + (i + 1) % N, N + i) for i in range(N)])
m_band = principled("cinta", (0, 0, 0, 1), emit=hex_rgb("#ffb35a"), strength=3.5)
band.data.materials.append(m_band)

# Parrilla del techo: luces de trabajo apagadas (puntos cálidos tenues) para dar escala.
for i in range(10):
    for j in range(6):
        lx = cx0 - rx * 0.7 + i * (rx * 1.4 / 9)
        ly = cy0 - ry * 0.6 + j * (ry * 1.2 / 5)
        bpy.ops.mesh.primitive_cylinder_add(radius=0.35, depth=0.25, location=(lx, ly, roof_z - 0.4))
        lamp = bpy.context.active_object
        lamp.data.materials.append(principled("lampara", (0, 0, 0, 1), emit=hex_rgb("#ffd7a0"), strength=2.0))

def beam_cone(origin, direction, color, length, angle):
    """Haz visible en el humo: cono emisivo y aditivo que se desvanece con la distancia."""
    r_end = math.tan(angle / 2) * length * 1.1
    bpy.ops.mesh.primitive_cone_add(vertices=32, radius1=0.12, radius2=r_end, depth=length, end_fill_type="NOTHING")
    c = bpy.context.active_object
    # El cono nace en el foco y se abre hacia `direction`.
    c.location = Vector(origin) + direction * (length / 2)
    c.rotation_euler = direction.to_track_quat("-Z", "Y").to_euler()
    c.rotation_euler.rotate_axis("X", math.pi)
    m = bpy.data.materials.new("haz")
    m.use_nodes = True
    nt = m.node_tree
    nt.nodes.remove(nt.nodes["Principled BSDF"])
    tc = nt.nodes.new("ShaderNodeTexCoord")
    sep = nt.nodes.new("ShaderNodeSeparateXYZ")
    nt.links.new(tc.outputs["Generated"], sep.inputs[0])
    # Generated Z: 0 en la base ancha, 1 en la punta (foco). Más brillo cerca del foco.
    pw = nt.nodes.new("ShaderNodeMath")
    pw.operation = "POWER"
    pw.inputs[1].default_value = 3.0
    nt.links.new(sep.outputs["Z"], pw.inputs[0])
    lw = nt.nodes.new("ShaderNodeLayerWeight")
    lw.inputs["Blend"].default_value = 0.55
    inv = nt.nodes.new("ShaderNodeMath")
    inv.operation = "SUBTRACT"
    inv.inputs[0].default_value = 1.0
    nt.links.new(lw.outputs["Facing"], inv.inputs[1])
    mul = nt.nodes.new("ShaderNodeMath")
    mul.operation = "MULTIPLY"
    nt.links.new(pw.outputs[0], mul.inputs[0])
    nt.links.new(inv.outputs[0], mul.inputs[1])
    em = nt.nodes.new("ShaderNodeEmission")
    em.inputs["Color"].default_value = (*color, 1)
    sc = nt.nodes.new("ShaderNodeMath")
    sc.operation = "MULTIPLY"
    sc.inputs[1].default_value = 0.35
    nt.links.new(mul.outputs[0], sc.inputs[0])
    nt.links.new(sc.outputs[0], em.inputs["Strength"])
    tr = nt.nodes.new("ShaderNodeBsdfTransparent")
    add = nt.nodes.new("ShaderNodeAddShader")
    nt.links.new(tr.outputs[0], add.inputs[0])
    nt.links.new(em.outputs[0], add.inputs[1])
    nt.links.new(add.outputs[0], nt.nodes["Material Output"].inputs["Surface"])
    c.data.materials.append(m)
    c.visible_shadow = False
    return c


# ---------------------------------------------------------------- escenario
if stage and stage.get("kind") != "field":
    sw, sd, sh = stage["width"], stage["depth"], max(1.2, stage["height"])
    deck = box("tarima", st_x, st_y, sh / 2, sw, sd, sh)
    deck.data.materials.append(M_STAGE)
    lip = box("filo", st_x, st_y - sd / 2, sh - 0.03, sw, 0.08, 0.06)
    lip.data.materials.append(principled("filo", (0, 0, 0, 1), emit=hex_rgb("#ffffff"), strength=6))
    if STYLE == "concierto":
        # Pantalla LED de fondo con un visual de concierto (ondas de color).
        scr_w, scr_h = sw * 0.92, min(14, sw * 0.5)
        scr = mesh_obj(
            "pantalla",
            [(st_x - scr_w / 2, st_y + sd / 2, sh + 0.6), (st_x + scr_w / 2, st_y + sd / 2, sh + 0.6),
             (st_x + scr_w / 2, st_y + sd / 2, sh + 0.6 + scr_h), (st_x - scr_w / 2, st_y + sd / 2, sh + 0.6 + scr_h)],
            [(0, 1, 2, 3)],
        )
        scr.data.uv_layers.new(name="UVMap")
        for i, uv in enumerate([(0, 0), (1, 0), (1, 1), (0, 1)]):
            scr.data.uv_layers[0].data[i].uv = uv
        m_scr = bpy.data.materials.new("led")
        m_scr.use_nodes = True
        nt = m_scr.node_tree
        nt.nodes.remove(nt.nodes["Principled BSDF"])
        em = nt.nodes.new("ShaderNodeEmission")
        tex = nt.nodes.new("ShaderNodeTexNoise")
        tex.inputs["Scale"].default_value = 1.6
        tex.inputs["Detail"].default_value = 2
        tex.inputs["Distortion"].default_value = 0.6
        ramp = nt.nodes.new("ShaderNodeValToRGB")
        # El ruido vive entre 0.3 y 0.7: ahí se reparte el visual (morado, rosa, naranja).
        ramp.color_ramp.elements[0].position = 0.32
        ramp.color_ramp.elements[0].color = hex_rgb("#1a0640")
        ramp.color_ramp.elements[1].position = 0.68
        ramp.color_ramp.elements[1].color = hex_rgb("#ffb347")
        e = ramp.color_ramp.elements.new(0.45)
        e.color = hex_rgb("#6a1bd6")
        e = ramp.color_ramp.elements.new(0.56)
        e.color = hex_rgb("#ff2d7a")
        nt.links.new(tex.outputs["Fac"], ramp.inputs["Fac"])
        nt.links.new(ramp.outputs["Color"], em.inputs["Color"])
        em.inputs["Strength"].default_value = 2.2
        nt.links.new(em.outputs[0], nt.nodes["Material Output"].inputs["Surface"])
        scr.data.materials.append(m_scr)
        if CENTER:
            # 360°: nada de muro de pantallas; un cubo de pantallas colgado sobre el escenario.
            scr.hide_render = True
            cube = box("cubo_led", st_x, st_y, sh + 15, min(12, sw * 0.5), min(12, sw * 0.5), 5)
            cube.data.materials.append(m_scr)
        # Pantallas laterales.
        for side in (-1, 1) if not CENTER else ():
            sx = st_x + side * (sw / 2 + 4)
            s2 = box(f"pantalla_lat{side}", sx, st_y + sd * 0.2, sh + 7, 5.5, 0.2, 9)
            s2.data.materials.append(m_scr)
        # Truss sobre el escenario.
        tz = sh + scr_h + 3
        for dy in (-sd / 2, 0, sd / 2):
            t = box("truss", st_x, st_y + dy, tz, sw + 6, 0.45, 0.45)
            t.data.materials.append(M_TRUSS)
        for side in (-1, 1) if not CENTER else ():
            for dy in (-sd / 2, sd / 2):
                t = box("torre", st_x + side * (sw / 2 + 3), st_y + dy, tz / 2, 0.45, 0.45, tz)
                t.data.materials.append(M_TRUSS)
        # Cañones: haces de color desde el truss hacia el público y hacia arriba.
        beam_cols = ["#ff2d95", "#3d7bff", "#ffffff", "#ffa630", "#a45bff", "#3dd6ff"]
        k = 0
        for dy in (-sd / 2, 0):
            for i in range(9):
                lx = st_x - sw / 2 + i * sw / 8
                L = bpy.data.lights.new(f"haz{k}", "SPOT")
                L.energy = 250000
                L.spot_size = math.radians(2.2)
                L.spot_blend = 0.35
                L.color = hex_rgb(beam_cols[k % len(beam_cols)])[:3]
                L.shadow_soft_size = 0.05
                ob = link(bpy.data.objects.new(f"haz{k}", L))
                ob.location = (lx, st_y + dy, tz - 0.5)
                # Apunta hacia el público, abanico.
                # Haces en abanico hacia el aire sobre el público (como en un show), no encima de la gente.
                tgt = Vector((lx + rng.uniform(-40, 40), st_y - rng.uniform(25, 70), rng.uniform(14, 34)))
                d = tgt - ob.location
                ob.rotation_euler = d.to_track_quat("-Z", "Y").to_euler()
                k += 1
    else:
        # Teatro: telón de terciopelo al fondo y bambalinas, con pliegues.
        cur = box("telon", st_x, st_y + sd / 2 - 0.3, sh + 6, sw * 0.98, 0.15, 12)
        m_cur = principled("terciopelo", hex_rgb("#6a0a14"), rough=0.85, sheen=0.25)
        ntc = m_cur.node_tree
        # Pliegues verticales del telón.
        tco = ntc.nodes.new("ShaderNodeTexCoord")
        wv = ntc.nodes.new("ShaderNodeTexWave")
        wv.wave_type = "BANDS"
        wv.bands_direction = "X"
        wv.inputs["Scale"].default_value = 0.9
        wv.inputs["Distortion"].default_value = 1.5
        ntc.links.new(tco.outputs["Object"], wv.inputs["Vector"])
        bump = ntc.nodes.new("ShaderNodeBump")
        bump.inputs["Strength"].default_value = 0.45
        bump.inputs["Distance"].default_value = 0.15
        ntc.links.new(wv.outputs["Fac"], bump.inputs["Height"])
        ntc.links.new(bump.outputs["Normal"], ntc.nodes["Principled BSDF"].inputs["Normal"])
        cur.data.materials.append(m_cur)
        val = box("bambalina", st_x, st_y - sd / 2 + 0.6, sh + 10.5, sw * 1.02, 0.15, 3)
        val.data.materials.append(m_cur)
        for side in (-1, 1):
            pros = box("proscenio", st_x + side * (sw / 2 + 1.5), st_y - sd / 2, sh + 7, 3, 1.2, 14 + sh)
            pros.data.materials.append(M_WALL)
        arch = box("arco", st_x, st_y - sd / 2, sh + 14.5, sw + 6, 1.2, 3)
        arch.data.materials.append(M_WALL)
        for side in (-1, 1):
            leg = box("pierna", st_x + side * (sw / 2 - 1.2), st_y - sd / 2 + 0.6, sh + 6, 2.4, 0.15, 12)
            leg.data.materials.append(m_cur)
        # Calle de luz cálida sobre el escenario.
        for i in range(5):
            L = bpy.data.lights.new(f"cenital{i}", "SPOT")
            L.energy = 26000
            L.spot_size = math.radians(30)
            L.spot_blend = 0.6
            L.color = hex_rgb("#ffd6a0")[:3]
            ob = link(bpy.data.objects.new(f"cenital{i}", L))
            ob.location = (st_x - sw * 0.35 + i * sw * 0.175, st_y, sh + 13)
            ob.rotation_euler = (0, 0, 0)
    # Banda en el escenario (siluetas contra la pantalla).
    band_pts = [(st_x + dx, st_y + dy, sh) for dx, dy in ((-5, 2), (-1.5, 3.5), (0, -1.5), (2.5, 3), (6, 1.8))]
    band_rot = [math.pi + rng.uniform(-0.3, 0.3) for _ in band_pts]
    scatter("banda", band_pts, STANDING, rots=band_rot)
    # Luz de frente al escenario.
    for side in (-1, 1):
        L = bpy.data.lights.new("frente", "SPOT")
        L.energy = 60000 if STYLE == "concierto" else 22000
        L.spot_size = math.radians(35)
        L.color = hex_rgb("#ffe2c0")[:3]
        ob = link(bpy.data.objects.new("frente", L))
        ob.location = (st_x + side * 12, st_y - sd - 18, sh + 14)
        # Concierto: al centro del escenario; teatro: a los actores (abajo), no al telón.
        d = Vector((st_x, st_y - (sd * 0.25 if STYLE != "concierto" else 0), sh + (2 if STYLE == "concierto" else 0.8))) - ob.location
        ob.rotation_euler = d.to_track_quat("-Z", "Y").to_euler()

# Luz de sala: focos cálidos bajos sobre las gradas para que se lean las butacas.
for i in range(14):
    a = 2 * math.pi * i / 14
    L = bpy.data.lights.new(f"sala{i}", "SPOT")
    L.energy = 30000
    L.spot_size = math.radians(55)
    L.spot_blend = 0.9
    L.color = hex_rgb("#ffe6c8")[:3]
    ob = link(bpy.data.objects.new(f"sala{i}", L))
    ob.location = (cx0 + math.cos(a) * rx * 0.35, cy0 + math.sin(a) * ry * 0.35, roof_z - 1)
    d = Vector((cx0 + math.cos(a) * rx * 0.8, cy0 + math.sin(a) * ry * 0.8, top * 0.5)) - ob.location
    ob.rotation_euler = d.to_track_quat("-Z", "Y").to_euler()

# Lavado general desde el techo: la grada se lee sin quitarle el aire de concierto.
L = bpy.data.lights.new("lavado", "AREA")
L.shape = "ELLIPSE"
L.size = rx * 1.6
L.size_y = ry * 1.6
L.energy = 40000 if STYLE == "concierto" else 9000
L.color = hex_rgb("#e8eeff")[:3]
ob = link(bpy.data.objects.new("lavado", L))
ob.location = (cx0, cy0, roof_z - 0.8)

# Humo: volumen tenue en todo el recinto para que se vean los haces.
haze = box("humo", cx0, cy0, roof_z / 2, rx * 2, ry * 2, roof_z)
m_haze = bpy.data.materials.new("humo")
m_haze.use_nodes = True
nt = m_haze.node_tree
nt.nodes.remove(nt.nodes["Principled BSDF"])
vol = nt.nodes.new("ShaderNodeVolumePrincipled")
vol.inputs["Density"].default_value = 0.0006
vol.inputs["Anisotropy"].default_value = 0.7
vol.inputs["Color"].default_value = (0.92, 0.94, 1.0, 1)
nt.links.new(vol.outputs[0], nt.nodes["Material Output"].inputs["Volume"])
haze.data.materials.append(m_haze)
# Más humo frente al escenario, donde viven los haces (como la máquina de humo de un show).
if stage and STYLE == "concierto":
    haze2 = box("humo_escenario", st_x, st_y - 30, roof_z / 2, stage["width"] + 50, 70, roof_z)
    m_h2 = m_haze.copy()
    m_h2.node_tree.nodes["Principled Volume"].inputs["Density"].default_value = 0.005
    haze2.data.materials.append(m_h2)

# Mundo casi negro.
world = bpy.data.worlds.new("mundo")
scene.world = world
world.use_nodes = True
world.node_tree.nodes["Background"].inputs["Color"].default_value = (0.004, 0.004, 0.006, 1)

# ---------------------------------------------------------------- cámara
cam_data = bpy.data.cameras.new("camara")
cam = link(bpy.data.objects.new("camara", cam_data))
scene.camera = cam
target = Vector((st_x, st_y - 6, 4))
if SHOT == "arriba":
    cam.location = (cx0 + 0.01, cy0 - ry * 0.25, roof_z * 2.4)
    cam_data.lens = 24
    target = Vector((cx0, cy0 + 2, 0))
elif SHOT == "platea":
    # Desde una fila media de la grada de enfrente, a la altura de los ojos.
    back_y = cy0 - (st_y - cy0) * 0.85
    near = min(seat_pts, key=lambda p: (p[0] - cx0) ** 2 + (p[1] - back_y) ** 2)
    cam.location = (near[0], near[1], near[2] + 1.2)
    cam_data.lens = 26
    target = Vector((st_x, st_y, 6))
else:
    # Portada: desde lo alto de la grada trasera, en diagonal, con escenario, pista y gradas.
    # Desde lo alto de la grada de enfrente del escenario, por encima de la última fila (sin gente
    # pegada a la lente), un poco cargada a un lado para que se vea la curva de las gradas.
    mx = sum(p[0] for p in seat_pts) / len(seat_pts)
    my = sum(p[1] for p in seat_pts) / len(seat_pts)
    vx, vy = mx - st_x, my - st_y
    vn = math.hypot(vx, vy)
    # Escenario al centro (360°): se mira desde el lado sur.
    vx, vy = (vx / vn, vy / vn) if vn > 3 else (0.0, -1.0)
    pool = seat_pts
    if STYLE == "teatro":
        # Teatro de herradura (palcos en pisos): con todas las butacas el «fondo» son los palcos altos
        # y la toma queda en picada. Se toma la luneta (piso bajo) y se mira al escenario de frente.
        z0 = min(p[2] for p in seat_pts)
        low = [p for p in seat_pts if p[2] < z0 + 2.5]
        if len(low) > 40 and max(p[2] for p in seat_pts) - z0 > 8:
            pool = low
    proj = sorted(pool, key=lambda p: (p[0] - st_x) * vx + (p[1] - st_y) * vy)
    far = proj[int(len(proj) * 0.9) :]
    fx = sum(p[0] for p in far) / len(far)
    fy = sum(p[1] for p in far) / len(far)
    fz = max(p[2] for p in far)
    side = rx * 0.14
    px_, py_ = fx - vy * side, fy + vx * side
    # Altura: mirar al escenario unos 20° hacia abajo; nunca dentro de una grada (2 m sobre la butaca
    # más alta que quede cerca de la cámara).
    dist = math.hypot(px_ - st_x, py_ - st_y)
    near_z = max([p[2] for p in seat_pts if (p[0] - px_) ** 2 + (p[1] - py_) ** 2 < 16] or [0])
    cz = max(near_z + 2.2, min(fz + 3.2, dist * 0.36))
    cam.location = (px_, py_, cz)
    cam_data.lens = 32
    target = Vector((st_x, st_y - 10, 6))
    if pool is not seat_pts:
        # Luneta: un poco por encima de la última fila, a la boca del escenario y con lente abierta
        # para que entren los palcos a los lados.
        # Sobre el eje del escenario, detrás de la última fila de luneta y alto (bajo el primer palco).
        reach = (proj[-1][0] - st_x) * vx + (proj[-1][1] - st_y) * vy
        bx, by = st_x + vx * (reach - 1.0), st_y + vy * (reach - 1.0)
        cam.location = (bx, by, fz + 5.5)
        cam_data.lens = 20
        target = Vector((st_x, st_y, 1.2))
if SHOT == "portada" and CENTER:
    target = Vector((st_x, st_y, 7))
cam.rotation_euler = (target - Vector(cam.location)).to_track_quat("-Z", "Y").to_euler()
cam_data.clip_end = 2000

# ---------------------------------------------------------------- render
scene.render.engine = "CYCLES"
prefs = bpy.context.preferences.addons["cycles"].preferences
for kind in ("OPTIX", "CUDA"):
    try:
        prefs.compute_device_type = kind
        prefs.get_devices()
        if any(d.type == kind for d in prefs.devices):
            break
    except Exception:
        continue
for d in prefs.devices:
    d.use = d.type != "CPU"
scene.cycles.device = "GPU"
scene.cycles.samples = SAMPLES
scene.cycles.use_adaptive_sampling = True
scene.cycles.use_denoising = True
scene.cycles.volume_step_rate = 4.0
scene.cycles.max_bounces = 6
scene.cycles.volume_bounces = 0
scene.render.resolution_x = W
scene.render.resolution_y = H
scene.render.film_transparent = False
try:
    scene.view_settings.view_transform = "AgX"
    scene.view_settings.look = "AgX - Punchy"
except Exception:
    pass
scene.view_settings.exposure = 0.5
scene.render.image_settings.file_format = "PNG"
scene.render.filepath = OUT
print(f"[recinto] {len(seat_pts)} butacas, {len(ppl_pts)} sentados, {len(stand_pts)} de pie, {len(phone_pts)} teléfonos")
bpy.ops.render.render(write_still=True)
print("[recinto] listo:", OUT)
