import bpy
import bmesh
import os
import json
import math
from mathutils import Vector, Matrix, Euler

REPO_DIR = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
CACHE_DIR = os.path.normpath(os.path.join(REPO_DIR, "..", ".autopilot-state", "artifacts", "Star-Rush-Reborn", "cc0-cache"))
OUT_DIR = os.path.join(REPO_DIR, "assets", "s1", "runtime")
os.makedirs(OUT_DIR, exist_ok=True)


def clear_scene():
    bpy.ops.wm.read_factory_settings(use_empty=True)


def make_pbr_mat(name, base_color, roughness=0.5, metallic=0.0, emission=None, emission_strength=0.0):
    mat = bpy.data.materials.new(name=name)
    mat.use_nodes = True
    bsdf = mat.node_tree.nodes.get("Principled BSDF")
    if bsdf:
        bsdf.inputs["Base Color"].default_value = (*base_color, 1.0)
        bsdf.inputs["Roughness"].default_value = roughness
        bsdf.inputs["Metallic"].default_value = metallic
        if emission is not None and emission_strength > 0:
            if "Emission Color" in bsdf.inputs:
                bsdf.inputs["Emission Color"].default_value = (*emission, 1.0)
            if "Emission Strength" in bsdf.inputs:
                bsdf.inputs["Emission Strength"].default_value = emission_strength
    return mat


def add_box_part(bm, center, size, mat_idx=0, rot_euler=(0.0, 0.0, 0.0)):
    cx, cy, cz = center
    sx, sy, sz = size
    ret = bmesh.ops.create_cube(bm, size=1.0)
    verts = ret["verts"]
    rot_m = Euler(rot_euler, "XYZ").to_matrix().to_4x4()
    xf = Matrix.Translation((cx, cy, cz)) @ rot_m @ Matrix.Diagonal((sx, sy, sz, 1.0))
    bmesh.ops.transform(bm, matrix=xf, verts=verts)
    for v in verts:
        for f in v.link_faces:
            if all(fv in verts for fv in f.verts):
                f.material_index = mat_idx
    return verts


def add_tapered_cyl(bm, p0, p1, r0, r1=None, segments=10, mat_idx=0, cap_ends=True):
    if r1 is None:
        r1 = r0
    v0, v1 = Vector(p0), Vector(p1)
    dv = v1 - v0
    length = dv.length
    if length < 1e-5:
        return []
    mid = (v0 + v1) * 0.5
    ret = bmesh.ops.create_cone(
        bm, cap_ends=cap_ends, cap_tris=False, segments=segments, radius1=r0, radius2=r1, depth=length
    )
    verts = ret["verts"]
    z_axis = Vector((0.0, 0.0, 1.0))
    quat = z_axis.rotation_difference(dv.normalized())
    xf = Matrix.Translation(mid) @ quat.to_matrix().to_4x4()
    bmesh.ops.transform(bm, matrix=xf, verts=verts)
    for v in verts:
        for f in v.link_faces:
            if all(fv in verts for fv in f.verts):
                f.material_index = mat_idx
    return verts


def add_cyl_part(bm, p0, p1, radius, segments=12, mat_idx=0):
    return add_tapered_cyl(bm, p0, p1, radius, radius, segments=segments, mat_idx=mat_idx, cap_ends=True)


def add_sculpted_foliage_pad(bm, center, radii, mat_idx, seed=0.0, subdivisions=2):
    """Build layered crossed & arched botanical needle-cluster cards with [0,1] UVs (zero solid icosphere blobs)."""
    cx, cy, cz = center
    rx, ry, rz = radii
    uv_layer = bm.loops.layers.uv.verify()
    num_cards = 14 if subdivisions >= 2 else 9
    created_verts = []
    golden = 2.399963229728653  # Golden angle in radians
    for ci in range(num_cards):
        t = (ci + 0.5) / num_cards
        yaw = seed * 1.9 + ci * golden
        # Distribute cards across lower spreading skirt, mid angled boughs, and upper domed crown
        ring_r = (0.58 * (1.0 - t * 0.65)) * (0.85 + 0.28 * math.sin(seed * 3.1 + ci * 2.7))
        ox = cx + math.cos(yaw) * rx * ring_r
        oy = cy + math.sin(yaw) * ry * ring_r
        oz = cz + (t * 1.15 - 0.35) * rz

        pitch = 0.22 + (1.0 - t) * 0.58 + 0.14 * math.sin(seed * 1.7 + ci * 4.1)
        roll = 0.28 * math.cos(seed * 2.3 + ci * 3.3)
        cw = rx * (0.78 + 0.28 * (1.0 - t * 0.45))
        cd = ry * (0.74 + 0.26 * (1.0 - t * 0.40))
        arch = rz * 0.22

        rot = Euler((pitch, roll, yaw), "XYZ").to_matrix()
        grid = []
        for gy in range(3):
            v_coord = 0.04 + 0.92 * (gy / 2.0)
            ly = (gy / 2.0 - 0.5) * 2.0 * cd
            row = []
            for gx in range(3):
                u_coord = 0.04 + 0.92 * (gx / 2.0)
                lx = (gx / 2.0 - 0.5) * 2.0 * cw
                # Subtle dome camber so cards read as volumetric needle fans from both chase & aerial views
                edge_drop = ((gx - 1) ** 2 + (gy - 1) ** 2) * 0.5
                lz = arch * (1.0 - edge_drop)
                p = rot @ Vector((lx, ly, lz)) + Vector((ox, oy, oz))
                v = bm.verts.new(p)
                created_verts.append(v)
                row.append((v, u_coord, v_coord))
            grid.append(row)

        for gy in range(2):
            for gx in range(2):
                v00, u00, w00 = grid[gy][gx]
                v10, u10, w10 = grid[gy][gx + 1]
                v11, u11, w11 = grid[gy + 1][gx + 1]
                v01, u01, w01 = grid[gy + 1][gx]
                try:
                    f = bm.faces.new((v00, v10, v11, v01))
                    f.material_index = mat_idx
                    uvs = [(u00, w00), (u10, w10), (u11, w11), (u01, w01)]
                    for loop, uv in zip(f.loops, uvs):
                        loop[uv_layer].uv = uv
                except ValueError:
                    pass
    return created_verts


def add_pitched_roof(bm, w, d, z_base, rise, overhang=0.55, mat_tile=1, mat_timber=2):
    hw = w * 0.5 + overhang
    hd = d * 0.5 + overhang
    thick = 0.18
    for side in (-1.0, 1.0):
        p_eave_b = Vector((-hw, side * hd, z_base))
        p_eave_f = Vector((hw, side * hd, z_base))
        p_ridge_f = Vector((hw, 0.0, z_base + rise))
        p_ridge_b = Vector((-hw, 0.0, z_base + rise))
        up_off = Vector((0.0, 0.0, thick))
        vs = [
            bm.verts.new(p_eave_b),
            bm.verts.new(p_eave_f),
            bm.verts.new(p_ridge_f),
            bm.verts.new(p_ridge_b),
            bm.verts.new(p_eave_b + up_off),
            bm.verts.new(p_eave_f + up_off),
            bm.verts.new(p_ridge_f + up_off),
            bm.verts.new(p_ridge_b + up_off),
        ]
        quads = [
            (4, 5, 6, 7, mat_tile),
            (0, 3, 2, 1, mat_timber),
            (0, 1, 5, 4, mat_timber),
            (1, 2, 6, 5, mat_timber),
            (3, 0, 4, 7, mat_timber),
        ]
        if side < 0:
            quads = [(a, d2, c, b, m) for (a, b, c, d2, m) in quads]
        for a, b, c, d2, m in quads:
            try:
                f = bm.faces.new((vs[a], vs[b], vs[c], vs[d2]))
                f.material_index = m
            except ValueError:
                pass
    for sx in (-1.0, 1.0):
        xw = sx * (w * 0.5 - 0.04)
        v1 = bm.verts.new((xw, -d * 0.5, z_base))
        v2 = bm.verts.new((xw, d * 0.5, z_base))
        v3 = bm.verts.new((xw, 0.0, z_base + rise))
        try:
            f = bm.faces.new((v1, v2, v3) if sx > 0 else (v2, v1, v3))
            f.material_index = 0
        except ValueError:
            pass
    add_cyl_part(bm, (-hw - 0.08, 0.0, z_base + rise + thick + 0.06), (hw + 0.08, 0.0, z_base + rise + thick + 0.06), 0.11, 10, mat_tile)
    n_ribs = max(6, int(w * 1.4))
    for i in range(n_ribs + 1):
        xr = -hw + 0.18 + (2.0 * hw - 0.36) * (i / n_ribs)
        for side in (-1.0, 1.0):
            add_cyl_part(
                bm,
                (xr, 0.0, z_base + rise + thick + 0.02),
                (xr, side * hd, z_base + thick + 0.02),
                0.032,
                6,
                mat_tile,
            )
    n_raf = max(5, int(w * 0.9))
    for i in range(n_raf + 1):
        xr = -w * 0.5 + w * (i / n_raf)
        for side in (-1.0, 1.0):
            add_box_part(bm, (xr, side * (hd - 0.18), z_base - 0.05), (0.09, 0.45, 0.09), mat_timber)


