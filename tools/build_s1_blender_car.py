import bpy
import bmesh
import os
import json
import struct
import math
from mathutils import Vector, Matrix, Euler

REPO_DIR = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
CACHE_DIR = os.path.normpath(os.path.join(REPO_DIR, "..", ".autopilot-state", "artifacts", "Star-Rush-Reborn", "cc0-cache"))
OUT_DIR = os.path.join(REPO_DIR, "assets", "s1", "runtime")
os.makedirs(OUT_DIR, exist_ok=True)


def make_mat(name, color, roughness=0.3, metallic=0.0, clearcoat=0.0, emission=None, emission_strength=0.0):
    m = bpy.data.materials.new(name=name)
    m.use_nodes = True
    bsdf = m.node_tree.nodes.get("Principled BSDF")
    if bsdf:
        bsdf.inputs["Base Color"].default_value = (*color, 1.0)
        bsdf.inputs["Roughness"].default_value = roughness
        bsdf.inputs["Metallic"].default_value = metallic
        if "Coat Weight" in bsdf.inputs:
            bsdf.inputs["Coat Weight"].default_value = clearcoat
        if emission and emission_strength > 0:
            if "Emission Color" in bsdf.inputs:
                bsdf.inputs["Emission Color"].default_value = (*emission, 1.0)
            if "Emission Strength" in bsdf.inputs:
                bsdf.inputs["Emission Strength"].default_value = emission_strength
    return m


def bl_imported_to_carconcept_gltf(wp):
    """Blender import_scene.gltf converts glTF Y-up (cx, cy, cz) -> Blender Z-up (bx=cx, by=-cz, bz=cy).
    Recover exact CarConcept glTF world (cx=left, cy=up, cz=front)!"""
    return wp.x, wp.z, -wp.y


def sr_to_bl(sx, sy, sz):
    """Star-Rush car local (+X front, +Y up, +Z right) -> Blender pre-export_yup (bx=sx, by=-sz, bz=sy)
    so Blender glTF export_yup=True outputs exact Star-Rush (+X front, +Y up, +Z right)!"""
    return Vector((sx, -sz, sy))


def warp_pt_to_blender(cx, cy, cz):
    """Map CarConcept glTF (+Z front, +Y up, +X left) -> Star-Rush (+X front, +Y up, +Z right) -> Blender Z-up."""
    # CarConcept front axle cz ≈ +1.485, rear axle cz ≈ -1.314 -> Star-Rush front axle +1.06, rear axle -1.02
    k_mid = 2.08 / (1.48485 - (-1.31410))
    if cz < -1.31410:
        sx = -1.02 + (cz - (-1.31410)) * 0.895
    elif cz > 1.48485:
        sx = 1.06 + (cz - 1.48485) * 0.720
    else:
        sx = (cz - 0.085375) * k_mid + 0.02
    sy = cy * 0.82 + 0.062
    sz = -cx * (0.925 / 0.980)
    return sr_to_bl(sx, sy, sz)


def add_sr_box(bm, center_sr, size_sr, mat_idx=0, rot_sr=(0.0, 0.0, 0.0)):
    ret = bmesh.ops.create_cube(bm, size=1.0)
    vs = ret["verts"]
    rot_m = Euler(rot_sr, "XYZ").to_matrix().to_4x4()
    scale_m = Matrix.Diagonal((size_sr[0], size_sr[1], size_sr[2], 1.0))
    tr_m = Matrix.Translation(center_sr) @ rot_m @ scale_m
    r_x90 = Matrix(((1, 0, 0, 0), (0, 0, -1, 0), (0, 1, 0, 0), (0, 0, 0, 1)))
    bmesh.ops.transform(bm, matrix=r_x90 @ tr_m, verts=vs)
    for v in vs:
        for f in v.link_faces:
            if all(fv in vs for fv in f.verts):
                f.material_index = mat_idx
    return vs


def add_sr_cyl(bm, p0_sr, p1_sr, r0, r1=None, segs=18, mat_idx=0, cap=True):
    if r1 is None:
        r1 = r0
    v0 = sr_to_bl(*p0_sr)
    v1 = sr_to_bl(*p1_sr)
    dv = v1 - v0
    if dv.length < 1e-5:
        return []
    ret = bmesh.ops.create_cone(bm, cap_ends=cap, cap_tris=False, segments=segs, radius1=r0, radius2=r1, depth=dv.length)
    vs = ret["verts"]
    quat = Vector((0, 0, 1)).rotation_difference(dv.normalized())
    bmesh.ops.transform(bm, matrix=Matrix.Translation((v0 + v1) * 0.5) @ quat.to_matrix().to_4x4(), verts=vs)
    for v in vs:
        for f in v.link_faces:
            if all(fv in vs for fv in f.verts):
                f.material_index = mat_idx
    return vs