def add_window_assembly(bm, cx, cy, cz, w, h, facing_y_sign, mat_frame=2, mat_glass=4, mat_sill=3):
    s = facing_y_sign
    add_box_part(bm, (cx, cy + s * 0.07, cz), (w + 0.18, 0.16, h + 0.16), mat_frame)
    add_box_part(bm, (cx, cy + s * 0.13, cz - h * 0.5 - 0.07), (w + 0.28, 0.24, 0.10), mat_sill)
    add_box_part(bm, (cx, cy + s * 0.11, cz), (w - 0.04, 0.06, h - 0.04), mat_glass)
    add_box_part(bm, (cx, cy + s * 0.145, cz), (0.055, 0.05, h), mat_frame)
    add_box_part(bm, (cx, cy + s * 0.145, cz + h * 0.08), (w, 0.05, 0.05), mat_frame)


def finalize_arch_object(name, bm, materials, bevel_width=0.022):
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    mesh = bpy.data.meshes.new(name + "_Mesh")
    bm.to_mesh(mesh)
    bm.free()
    obj = bpy.data.objects.new(name, mesh)
    bpy.context.collection.objects.link(obj)
    for m in materials:
        obj.data.materials.append(m)

    if bevel_width > 0.0:
        bev = obj.modifiers.new(name="Bevel", type="BEVEL")
        bev.width = bevel_width
        bev.segments = 2
        bev.limit_method = "ANGLE"
        bev.angle_limit = math.radians(32.0)
        bpy.context.view_layer.objects.active = obj
        obj.select_set(True)
        bpy.ops.object.modifier_apply(modifier=bev.name)

    bm2 = bmesh.new()
    bm2.from_mesh(obj.data)
    uv_layer = bm2.loops.layers.uv.verify()
    scale_uv = 0.28
    for f in bm2.faces:
        if f.material_index == 11:
            continue  # Preserve explicit [0,1] botanical alpha-cutout card UVs on Mat_PineFoliage
        n = f.normal
        ax, ay, az = abs(n.x), abs(n.y), abs(n.z)
        for loop in f.loops:
            co = loop.vert.co
            if az >= ax and az >= ay:
                u, v = co.x * scale_uv, co.y * scale_uv
            elif ax >= ay:
                u, v = co.y * scale_uv, co.z * scale_uv
            else:
                u, v = co.x * scale_uv, co.z * scale_uv
            loop[uv_layer].uv = (u, v)
    bmesh.ops.triangulate(bm2, faces=bm2.faces)
    bm2.to_mesh(obj.data)
    bm2.free()

    for poly in obj.data.polygons:
        poly.use_smooth = True
    obj.select_set(False)
    return obj


def build_coastal_pine(name, mats, height_scale=1.0, lean_x=0.45, seed=1.0):
    bm = bmesh.new()
    # Multi-segment curved gnarly trunk (Mat_PineBark = 10)
    trunk_pts = [
        (0.0, 0.0, -0.35),
        (0.08 * lean_x, 0.04, 0.85 * height_scale),
        (0.28 * lean_x, -0.06, 2.05 * height_scale),
        (0.52 * lean_x, 0.08, 3.35 * height_scale),
        (0.68 * lean_x, 0.02, 4.65 * height_scale),
        (0.55 * lean_x, -0.05, 5.75 * height_scale),
    ]
    radii = [0.34, 0.26, 0.21, 0.16, 0.11, 0.065]
    for i in range(len(trunk_pts) - 1):
        add_tapered_cyl(bm, trunk_pts[i], trunk_pts[i + 1], radii[i], radii[i + 1], segments=10, mat_idx=10)

    # Spreading primary boughs + layered bonsai/black-pine needle clouds (Mat_PineFoliage = 11)
    branches = [
        ((0.24 * lean_x, -0.04, 2.15 * height_scale), (-1.45, 0.85, 2.75 * height_scale), (1.45, 1.25, 0.62)),
        ((0.36 * lean_x, 0.02, 2.55 * height_scale), (1.55, 0.65, 3.10 * height_scale), (1.55, 1.30, 0.65)),
        ((0.44 * lean_x, 0.05, 3.05 * height_scale), (0.25, -1.55, 3.55 * height_scale), (1.48, 1.35, 0.64)),
        ((0.55 * lean_x, 0.06, 3.75 * height_scale), (-1.15, -0.85, 4.35 * height_scale), (1.52, 1.32, 0.68)),
        ((0.62 * lean_x, 0.03, 4.25 * height_scale), (1.30, -0.55, 4.85 * height_scale), (1.50, 1.28, 0.66)),
        ((0.64 * lean_x, 0.02, 4.75 * height_scale), (-0.45, 1.25, 5.25 * height_scale), (1.42, 1.30, 0.65)),
        ((0.58 * lean_x, -0.02, 5.35 * height_scale), (0.65, 0.45, 5.95 * height_scale), (1.65, 1.48, 0.74)),
        ((0.55 * lean_x, -0.05, 5.75 * height_scale), (-0.15, -0.10, 6.42 * height_scale), (1.82, 1.66, 0.82)),
    ]
    for bi, (b0, b1, brad) in enumerate(branches):
        mid = ((b0[0] + b1[0]) * 0.5, (b0[1] + b1[1]) * 0.5, (b0[2] + b1[2]) * 0.5 - 0.12)
        add_tapered_cyl(bm, b0, mid, 0.11, 0.075, segments=7, mat_idx=10)
        add_tapered_cyl(bm, mid, b1, 0.075, 0.04, segments=7, mat_idx=10)
        add_sculpted_foliage_pad(bm, (b1[0], b1[1], b1[2] + 0.12), brad, mat_idx=11, seed=seed + bi * 1.7, subdivisions=2)

    return finalize_arch_object(name, bm, mats, bevel_width=0.0)


def build_coastal_shrub(name, mats):
    bm = bmesh.new()
    clusters = [
        ((0.0, 0.0, 0.48), (0.95, 0.85, 0.56), 1.1),
        ((-0.62, 0.32, 0.38), (0.68, 0.62, 0.44), 2.4),
        ((0.58, -0.28, 0.40), (0.72, 0.64, 0.46), 3.9),
        ((0.18, 0.54, 0.34), (0.60, 0.58, 0.40), 5.2),
    ]
    for cpos, crad, sd in clusters:
        add_sculpted_foliage_pad(bm, cpos, crad, mat_idx=11, seed=sd, subdivisions=2)
    return finalize_arch_object(name, bm, mats, bevel_width=0.0)


def build_architecture_glb():
    clear_scene()
    mats = [
        make_pbr_mat("Mat_Plaster", (0.86, 0.81, 0.73), roughness=0.82, metallic=0.0),
        make_pbr_mat("Mat_RoofTile", (0.16, 0.20, 0.26), roughness=0.38, metallic=0.08),
        make_pbr_mat("Mat_Timber", (0.38, 0.24, 0.14), roughness=0.68, metallic=0.0),
        make_pbr_mat("Mat_StoneWall", (0.48, 0.46, 0.43), roughness=0.88, metallic=0.0),
        make_pbr_mat("Mat_WindowWarmLit", (1.0, 0.72, 0.34), roughness=0.08, metallic=0.1, emission=(1.0, 0.64, 0.24), emission_strength=2.6),
        make_pbr_mat("Mat_DarkMetal", (0.12, 0.14, 0.17), roughness=0.34, metallic=0.82),
        make_pbr_mat("Mat_GalvanizedSteel", (0.72, 0.76, 0.80), roughness=0.26, metallic=0.88),
        make_pbr_mat("Mat_AwningTerracotta", (0.68, 0.22, 0.16), roughness=0.76, metallic=0.0),
        make_pbr_mat("Mat_AwningNavy", (0.14, 0.28, 0.42), roughness=0.76, metallic=0.0),
        make_pbr_mat("Mat_SignAmberReflective", (0.98, 0.68, 0.08), roughness=0.20, metallic=0.15, emission=(1.0, 0.65, 0.06), emission_strength=1.4),
        make_pbr_mat("Mat_PineBark", (0.28, 0.20, 0.14), roughness=0.88, metallic=0.0),
        make_pbr_mat("Mat_PineFoliage", (0.20, 0.33, 0.16), roughness=0.76, metallic=0.0),
    ]

    # 1. Villa_Machiya_A (with wide stone courtyard apron + low garden wall + planter shrub so foundation blends naturally!)
    bm = bmesh.new()
    add_box_part(bm, (0, 0.45, -0.86), (9.2, 8.2, 2.68), 3)  # Wide stone courtyard foundation & front sidewalk apron
    add_box_part(bm, (0, 0.45, 0.50), (9.36, 8.36, 0.12), 3)
    # Low coastal stone garden walls flanking courtyard
    for sx in (-4.35, 4.35):
        add_box_part(bm, (sx, 0.55, 0.92), (0.36, 7.6, 0.78), 3)
    add_sculpted_foliage_pad(bm, (-3.55, 3.45, 0.92), (0.72, 0.62, 0.48), mat_idx=11, seed=1.4, subdivisions=1)
    add_sculpted_foliage_pad(bm, (3.55, 3.45, 0.92), (0.72, 0.62, 0.48), mat_idx=11, seed=2.8, subdivisions=1)

    add_box_part(bm, (0, 0, 1.95), (6.8, 5.3, 2.75), 0)
    add_box_part(bm, (0, -0.1, 4.45), (6.5, 5.0, 2.35), 0)
    for sx in (-3.38, 0.0, 3.38):
        for sy in (-2.62, 2.62):
            add_box_part(bm, (sx, sy, 2.95), (0.18, 0.18, 4.95), 2)
    add_box_part(bm, (0, 0, 3.30), (7.02, 5.52, 0.20), 2)
    add_pitched_roof(bm, 6.6, 5.1, 5.60, 1.55, overhang=0.68, mat_tile=1, mat_timber=2)
    add_box_part(bm, (0, 3.10, 3.22), (7.1, 1.15, 0.12), 1, rot_euler=(0.16, 0, 0))
    add_box_part(bm, (0, 2.95, 3.38), (6.4, 1.05, 0.16), 2)
    add_box_part(bm, (0, 3.44, 4.28), (6.4, 0.07, 0.07), 5)
    for bx in (-3.15, -1.6, 0.0, 1.6, 3.15):
        add_box_part(bm, (bx, 3.44, 3.85), (0.06, 0.06, 0.88), 5)
    add_box_part(bm, (-2.05, 3.42, 4.50), (2.1, 0.05, 2.15), 2)
    for lx in range(-4, 5):
        add_box_part(bm, (-2.05 + lx * 0.22, 3.45, 4.50), (0.05, 0.08, 2.10), 2)
    for side in (-1.0, 1.0):
        for wx in (-2.05, 2.05):
            add_window_assembly(bm, wx, side * 2.65, 1.95, 1.35, 1.35, side)
            add_window_assembly(bm, wx, side * 2.50 - (0.1 if side > 0 else -0.1), 4.45, 1.28, 1.25, side)
    add_window_assembly(bm, 0.25, 2.40, 4.45, 1.45, 1.35, 1.0)
    add_box_part(bm, (0.0, 2.68, 1.62), (1.36, 0.16, 2.18), 2)
    add_box_part(bm, (0.0, 2.75, 1.75), (0.96, 0.06, 1.45), 4)
    add_box_part(bm, (0.0, 3.25, 0.62), (2.05, 1.05, 0.28), 3)
    add_box_part(bm, (1.02, 2.82, 2.25), (0.24, 0.24, 0.36), 4)
    finalize_arch_object("Villa_Machiya_A", bm, mats)

    # 2. Villa_Coastal_B
    bm = bmesh.new()
    add_box_part(bm, (0, 0.45, -0.90), (9.6, 8.2, 2.75), 3)
    add_box_part(bm, (0, 0.45, 0.50), (9.76, 8.36, 0.12), 3)
    add_box_part(bm, (-0.3, 0, 1.90), (7.2, 5.4, 2.85), 0)
    add_box_part(bm, (0.4, -0.15, 4.35), (6.4, 4.9, 2.25), 2)
    add_box_part(bm, (0.2, 0.0, 5.68), (7.9, 6.4, 0.22), 1, rot_euler=(0.11, -0.05, 0.0))
    add_box_part(bm, (0.4, 3.05, 3.25), (6.8, 1.35, 0.18), 3)
    add_box_part(bm, (0.4, 3.68, 3.85), (6.7, 0.06, 0.96), 5)
    for wx in (-2.1, 0.2, 2.4):
        for side in (-1.0, 1.0):
            add_window_assembly(bm, wx, side * 2.70 - (0.3 if wx < 0 else 0), 1.92, 1.55, 1.50, side)
    for wx in (-1.4, 1.6):
        add_window_assembly(bm, wx, 2.30, 4.35, 1.85, 1.35, 1.0)
        add_window_assembly(bm, wx, -2.60, 4.35, 1.45, 1.20, -1.0)
    finalize_arch_object("Villa_Coastal_B", bm, mats)

    # 3. Cafe_Seaside_A
    bm = bmesh.new()
    add_box_part(bm, (0, 0.65, -0.88), (10.2, 8.8, 2.65), 3)
    add_box_part(bm, (0, 1.2, 0.48), (9.2, 8.4, 0.18), 2)
    add_box_part(bm, (0, -0.35, 2.20), (8.0, 5.2, 3.30), 0)
    add_box_part(bm, (0, -0.45, 4.70), (7.6, 4.8, 1.85), 0)
    add_pitched_roof(bm, 7.7, 4.9, 5.62, 1.42, overhang=0.65, mat_tile=1, mat_timber=2)
    for wx in (-2.35, 0.0, 2.35):
        add_window_assembly(bm, wx, 2.25, 2.05, 1.78, 1.95, 1.0)
        add_window_assembly(bm, wx, -2.95, 2.05, 1.45, 1.45, -1.0)
    for wx in (-2.1, 0.0, 2.1):
        add_window_assembly(bm, wx, 1.95, 4.70, 1.45, 1.15, 1.0)
    for i in range(9):
        sx = -3.4 + i * 0.85
        add_box_part(bm, (sx, 3.08, 3.18), (0.84, 1.65, 0.08), 7 if (i % 2 == 0) else 8, rot_euler=(0.28, 0.0, 0.0))
    for sx in (-3.6, 0.0, 3.6):
        add_cyl_part(bm, (sx, 3.78, 0.55), (sx, 3.78, 2.95), 0.055, 10, 5)
    add_box_part(bm, (0.0, 2.40, 3.78), (4.6, 0.16, 0.58), 2)
    add_box_part(bm, (0.0, 2.48, 3.78), (4.2, 0.06, 0.36), 4)
    for tx in (-2.2, 2.2):
        add_cyl_part(bm, (tx, 3.25, 0.55), (tx, 3.25, 1.32), 0.05, 10, 5)
        add_cyl_part(bm, (tx, 3.25, 1.32), (tx, 3.25, 1.38), 0.56, 14, 2)
    finalize_arch_object("Cafe_Seaside_A", bm, mats)

    # 4. Harbor_Lighthouse
    bm = bmesh.new()
    oct_base = bmesh.ops.create_cone(bm, cap_ends=True, cap_tris=False, segments=8, radius1=3.8, radius2=3.3, depth=3.2)
    bmesh.ops.transform(bm, matrix=Matrix.Translation((0, 0, 0.2)), verts=oct_base["verts"])
    for v in oct_base["verts"]:
        for f in v.link_faces:
            if all(fv in oct_base["verts"] for fv in f.verts):
                f.material_index = 3
    tower = bmesh.ops.create_cone(bm, cap_ends=True, cap_tris=False, segments=20, radius1=2.45, radius2=1.68, depth=10.4)
    bmesh.ops.transform(bm, matrix=Matrix.Translation((0, 0, 6.8)), verts=tower["verts"])
    for v in tower["verts"]:
        for f in v.link_faces:
            if all(fv in tower["verts"] for fv in f.verts):
                f.material_index = 0
    for z0, z1, r0, r1, midx in (
        (8.6, 9.8, 1.98, 1.88, 7),
        (11.8, 12.15, 2.22, 2.28, 3),
        (12.15, 14.35, 1.32, 1.32, 4),
        (14.35, 15.65, 1.56, 0.12, 7),
    ):
        rc = bmesh.ops.create_cone(bm, cap_ends=True, cap_tris=False, segments=20, radius1=r0, radius2=r1, depth=z1 - z0)
        bmesh.ops.transform(bm, matrix=Matrix.Translation((0, 0, 0.5 * (z0 + z1))), verts=rc["verts"])
        for v in rc["verts"]:
            for f in v.link_faces:
                if all(fv in rc["verts"] for fv in f.verts):
                    f.material_index = midx
    for k in range(16):
        ang = k * (2.0 * math.pi / 16.0)
        ca, sa = math.cos(ang), math.sin(ang)
        add_cyl_part(bm, (ca * 2.12, sa * 2.12, 12.15), (ca * 2.12, sa * 2.12, 13.15), 0.035, 8, 5)
        kn = (k + 1) % 16
        ang2 = kn * (2.0 * math.pi / 16.0)
        add_cyl_part(bm, (ca * 2.12, sa * 2.12, 13.12), (math.cos(ang2) * 2.12, math.sin(ang2) * 2.12, 13.12), 0.035, 8, 5)
        if k % 2 == 0:
            add_cyl_part(bm, (ca * 1.36, sa * 1.36, 12.15), (ca * 1.36, sa * 1.36, 14.35), 0.045, 8, 5)
    add_cyl_part(bm, (0, 0, 15.60), (0, 0, 16.85), 0.04, 8, 6)
    finalize_arch_object("Harbor_Lighthouse", bm, mats, bevel_width=0.018)

    # 5. Chevron_Sign_Left & Chevron_Sign_Right (3D double-sided galvanized twin-post highway chevron signs)
    for dir_name, dir_sign in (("Chevron_Sign_Left", -1.0), ("Chevron_Sign_Right", 1.0)):
        bm = bmesh.new()
        for px in (-0.84, 0.84):
            add_box_part(bm, (px, 0.0, -0.45), (0.46, 0.46, 1.35), 3)
            add_cyl_part(bm, (px, 0.0, 0.15), (px, 0.0, 2.95), 0.072, 12, 6)
            add_box_part(bm, (px, 0.0, 2.20), (0.20, 0.18, 1.12), 6)
        add_box_part(bm, (0.0, 0.0, 2.22), (2.68, 0.12, 1.28), 5)
        add_box_part(bm, (0.0, 0.0, 2.22), (2.78, 0.08, 1.38), 6)
        # Double-sided (+Y and -Y) 3D raised retro-reflective amber-gold chevrons
        for face_y in (-0.075, 0.075):
            f_dir = dir_sign if face_y > 0 else -dir_sign
            for ci in (-0.76, 0.0, 0.76):
                tip_x = ci + f_dir * 0.22
                tail_x = ci - f_dir * 0.18
                add_box_part(bm, ((tip_x + tail_x) * 0.5, face_y, 2.47), (0.52, 0.04, 0.19), 9, rot_euler=(0.0, f_dir * 0.68, 0.0))
                add_box_part(bm, ((tip_x + tail_x) * 0.5, face_y, 1.97), (0.52, 0.04, 0.19), 9, rot_euler=(0.0, -f_dir * 0.68, 0.0))
        finalize_arch_object(dir_name, bm, mats, bevel_width=0.010)

    # 6. Start_Gantry_GT
    bm = bmesh.new()
    for sx in (-1.0, 1.0):
        bx = sx * 8.95
        add_box_part(bm, (bx, 0.0, 0.35), (1.15, 2.40, 1.85), 3)
        for cx in (-0.36, 0.36):
            for cy in (-0.55, 0.55):
                add_cyl_part(bm, (bx + cx, cy, 0.95), (bx + cx, cy, 6.85), 0.075, 10, 6)
        for hz in (1.8, 3.0, 4.2, 5.4, 6.6):
            add_cyl_part(bm, (bx - 0.36, -0.55, hz), (bx + 0.36, 0.55, hz + 0.9), 0.045, 8, 6)
            add_cyl_part(bm, (bx + 0.36, -0.55, hz), (bx - 0.36, 0.55, hz + 0.9), 0.045, 8, 6)
    for cy in (-0.62, 0.62):
        for cz in (5.85, 6.75):
            add_cyl_part(bm, (-9.3, cy, cz), (9.3, cy, cz), 0.08, 10, 6)
    for tx in range(-9, 9):
        add_cyl_part(bm, (tx, -0.62, 5.85), (tx + 1.0, 0.62, 6.75), 0.045, 8, 6)
        add_cyl_part(bm, (tx + 1.0, -0.62, 5.85), (tx, 0.62, 6.75), 0.045, 8, 6)
    add_box_part(bm, (0.0, 0.72, 6.30), (15.6, 0.24, 1.08), 5)
    add_box_part(bm, (0.0, -0.72, 6.30), (15.6, 0.24, 1.08), 5)
    add_box_part(bm, (0.0, 0.86, 6.78), (15.8, 0.08, 0.14), 7)
    for lx in (-4.8, -2.4, 0.0, 2.4, 4.8):
        add_box_part(bm, (lx, 0.88, 6.18), (0.85, 0.10, 0.32), 9)
        add_box_part(bm, (lx, -0.88, 6.18), (0.85, 0.10, 0.32), 9)
    finalize_arch_object("Start_Gantry_GT", bm, mats, bevel_width=0.012)

    # 7. Blender 4.5 3D Botanical Trees & Coastal Shrubs (zero stick trunks, zero flat stacked cards!)
    build_coastal_pine("Tree_CoastalPine_A", mats, height_scale=1.08, lean_x=0.55, seed=1.3)
    build_coastal_pine("Tree_CoastalPine_B", mats, height_scale=0.88, lean_x=-0.42, seed=4.7)
    build_coastal_shrub("Shrub_Coastal_A", mats)

    # 8. Coastal Highway Cantilevered Luminaire (Streetlight_Coastal)
    bm = bmesh.new()
    # Grounded concrete/stone plinth (extends to z=-0.35 so verges never float)
    add_box_part(bm, (0.0, 0.0, 0.04), (0.48, 0.48, 0.78), 3)
    add_box_part(bm, (0.0, 0.0, 0.46), (0.38, 0.38, 0.10), 3)
    add_tapered_cyl(bm, (0.0, 0.0, 0.48), (0.0, 0.0, 0.58), 0.16, 0.13, 12, 5)
    # Tapered galvanized steel mast + service hatch
    add_tapered_cyl(bm, (0.0, 0.0, 0.55), (0.0, 0.0, 6.32), 0.105, 0.066, 12, 6)
    add_box_part(bm, (-0.09, 0.0, 1.35), (0.05, 0.11, 0.36), 5)
    # Swept cantilevered luminaire arm extending along +X toward road center
    arm_pts = [
        ((0.00, 0.0, 6.24), 0.064),
        ((0.36, 0.0, 6.70), 0.058),
        ((0.98, 0.0, 6.95), 0.052),
        ((1.72, 0.0, 7.03), 0.046),
        ((2.28, 0.0, 7.01), 0.042),
    ]
    for idx in range(len(arm_pts) - 1):
        p0, r0 = arm_pts[idx]
        p1, r1 = arm_pts[idx + 1]
        add_tapered_cyl(bm, p0, p1, r0, r1, 10, 6)
    # Gusset brace strut
    add_tapered_cyl(bm, (0.0, 0.0, 5.72), (0.72, 0.0, 6.82), 0.026, 0.024, 8, 5)
    # Dark-metal cobra-head lamp housing + warm golden-hour emissive diffuser lens
    add_box_part(bm, (2.28, 0.0, 7.00), (0.28, 0.22, 0.15), 5)
    add_box_part(bm, (2.66, 0.0, 7.01), (0.68, 0.36, 0.14), 5)
    add_box_part(bm, (2.66, 0.0, 6.94), (0.62, 0.30, 0.05), 5)
    add_box_part(bm, (2.68, 0.0, 6.90), (0.54, 0.25, 0.042), 4)
    finalize_arch_object("Streetlight_Coastal", bm, mats, bevel_width=0.008)

    # 9. Blender 4.5 3D Coastal Harbor Cruiser Boat (Boat_Harbor_A)
    bm = bmesh.new()
    # Sculpted multi-section tapered white fiberglass hull (draft extends to z=-0.55 so never floats)
    add_box_part(bm, (0.0, -1.05, 0.15), (2.55, 4.70, 1.35), 0)
    add_box_part(bm, (0.0, 1.65, 0.22), (2.05, 1.85, 1.32), 0)
    add_box_part(bm, (0.0, 2.95, 0.30), (1.28, 1.35, 1.24), 0)
    add_box_part(bm, (0.0, 3.85, 0.40), (0.56, 0.95, 1.10), 0)
    # Dark waterline boot-top & rub-rail trim
    add_box_part(bm, (0.0, -1.05, -0.05), (2.62, 4.76, 0.20), 5)
    add_box_part(bm, (0.0, 1.65, 0.02), (2.12, 1.90, 0.20), 5)
    add_box_part(bm, (0.0, -1.05, 0.78), (2.64, 4.76, 0.10), 5)
    # Teak foredeck & aft cockpit sole
    add_box_part(bm, (0.0, 1.85, 0.88), (1.88, 2.50, 0.10), 2)
    add_box_part(bm, (0.0, -2.10, 0.72), (2.20, 2.25, 0.10), 2)
    # Wheelhouse cabin + wrap-around dark glass + warm golden-hour cabin portholes
    add_box_part(bm, (0.0, 0.10, 1.48), (1.92, 2.45, 1.12), 0)
    add_box_part(bm, (0.0, 0.18, 1.66), (1.98, 2.20, 0.56), 5)
    add_box_part(bm, (0.0, 0.10, 1.64), (2.00, 1.55, 0.32), 4)
    # Overhanging hardtop roof & coral trim band
    add_box_part(bm, (0.0, -0.15, 2.12), (2.10, 3.05, 0.14), 0)
    add_box_part(bm, (0.0, -0.15, 2.18), (2.14, 3.08, 0.06), 7)
    # Stainless radar arch, bow pulpit rail & masthead navigation light
    for sx in (-0.82, 0.82):
        add_cyl_part(bm, (sx, -0.45, 2.16), (sx * 0.72, -0.78, 3.08), 0.045, 8, 6)
        add_cyl_part(bm, (sx * 0.78, 1.75, 0.90), (sx * 0.30, 3.95, 1.32), 0.025, 8, 6)
    add_cyl_part(bm, (-0.60, -0.78, 3.08), (0.60, -0.78, 3.08), 0.045, 8, 6)
    add_cyl_part(bm, (0.0, -0.78, 3.08), (0.0, -0.78, 3.95), 0.030, 8, 6)
    add_box_part(bm, (0.0, -0.78, 4.02), (0.14, 0.14, 0.16), 4)
    # Twin stern outboard motors
    for sx in (-0.42, 0.42):
        add_box_part(bm, (sx, -3.55, 0.65), (0.34, 0.48, 0.95), 5)
    finalize_arch_object("Boat_Harbor_A", bm, mats, bevel_width=0.015)

    out_glb = os.path.join(OUT_DIR, "s1-architecture.glb")
    bpy.ops.export_scene.gltf(
        filepath=out_glb,
        export_format="GLB",
        export_yup=True,
        export_apply=True,
        export_texcoords=True,
        export_normals=True,
        export_tangents=True,
        export_materials="EXPORT",
    )
    print(f"Exported s1-architecture.glb: {os.path.getsize(out_glb)} bytes")