def build_supercar():
    bpy.ops.wm.read_factory_settings(use_empty=True)
    src_glb = os.path.join(CACHE_DIR, "CarConcept.glb")
    bpy.ops.import_scene.gltf(filepath=src_glb)

    # Strictly strip trademark / plate / hidden under-hood nodes per a1dbv CC-BY-4.0 hygiene
    trademark_keywords = ("License", "Emblem", "Engine", "Axles", "Spring", "Suspension")
    keep_interior = {"InteriorDashMid", "InteriorSeatsColor2", "InteriorRearHatch", "InteriorPillar"}

    src_meshes = [o for o in bpy.data.objects if o.type == "MESH"]

    # Measure exact Front-Left wheel hub center from imported WheelFrontL Rim/Disc vertices!
    fl_xs, fl_ys, fl_zs = [], [], []
    for obj in src_meshes:
        oname = obj.name
        if oname.startswith("WheelFrontL") and "Pad" not in oname and "Tire" not in oname:
            mw = obj.matrix_world
            for v in obj.data.vertices:
                cx, cy, cz = bl_imported_to_carconcept_gltf(mw @ v.co)
                fl_xs.append(cx)
                fl_ys.append(cy)
                fl_zs.append(cz)
    assert fl_xs, "Failed to locate WheelFrontL vertices in CarConcept.glb"
    w_cx = 0.5 * (min(fl_xs) + max(fl_xs))
    w_cy = 0.5 * (min(fl_ys) + max(fl_ys))
    w_cz = 0.5 * (min(fl_zs) + max(fl_zs))
    fl_rad = 0.5 * max(max(fl_ys) - min(fl_ys), max(fl_zs) - min(fl_zs))
    print(f"Measured WheelFrontL glTF hub=({w_cx:.4f}, {w_cy:.4f}, {w_cz:.4f}), rim_rad={fl_rad:.4f}")

    mats = {
        "Car_PrimaryPaint": make_mat("Car_PrimaryPaint", (0.06, 0.36, 0.82), roughness=0.14, metallic=0.58, clearcoat=1.0),
        "Car_CarbonAero": make_mat("Car_CarbonAero", (0.07, 0.08, 0.10), roughness=0.24, metallic=0.25, clearcoat=0.8),
        "Car_CanopyGlass": make_mat("Car_CanopyGlass", (0.04, 0.08, 0.13), roughness=0.02, metallic=0.15, clearcoat=1.0),
        "Car_GrilleHoneycomb": make_mat("Car_GrilleHoneycomb", (0.03, 0.035, 0.042), roughness=0.45, metallic=0.65),
        "Car_HeadlampOptic": make_mat("Car_HeadlampOptic", (1.0, 0.96, 0.88), roughness=0.05, metallic=0.1, emission=(1.0, 0.95, 0.84), emission_strength=5.2),
        "Car_TaillampRuby": make_mat("Car_TaillampRuby", (1.0, 0.06, 0.14), roughness=0.05, metallic=0.1, emission=(1.0, 0.05, 0.12), emission_strength=6.5),
        "Car_AlloyRim": make_mat("Car_AlloyRim", (0.86, 0.89, 0.94), roughness=0.14, metallic=0.92, clearcoat=0.7),
        "Car_DarkBarrel": make_mat("Car_DarkBarrel", (0.11, 0.13, 0.17), roughness=0.28, metallic=0.85),
        "Car_TireRubber": make_mat("Car_TireRubber", (0.07, 0.075, 0.085), roughness=0.68, metallic=0.02),
        "Car_BrakeRotor": make_mat("Car_BrakeRotor", (0.72, 0.76, 0.81), roughness=0.22, metallic=0.90),
        "Car_BrakeCaliper": make_mat("Car_BrakeCaliper", (0.92, 0.14, 0.10), roughness=0.18, metallic=0.45, clearcoat=0.9),
        "Car_TitaniumExhaust": make_mat("Car_TitaniumExhaust", (0.68, 0.64, 0.74), roughness=0.16, metallic=0.95),
    }
    mat_list = list(mats.values())
    mat_idx = {name: i for i, name in enumerate(mats.keys())}

    bm_body = bmesh.new()
    bm_wheel_l = bmesh.new()
    bm_rotor_l = bmesh.new()

    for obj in src_meshes:
        oname = obj.name
        if any(k.lower() in oname.lower() for k in trademark_keywords):
            continue
        if oname.startswith("Interior") and oname not in keep_interior:
            continue

        is_wheel = oname.startswith("Wheel")
        if is_wheel:
            is_caliper = "Pad" in oname
            is_fl_wheel = oname.startswith("WheelFrontL") and not is_caliper
            if not is_caliper and not is_fl_wheel:
                continue

        me = obj.data
        mw = obj.matrix_world
        det_neg = mw.determinant() < 0

        for poly in me.polygons:
            mname = me.materials[poly.material_index].name if (poly.material_index < len(me.materials) and me.materials[poly.material_index]) else ""
            if "License" in mname:
                continue

            if is_wheel and "Pad" not in oname:
                if "Tire" in mname or "Tire" in oname:
                    continue
                target_bm = bm_rotor_l if ("Disc" in mname or "Disc" in oname) else bm_wheel_l
                t_mat = mat_idx["Car_BrakeRotor"] if target_bm is bm_rotor_l else (mat_idx["Car_AlloyRim"] if mname == "Rim1" else mat_idx["Car_DarkBarrel"])
                vs = []
                for vi in (reversed(poly.vertices) if det_neg else poly.vertices):
                    cx, cy, cz = bl_imported_to_carconcept_gltf(mw @ me.vertices[vi].co)
                    r_scale = 0.275 / max(fl_rad, 0.22)
                    w_scale = 0.62
                    sx = (cz - w_cz) * r_scale
                    sy = (cy - w_cy) * r_scale
                    sz = -(cx - w_cx) * w_scale
                    vs.append(target_bm.verts.new(sr_to_bl(sx, sy, sz)))
                try:
                    f = target_bm.faces.new(vs)
                    f.material_index = t_mat
                except ValueError:
                    pass
            else:
                if "Pad" in oname:
                    t_mat = mat_idx["Car_BrakeCaliper"]
                elif mname == "Glass":
                    t_mat = mat_idx["Car_CanopyGlass"]
                elif mname.startswith("Paint 1"):
                    t_mat = mat_idx["Car_PrimaryPaint"]
                elif mname == "Headlight":
                    t_mat = mat_idx["Car_HeadlampOptic"]
                elif mname in ("Brakelight", "Signallight"):
                    t_mat = mat_idx["Car_TaillampRuby"]
                else:
                    t_mat = mat_idx["Car_CarbonAero"]
                vs = []
                for vi in (reversed(poly.vertices) if det_neg else poly.vertices):
                    cx, cy, cz = bl_imported_to_carconcept_gltf(mw @ me.vertices[vi].co)
                    bp = warp_pt_to_blender(cx, cy, cz)
                    if "Pad" in oname:
                        sign_by = 1.0 if bp.y >= 0 else -1.0
                        bp.y = sign_by * 0.755 + (bp.y - sign_by * 0.88) * 0.45
                    vs.append(bm_body.verts.new(bp))
                try:
                    f = bm_body.faces.new(vs)
                    f.material_index = t_mat
                except ValueError:
                    pass

    # --- UPGRADE 1: 3D Recessed Front & Rear Honeycomb Aero Intake Grilles + Front Carbon Splitter ---
    add_sr_box(bm_body, (1.635, 0.175, 0.0), (0.18, 0.024, 1.72), mat_idx["Car_CarbonAero"])
    for side in (-1.0, 1.0):
        add_sr_cyl(bm_body, (1.62, 0.185, side * 0.46), (1.56, 0.30, side * 0.46), 0.009, segs=8, mat_idx=mat_idx["Car_AlloyRim"])
        add_sr_box(bm_body, (1.55, 0.28, side * 0.58), (0.08, 0.15, 0.38), mat_idx["Car_GrilleHoneycomb"])
        for slat in (-0.04, 0.0, 0.04):
            add_sr_box(bm_body, (1.585, 0.28 + slat, side * 0.58), (0.04, 0.012, 0.36), mat_idx["Car_CarbonAero"])
    add_sr_box(bm_body, (1.59, 0.25, 0.0), (0.07, 0.14, 0.68), mat_idx["Car_GrilleHoneycomb"])
    for gz in (-0.24, -0.12, 0.0, 0.12, 0.24):
        add_sr_box(bm_body, (1.615, 0.25, gz), (0.04, 0.13, 0.014), mat_idx["Car_CarbonAero"])

    # --- UPGRADE 2: 5-Fin Rear Carbon Venturi Diffuser + Twin Titanium Exhaust Tailpipes + Rear Plate Recess ---
    add_sr_box(bm_body, (-1.54, 0.20, 0.0), (0.24, 0.13, 1.54), mat_idx["Car_CarbonAero"])
    for fz in (-0.58, -0.30, 0.0, 0.30, 0.58):
        add_sr_box(bm_body, (-1.56, 0.19, fz), (0.28, 0.16, 0.018), mat_idx["Car_CarbonAero"], rot_sr=(0, 0, 0.08))
    for side in (-1.0, 1.0):
        add_sr_box(bm_body, (-1.565, 0.45, side * 0.52), (0.05, 0.12, 0.34), mat_idx["Car_GrilleHoneycomb"])
        for ez in (side * 0.19, side * 0.31):
            add_sr_cyl(bm_body, (-1.52, 0.255, ez), (-1.635, 0.255, ez), 0.046, 0.050, segs=20, mat_idx=mat_idx["Car_TitaniumExhaust"])
            add_sr_cyl(bm_body, (-1.54, 0.255, ez), (-1.630, 0.255, ez), 0.036, 0.038, segs=16, mat_idx=mat_idx["Car_GrilleHoneycomb"])
    add_sr_box(bm_body, (-1.578, 0.43, 0.0), (0.035, 0.14, 0.44), mat_idx["Car_CarbonAero"])

    # --- UPGRADE 3: 3D Multi-Optic Projector Headlamps & Full-Span Ruby LED Rear Light Blade ---
    add_sr_box(bm_body, (-1.588, 0.605, 0.0), (0.032, 0.030, 1.44), mat_idx["Car_CarbonAero"])
    add_sr_box(bm_body, (-1.596, 0.605, 0.0), (0.024, 0.020, 1.41), mat_idx["Car_TaillampRuby"])
    for side in (-1.0, 1.0):
        add_sr_box(bm_body, (-1.585, 0.595, side * 0.62), (0.035, 0.048, 0.22), mat_idx["Car_TaillampRuby"])
        add_sr_cyl(bm_body, (1.54, 0.455, side * 0.62), (1.605, 0.448, side * 0.62), 0.036, 0.030, segs=16, mat_idx=mat_idx["Car_HeadlampOptic"])
        add_sr_box(bm_body, (1.60, 0.432, side * 0.64), (0.09, 0.018, 0.26), mat_idx["Car_HeadlampOptic"], rot_sr=(0, side * -0.26, -0.10))

    # --- UPGRADE 4: Sculpted NACA-Airfoil Carbon Swan-Neck GT3 Rear Wing + Opaque Wheel-Arch Liners ---
    add_sr_box(bm_body, (-1.49, 1.12, 0.0), (0.32, 0.034, 1.72), mat_idx["Car_CarbonAero"], rot_sr=(0, 0, 0.14))
    add_sr_box(bm_body, (-1.64, 1.147, 0.0), (0.025, 0.026, 1.72), mat_idx["Car_CarbonAero"])
    for side in (-1.0, 1.0):
        add_sr_box(bm_body, (-1.48, 1.095, side * 0.868), (0.44, 0.28, 0.018), mat_idx["Car_CarbonAero"])
        add_sr_box(bm_body, (-1.26, 0.995, side * 0.34), (0.28, 0.38, 0.034), mat_idx["Car_AlloyRim"], rot_sr=(0, 0, -0.45))
        add_sr_box(bm_body, (-1.42, 1.195, side * 0.34), (0.20, 0.09, 0.032), mat_idx["Car_AlloyRim"], rot_sr=(0, 0, 0.22))
    for xc, yc in ((1.06, 0.44), (-1.02, 0.45)):
        for side in (-1.0, 1.0):
            add_sr_cyl(bm_body, (xc, yc, side * 0.48), (xc, yc, side * 0.89), 0.355, 0.355, segs=28, mat_idx=mat_idx["Car_GrilleHoneycomb"], cap=True)

    # --- UPGRADE 5: Smooth 64-Segment Wide Chamfered GT3 Performance Tire on Wheel_L (centered at 0,0,0, rad=0.355m) ---
    prof = [
        (0.245, -0.150), (0.280, -0.165), (0.322, -0.170), (0.346, -0.152),
        (0.355, -0.110), (0.357, 0.0), (0.355, 0.110),
        (0.346, 0.152), (0.322, 0.170), (0.280, 0.165), (0.245, 0.150),
    ]
    n_seg = 64
    rings = []
    for rad, wz in prof:
        ring = []
        for j in range(n_seg):
            ang = j * (2.0 * math.pi / n_seg)
            ring.append(bm_wheel_l.verts.new(sr_to_bl(rad * math.cos(ang), rad * math.sin(ang), wz)))
        rings.append(ring)
    for i in range(len(rings) - 1):
        r0, r1 = rings[i], rings[i + 1]
        for j in range(n_seg):
            jn = (j + 1) % n_seg
            try:
                f = bm_wheel_l.faces.new((r0[j], r1[j], r1[jn], r0[jn]))
                f.material_index = mat_idx["Car_TireRubber"]
            except ValueError:
                pass

    for o in list(bpy.data.objects):
        bpy.data.objects.remove(o, do_unlink=True)

    def make_export_obj(name, bm):
        bmesh.ops.remove_doubles(bm, verts=bm.verts, dist=0.0004)
        bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
        uv_l = bm.loops.layers.uv.verify()
        for f in bm.faces:
            for loop in f.loops:
                co = loop.vert.co
                loop[uv_l].uv = (co.x * 0.5, co.y * 0.5 + co.z * 0.5)
        bmesh.ops.triangulate(bm, faces=bm.faces)
        me = bpy.data.meshes.new(name + "_Mesh")
        bm.to_mesh(me)
        bm.free()
        for p in me.polygons:
            p.use_smooth = True
        ob = bpy.data.objects.new(name, me)
        bpy.context.collection.objects.link(ob)
        for m in mat_list:
            ob.data.materials.append(m)
        return ob

    ob_body = make_export_obj("Supercar_Body", bm_body)
    ob_wheel = make_export_obj("Supercar_Wheel_L", bm_wheel_l)
    ob_rotor = make_export_obj("Supercar_Rotor_L", bm_rotor_l)

    out_car = os.path.join(OUT_DIR, "s1-supercar.glb")
    bpy.ops.export_scene.gltf(
        filepath=out_car,
        export_format="GLB",
        export_yup=True,
        export_apply=True,
        export_texcoords=True,
        export_normals=True,
        export_tangents=True,
        export_materials="EXPORT",
    )

    # Hard verification gate on exported GLB accessor bounds in glTF Y-up space!
    with open(out_car, "rb") as f:
        _magic, _ver, _len = struct.unpack("<III", f.read(12))
        clen, _ctype = struct.unpack("<II", f.read(8))
        gj = json.loads(f.read(clen).decode("utf-8"))

    bounds_by_name = {}
    for nd in gj.get("nodes", []):
        mi = nd.get("mesh")
        if mi is None:
            continue
        mins = [1e9, 1e9, 1e9]
        maxs = [-1e9, -1e9, -1e9]
        for pr in gj["meshes"][mi]["primitives"]:
            assert "TANGENT" in pr["attributes"], f"Missing MikkTSpace TANGENT on {nd['name']}"
            acc = gj["accessors"][pr["attributes"]["POSITION"]]
            for k in range(3):
                mins[k] = min(mins[k], acc["min"][k])
                maxs[k] = max(maxs[k], acc["max"][k])
        bounds_by_name[nd["name"]] = (mins, maxs)
        print(f"Verified glTF node {nd['name']}: min={[round(x,3) for x in mins]}, max={[round(x,3) for x in maxs]}")

    b_min, b_max = bounds_by_name["Supercar_Body"]
    assert -1.85 < b_min[0] < -1.45 and 1.50 < b_max[0] < 1.90, f"Bad body X length bounds: {b_min[0]}..{b_max[0]}"
    assert 0.02 <= b_min[1] < 0.22 and 1.02 < b_max[1] < 1.40, f"Bad body Y height bounds: {b_min[1]}..{b_max[1]}"
    assert -1.28 < b_min[2] < -0.82 and 0.82 < b_max[2] < 1.28, f"Bad body Z width bounds: {b_min[2]}..{b_max[2]}"

    w_min, w_max = bounds_by_name["Supercar_Wheel_L"]
    for axis, lim in ((0, 0.36), (1, 0.36), (2, 0.175)):
        center_err = abs(0.5 * (w_min[axis] + w_max[axis]))
        half_ext = 0.5 * (w_max[axis] - w_min[axis])
        assert center_err < 0.015, f"Wheel axis {axis} off-center by {center_err:.4f}m!"
        assert abs(half_ext - lim) < 0.04, f"Wheel axis {axis} half-extent {half_ext:.3f} != {lim}"

    print(
        f"Exported & Verified s1-supercar.glb: {os.path.getsize(out_car)} bytes "
        f"(body={len(ob_body.data.polygons)} polys, wheel={len(ob_wheel.data.polygons)} polys, rotor={len(ob_rotor.data.polygons)} polys)"
    )


if __name__ == "__main__":
    build_supercar()
    print("BLENDER_S1_CAR_OK")