def fbm2(x, z):
    v = 0.0
    amp = 0.5
    fx, fz = x, z
    for _ in range(4):
        v += amp * (math.sin(fx * 1.0 + math.cos(fz * 0.83)) * 0.5 + math.cos(fz * 1.13 - math.sin(fx * 0.79)) * 0.5)
        fx, fz = fx * 2.07 + 1.7, fz * 2.11 - 2.3
        amp *= 0.5
    return v


def point_in_poly(x, z, poly_xz):
    inside = False
    n = len(poly_xz)
    j = n - 1
    for i in range(n):
        xi, zi = poly_xz[i]
        xj, zj = poly_xz[j]
        if ((zi > z) != (zj > z)) and (x < (xj - xi) * (z - zi) / (zj - zi + 1e-12) + xi):
            inside = not inside
        j = i
    return inside


def smoothstep(a, b, x):
    t = max(0.0, min(1.0, (x - a) / (b - a)))
    return t * t * (3.0 - 2.0 * t)


def build_peninsula_and_placements():
    spline_path = os.path.join(CACHE_DIR, "s1", "coast_reborn_spline.json")
    with open(spline_path, "r", encoding="utf-8") as f:
        sp = json.load(f)
    samples = sp["samples"]
    total_len = float(sp["length"])

    step_s = max(1, len(samples) // 630)
    pts = samples[::step_s]
    poly_xz = [(float(r["p"][0]), float(r["p"][2])) for r in pts]

    CELL = 24.0
    buckets = {}
    for idx, r in enumerate(pts):
        cx = int(math.floor(r["p"][0] / CELL))
        cz = int(math.floor(r["p"][2] / CELL))
        for dx in (-1, 0, 1):
            for dz in (-1, 0, 1):
                buckets.setdefault((cx + dx, cz + dz), []).append(idx)

    def nearest_road(x, z):
        cx = int(math.floor(x / CELL))
        cz = int(math.floor(z / CELL))
        cand = buckets.get((cx, cz))
        best_d2 = 1e18
        best_r = pts[0]
        it = cand if cand else range(0, len(pts), 4)
        for idx in it:
            r = pts[idx]
            dx = x - r["p"][0]
            dz = z - r["p"][2]
            d2 = dx * dx + dz * dz
            if d2 < best_d2:
                best_d2 = d2
                best_r = r
        if best_d2 > (CELL * 1.35) ** 2 and cand:
            for r in pts[::3]:
                dx = x - r["p"][0]
                dz = z - r["p"][2]
                d2 = dx * dx + dz * dz
                if d2 < best_d2:
                    best_d2 = d2
                    best_r = r
        d = math.sqrt(best_d2)
        side = (x - best_r["p"][0]) * best_r["R"][0] + (z - best_r["p"][2]) * best_r["R"][2]
        return best_r, d, side

    SEA_Y = -2.20
    X0, X1 = -465.0, 345.0
    Z0, Z1 = -365.0, 253.0
    STEP = 2.5
    NX = int(round((X1 - X0) / STEP))
    NZ = int(round((Z1 - Z0) / STEP))

    def eval_height_and_weights(x, z):
        r, d, _ = nearest_road(x, z)
        ry = float(r["p"][1])
        s_val = float(r["s"])
        ins = point_in_poly(x, z, poly_xz)

        n_coast = fbm2(x * 0.013 + 3.1, z * 0.013 - 1.7)
        n_detail = fbm2(x * 0.052 - 2.4, z * 0.052 + 4.2)
        n_mtn = fbm2(x * 0.018, z * 0.018)

        # Stone/gravel roadside shoulder verge & sidewalk apron weight (d = 7.4..13.0m)
        w_verge = (1.0 - smoothstep(9.2, 13.8, d)) * smoothstep(6.5, 8.2, d)

        if d <= 8.15:
            return ry - 0.24, (0.0, 0.0, w_verge)

        if ins:
            # Gentle coastal rolling hills inside the peninsula (capped <= +13.5m so ZERO road loop occlusion from Shot 4 overview!)
            bench_t = smoothstep(8.15, 11.4, d)
            bench_y = (ry - 0.24) * (1.0 - bench_t) + (ry + 0.04 + n_detail * 0.12) * bench_t
            mtn_t = smoothstep(32.0, 112.0, d)
            raw_mtn = (mtn_t ** 1.35) * (10.5 + 4.2 * n_mtn) + n_detail * 0.85 * smoothstep(26.0, 62.0, d)
            strata = raw_mtn + 0.35 * math.sin(raw_mtn * 1.5) * smoothstep(36.0, 72.0, d)
            y = bench_y + strata
            w_cliff = smoothstep(2.6, 6.8, strata + max(0.0, n_detail) * 1.2)
            return y, (w_cliff, 0.0, w_verge * (1.0 - w_cliff))
        else:
            harbor_w = smoothstep(240.0, 320.0, s_val) * (1.0 - smoothstep(690.0, 770.0, s_val))
            start_w = (1.0 - smoothstep(110.0, 185.0, s_val)) + smoothstep(1710.0, 1790.0, s_val)
            town_bonus = min(1.0, harbor_w + start_w) * 15.0
            cove_wave = 14.0 * n_coast
            terrace_end = 25.5 + town_bonus + max(0.0, cove_wave * 0.65)
            shore_cross = terrace_end + 24.0 + cove_wave

            bench_t = smoothstep(8.15, 11.0, d)
            safe_bench_y = max(ry - 0.10, SEA_Y + 1.85) + n_detail * 0.10
            y_near = (ry - 0.24) * (1.0 - bench_t) + safe_bench_y * bench_t

            if d <= terrace_end:
                headland_bump = max(0.0, n_coast - 0.15) * 5.2 * smoothstep(16.0, terrace_end, d) * (1.0 - min(1.0, town_bonus / 15.0))
                y = y_near + headland_bump
                w_cliff = smoothstep(0.85, 2.6, headland_bump)
                return y, (w_cliff, 0.0, w_verge * (1.0 - w_cliff))
            else:
                slope_t = smoothstep(terrace_end, shore_cross + 28.0, d)
                seabed_y = SEA_Y - 5.2 + n_detail * 0.35
                y = y_near * (1.0 - slope_t) + seabed_y * slope_t
                rocky_mask = smoothstep(0.16, 0.42, n_coast) * (1.0 - smoothstep(3.0, 9.0, town_bonus))
                w_sand = smoothstep(SEA_Y + 1.85, SEA_Y + 0.15, y + n_detail * 0.28) * (1.0 - rocky_mask * 0.85)
                w_cliff = max(rocky_mask * smoothstep(terrace_end - 2.0, terrace_end + 9.0, d), smoothstep(0.28, 0.62, slope_t) * rocky_mask)
                return y, (w_cliff, w_sand * (1.0 - w_cliff * 0.75), 0.0)

    print(f"Sampling {NX + 1}x{NZ + 1} smooth unified coastal peninsula heightfield...")
    grid_y = [[0.0] * (NX + 1) for _ in range(NZ + 1)]
    grid_w = [[(0.0, 0.0, 0.0)] * (NX + 1) for _ in range(NZ + 1)]

    for iz in range(NZ + 1):
        z = Z0 + iz * STEP
        for ix in range(NX + 1):
            x = X0 + ix * STEP
            y, wts = eval_height_and_weights(x, z)
            grid_y[iz][ix] = y
            grid_w[iz][ix] = wts

    # Export smooth high-res 1024x1024 s1-shore-sdf.png (eliminates low-res pixel rings!)
    try:
        import numpy as np
        hy = np.array(grid_y, dtype=np.float32)
        depth = np.clip((SEA_Y - hy) / 5.2, 0.0, 1.0)
        shore_band = np.clip(0.5 + (SEA_Y - hy) * 0.24, 0.0, 1.0)
        gy, gx = np.gradient(hy, STEP)
        slope_mag = np.clip(np.sqrt(gx * gx + gy * gy) * 1.4, 0.0, 1.0)
        h_sdf, w_sdf = hy.shape

        # Smooth 3x3 box-blur pass x2 + bilinear upsample to 1024x1024 natively in numpy!
        rgb_src = np.stack([depth, shore_band, slope_mag], axis=-1)
        for _ in range(2):
            p = np.pad(rgb_src, ((1, 1), (1, 1), (0, 0)), mode="edge")
            rgb_src = (
                p[:-2, :-2] + p[:-2, 1:-1] + p[:-2, 2:]
                + p[1:-1, :-2] + p[1:-1, 1:-1] * 2.0 + p[1:-1, 2:]
                + p[2:, :-2] + p[2:, 1:-1] + p[2:, 2:]
            ) / 10.0

        TW, TH = 1024, 1024
        uy = np.linspace(0, h_sdf - 1, TH, dtype=np.float32)
        ux = np.linspace(0, w_sdf - 1, TW, dtype=np.float32)
        iy0 = np.floor(uy).astype(np.int32)
        ix0 = np.floor(ux).astype(np.int32)
        iy1 = np.minimum(iy0 + 1, h_sdf - 1)
        ix1 = np.minimum(ix0 + 1, w_sdf - 1)
        ty = (uy - iy0)[:, None, None]
        tx = (ux - ix0)[None, :, None]
        c00 = rgb_src[iy0[:, None], ix0[None, :]]
        c10 = rgb_src[iy0[:, None], ix1[None, :]]
        c01 = rgb_src[iy1[:, None], ix0[None, :]]
        c11 = rgb_src[iy1[:, None], ix1[None, :]]
        up_rgb = (c00 * (1.0 - tx) + c10 * tx) * (1.0 - ty) + (c01 * (1.0 - tx) + c11 * tx) * ty

        rgba = np.ones((TH, TW, 4), dtype=np.float32)
        rgba[..., :3] = np.clip(up_rgb, 0.0, 1.0)
        img = bpy.data.images.new("ShoreSDF", width=TW, height=TH, alpha=False)
        img.pixels.foreach_set(rgba.ravel())
        sdf_path = os.path.join(OUT_DIR, "s1-shore-sdf.png")
        img.filepath_raw = sdf_path
        img.file_format = "PNG"
        img.save()
        bpy.data.images.remove(img)
        print(f"Saved 1024x1024 s1-shore-sdf.png ({os.path.getsize(sdf_path)} B)")
    except Exception as e:
        print("Shore SDF warning:", e)

    def sample_ground_y(wx, wz):
        fx = (wx - X0) / STEP
        fz = (wz - Z0) / STEP
        ix = max(0, min(NX - 1, int(math.floor(fx))))
        iz = max(0, min(NZ - 1, int(math.floor(fz))))
        tx = max(0.0, min(1.0, fx - ix))
        tz = max(0.0, min(1.0, fz - iz))
        y00, y10 = grid_y[iz][ix], grid_y[iz][ix + 1]
        y01, y11 = grid_y[iz + 1][ix], grid_y[iz + 1][ix + 1]
        return (y00 * (1 - tx) + y10 * tx) * (1 - tz) + (y01 * (1 - tx) + y11 * tx) * tz

    def sample_at_s(target_s):
        target_s = target_s % total_len
        return min(pts, key=lambda r: abs(r["s"] - target_s))

    def is_safe_land_spot(wx, wz, min_road_d=11.2, min_above_sea=1.25):
        _, d, _ = nearest_road(wx, wz)
        if d < min_road_d:
            return False
        for ox in (-3.4, 0.0, 3.4):
            for oz in (-3.4, 0.0, 3.4):
                if sample_ground_y(wx + ox, wz + oz) < SEA_Y + min_above_sea:
                    return False
        return True

    # Compute building placements FIRST so we can also bake smooth stone courtyard blend weights into peninsula COLOR_0!
    buildings = []
    arch_types = ["Villa_Machiya_A", "Cafe_Seaside_A", "Villa_Coastal_B"]
    s_cursor = 24.0
    b_idx = 0
    while s_cursor < total_len - 22.0:
        r = sample_at_s(s_cursor)
        in_town = (250.0 <= s_cursor <= 745.0) or (s_cursor <= 155.0) or (s_cursor >= 1735.0) or (1180.0 <= s_cursor <= 1460.0)
        for side in (-1.0, 1.0):
            if not in_town and (int(s_cursor / 36) + (1 if side > 0 else 0)) % 3 != 0:
                continue
            lat = side * (14.8 + (b_idx % 3) * 1.8)
            wx = r["p"][0] + r["R"][0] * lat
            wz = r["p"][2] + r["R"][2] * lat
            if not is_safe_land_spot(wx, wz, min_road_d=11.6, min_above_sea=1.35):
                continue
            if any((wx - b["x"]) ** 2 + (wz - b["z"]) ** 2 < 14.5 ** 2 for b in buildings):
                continue
            gy = sample_ground_y(wx, wz)
            yaw = math.atan2(side * r["R"][0], side * r["R"][2])
            kind = arch_types[b_idx % len(arch_types)]
            if in_town and (b_idx % 4 == 1):
                kind = "Cafe_Seaside_A"
            buildings.append({
                "kind": kind,
                "x": round(wx, 3),
                "y": round(gy - 0.06, 3),
                "z": round(wz, 3),
                "yaw": round(yaw, 4),
                "scale": round(0.94 + (b_idx % 3) * 0.06, 3),
            })
            b_idx += 1
        s_cursor += 24.0 if in_town else 46.0

    lh_placed = False
    for lh_s in (505.0, 465.0, 555.0, 210.0):
        r = sample_at_s(lh_s)
        for side in (1.0, -1.0):
            wx = r["p"][0] + r["R"][0] * (side * 30.0)
            wz = r["p"][2] + r["R"][2] * (side * 30.0)
            if not point_in_poly(wx, wz, poly_xz) and is_safe_land_spot(wx, wz, min_road_d=22.0, min_above_sea=0.8):
                gy = sample_ground_y(wx, wz)
                buildings.append({
                    "kind": "Harbor_Lighthouse",
                    "x": round(wx, 3),
                    "y": round(gy - 0.05, 3),
                    "z": round(wz, 3),
                    "yaw": 0.0,
                    "scale": 1.12,
                })
                lh_placed = True
                break
        if lh_placed:
            break

    # Stamp smooth courtyard stone-verge blend (`w_verge`) into grid_w around every placed villa/cafe!
    for b in buildings:
        bx, bz = b["x"], b["z"]
        ix_min = max(0, int((bx - 10.0 - X0) / STEP))
        ix_max = min(NX, int((bx + 10.0 - X0) / STEP) + 1)
        iz_min = max(0, int((bz - 10.0 - Z0) / STEP))
        iz_max = min(NZ, int((bz + 10.0 - Z0) / STEP) + 1)
        for iz in range(iz_min, iz_max + 1):
            wz = Z0 + iz * STEP
            for ix in range(ix_min, ix_max + 1):
                wx = X0 + ix * STEP
                bd = math.hypot(wx - bx, wz - bz)
                if bd < 9.5:
                    wc, ws, wv = grid_w[iz][ix]
                    add_v = (1.0 - smoothstep(4.2, 9.5, bd)) * 0.92
                    grid_w[iz][ix] = (wc, ws, max(wv, add_v * (1.0 - wc)))

    # Build ONE unified smooth Coastal_Peninsula mesh with smooth COLOR_0 splat weights (ZERO discrete sawtooth quad edges!)
    clear_scene()
    pen_mat = make_pbr_mat("Peninsula_UnifiedSplat", (0.55, 0.62, 0.42), roughness=0.84, metallic=0.0)

    bm = bmesh.new()
    v_grid = [[None] * (NX + 1) for _ in range(NZ + 1)]
    for iz in range(NZ + 1):
        wz = Z0 + iz * STEP
        for ix in range(NX + 1):
            wx = X0 + ix * STEP
            wy = grid_y[iz][ix]
            v_grid[iz][ix] = bm.verts.new((wx, -wz, wy))

    bm.verts.ensure_lookup_table()
    uv_layer = bm.loops.layers.uv.verify()
    col_layer = bm.loops.layers.color.verify()
    UV_SCALE = 0.085

    for iz in range(NZ):
        for ix in range(NX):
            ys = (grid_y[iz][ix], grid_y[iz][ix + 1], grid_y[iz + 1][ix + 1], grid_y[iz + 1][ix])
            if max(ys) < SEA_Y - 3.6:
                continue
            coords = ((ix, iz), (ix, iz + 1), (ix + 1, iz + 1), (ix + 1, iz))
            vs = tuple(v_grid[cz_i][cx_i] for (cx_i, cz_i) in coords)
            f = bm.faces.new(vs)
            f.material_index = 0
            slope_boost = smoothstep(0.65, 1.85, max(ys) - min(ys))
            for loop, (cx_i, cz_i) in zip(f.loops, coords):
                co = loop.vert.co
                loop[uv_layer].uv = (co.x * UV_SCALE, -co.y * UV_SCALE)
                wc, ws, wv = grid_w[cz_i][cx_i]
                wc_eff = min(1.0, max(wc, slope_boost * 0.85))
                loop[col_layer] = (wc_eff, ws * (1.0 - wc_eff * 0.7), wv * (1.0 - wc_eff * 0.7), 1.0)

    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    pen_mesh = bpy.data.meshes.new("Coastal_Peninsula_Mesh")
    bm.to_mesh(pen_mesh)
    bm.free()
    pen_obj = bpy.data.objects.new("Coastal_Peninsula", pen_mesh)
    bpy.context.collection.objects.link(pen_obj)
    pen_obj.data.materials.append(pen_mat)
    for poly in pen_obj.data.polygons:
        poly.use_smooth = True

    out_pen = os.path.join(OUT_DIR, "s1-coastal-peninsula.glb")
    bpy.ops.export_scene.gltf(
        filepath=out_pen,
        export_format="GLB",
        export_yup=True,
        export_apply=True,
        export_texcoords=True,
        export_normals=True,
        export_tangents=True,
        export_attributes=True,
        export_materials="EXPORT",
    )
    print(f"Exported unified s1-coastal-peninsula.glb: {os.path.getsize(out_pen)} bytes ({len(pen_obj.data.polygons)} smooth quads)")

    # Place 3D Double-Sided Galvanized Chevron Curve Signs around all outer bends (|curv| > 0.0048, every 20m!)
    def wrap_ang(a):
        return math.atan2(math.sin(a), math.cos(a))

    signs = []
    for s_pos in range(24, int(total_len) - 18, 20):
        r = sample_at_s(float(s_pos))
        rp = sample_at_s(float(s_pos) - 7.0)
        rn = sample_at_s(float(s_pos) + 7.0)
        curv = wrap_ang(float(rn["h"]) - float(rp["h"])) / 14.0
        if abs(curv) > 0.0048:
            side_out = -1.0 if curv > 0 else 1.0
            lat = side_out * 9.35
            wx = r["p"][0] + r["R"][0] * lat
            wz = r["p"][2] + r["R"][2] * lat
            gy = max(float(r["p"][1]) - 0.08, sample_ground_y(wx, wz))
            yaw = math.atan2(r["T"][0], r["T"][2])
            signs.append({
                "kind": "Chevron_Sign_Right" if curv > 0 else "Chevron_Sign_Left",
                "x": round(wx, 3),
                "y": round(gy, 3),
                "z": round(wz, 3),
                "yaw": round(yaw, 4),
                "scale": 1.18,
            })

    rg = sample_at_s(7.8)
    gantry = {
        "kind": "Start_Gantry_GT",
        "x": round(float(rg["p"][0]), 3),
        "y": round(float(rg["p"][1]) + 0.02, 3),
        "z": round(float(rg["p"][2]), 3),
        "yaw": round(math.atan2(rg["T"][0], rg["T"][2]), 4),
        "scale": 1.0,
    }

    # Grounded Blender 4.5 3D Coastal Black Pines & Roadside Shrubs
    pines = []
    p_idx = 0
    for s_pos in range(10, int(total_len) - 10, 15):
        r = sample_at_s(float(s_pos))
        for side in (-1.0, 1.0):
            lat = side * (11.6 + ((p_idx * 7) % 5) * 3.0)
            wx = r["p"][0] + r["R"][0] * lat
            wz = r["p"][2] + r["R"][2] * lat
            _, rd, _ = nearest_road(wx, wz)
            if rd < 10.4:
                continue
            gy = sample_ground_y(wx, wz)
            if gy < SEA_Y + 1.45:
                continue
            if any((wx - b["x"]) ** 2 + (wz - b["z"]) ** 2 < 7.8 ** 2 for b in buildings):
                continue
            pines.append({
                "kind": "Tree_CoastalPine_A" if (p_idx % 2 == 0) else "Tree_CoastalPine_B",
                "x": round(wx, 3),
                "y": round(gy - 0.06, 3),
                "z": round(wz, 3),
                "yaw": round((p_idx * 2.39996) % (2.0 * math.pi), 4),
                "scale": round(0.88 + (p_idx % 4) * 0.14, 3),
            })
            p_idx += 1

    shrubs = []
    sh_idx = 0
    for s_pos in range(8, int(total_len) - 8, 12):
        r = sample_at_s(float(s_pos))
        for side in (-1.0, 1.0):
            lat = side * (9.5 + ((sh_idx * 5) % 4) * 1.4)
            wx = r["p"][0] + r["R"][0] * lat
            wz = r["p"][2] + r["R"][2] * lat
            _, rd, _ = nearest_road(wx, wz)
            if rd < 8.9:
                continue
            gy = sample_ground_y(wx, wz)
            if gy < SEA_Y + 1.35:
                continue
            if any((wx - b["x"]) ** 2 + (wz - b["z"]) ** 2 < 5.6 ** 2 for b in buildings):
                continue
            if any((wx - sg["x"]) ** 2 + (wz - sg["z"]) ** 2 < 2.5 ** 2 for sg in signs):
                continue
            shrubs.append({
                "kind": "Shrub_Coastal_A",
                "x": round(wx, 3),
                "y": round(gy - 0.08, 3),
                "z": round(wz, 3),
                "yaw": round((sh_idx * 1.913) % (2.0 * math.pi), 4),
                "scale": round(0.82 + (sh_idx % 4) * 0.16, 3),
            })
            sh_idx += 1

    # Coastal Highway Cantilevered Streetlights (rhythmic warm golden-hour road framing)
    streetlights = []
    sl_idx = 0
    for s_pos in range(32, int(total_len) - 28, 46):
        r = sample_at_s(float(s_pos))
        pref_side = 1.0 if (sl_idx % 2 == 0) else -1.0
        for side in (pref_side, -pref_side):
            lat = side * 8.75
            wx = r["p"][0] + r["R"][0] * lat
            wz = r["p"][2] + r["R"][2] * lat
            _, rd, _ = nearest_road(wx, wz)
            if rd < 8.1:
                continue
            gy = max(float(r["p"][1]) - 0.14, sample_ground_y(wx, wz))
            if gy < SEA_Y + 0.95:
                continue
            if any((wx - b["x"]) ** 2 + (wz - b["z"]) ** 2 < 4.8 ** 2 for b in buildings):
                continue
            if any((wx - sg["x"]) ** 2 + (wz - sg["z"]) ** 2 < 3.6 ** 2 for sg in signs):
                continue
            inward_x = -float(r["R"][0]) * side
            inward_z = -float(r["R"][2]) * side
            yaw = math.atan2(-inward_z, inward_x)
            streetlights.append({
                "kind": "Streetlight_Coastal",
                "x": round(wx, 3),
                "y": round(gy, 3),
                "z": round(wz, 3),
                "yaw": round(yaw, 4),
                "scale": 1.0,
            })
            break
        sl_idx += 1

    # Moored 3D Coastal Harbor Cruisers in open bay water (strict deep-water & shore clearance)
    boats = []
    bt_idx = 0
    for s_pos in range(40, int(total_len) - 30, 72):
        r = sample_at_s(float(s_pos))
        placed_here = False
        for side in (-1.0, 1.0):
            for base_lat in (68.0, 84.0, 102.0, 120.0):
                lat = side * (base_lat + (bt_idx % 3) * 6.0)
                wx = r["p"][0] + r["R"][0] * lat
                wz = r["p"][2] + r["R"][2] * lat
                if point_in_poly(wx, wz, poly_xz):
                    continue
                if not (X0 + 18.0 < wx < X1 - 18.0 and Z0 + 18.0 < wz < Z1 - 18.0):
                    continue
                _, rd, _ = nearest_road(wx, wz)
                if rd < 54.0:
                    continue
                deep_water = True
                for ox in (-5.5, 0.0, 5.5):
                    for oz in (-5.5, 0.0, 5.5):
                        if sample_ground_y(wx + ox, wz + oz) > SEA_Y - 1.45:
                            deep_water = False
                            break
                    if not deep_water:
                        break
                if not deep_water:
                    continue
                if any((wx - bt["x"]) ** 2 + (wz - bt["z"]) ** 2 < 24.0 ** 2 for bt in boats):
                    continue
                yaw = math.atan2(r["T"][0], r["T"][2]) + ((bt_idx % 5) - 2) * 0.30
                boats.append({
                    "kind": "Boat_Harbor_A",
                    "x": round(wx, 3),
                    "y": round(SEA_Y - 0.08, 3),
                    "z": round(wz, 3),
                    "yaw": round(yaw, 4),
                    "scale": round(0.94 + (bt_idx % 3) * 0.14, 3),
                })
                bt_idx += 1
                placed_here = True
                break
            if placed_here or len(boats) >= 16:
                break
        if len(boats) >= 16:
            break

    placements = {
        "seaLevelY": SEA_Y,
        "peninsulaBounds": {"x0": X0, "x1": X1, "z0": Z0, "z1": Z1},
        "gantry": gantry,
        "buildings": buildings,
        "signs": signs,
        "pines": pines,
        "shrubs": shrubs,
        "streetlights": streetlights,
        "boats": boats,
    }
    pl_path = os.path.join(OUT_DIR, "s1-placements.json")
    with open(pl_path, "w", encoding="utf-8") as f:
        json.dump(placements, f, indent=2)
    print(f"Saved s1-placements.json: {len(buildings)} buildings, {len(signs)} 3D signs, {len(pines)} Blender 3D pines, {len(shrubs)} roadside shrubs, {len(streetlights)} coastal streetlights, {len(boats)} harbor boats")


if __name__ == "__main__":
    build_architecture_glb()
    build_peninsula_and_placements()
    print("BLENDER_S1_WORLD_OK")
