#!/usr/bin/env python3
"""Deterministic compiler for verified external 3D meshes (`assets/pbr-coast/aaa-meshes.bin`).

Ingests clearly licensed open 3D assets and compiles them into a compact quantized binary
pack (`AAAM` v1: 16-bit quantized positions, crease-preserved smooth normals, indexed palette):
1. GT Supercar (`car_paint`, `car_glass`, `car_carbon`, `car_wheel_l`, `car_wheel_r`):
   - Source: Khronos Group `glTF-Sample-Assets` `Models/CarConcept`
   - Copyright & License: (c) 2024 Darmstadt Graphics Group GmbH, model and textures by
     Eric Chadwick, Creative Commons Attribution 4.0 International (CC-BY-4.0).
   - Trademark Hygiene: Nodes `License Plate` (32) and `InteriorSteeringEmblem` (23) are
     explicitly excluded so zero Khronos / 3D Commerce trademarked marks are embedded.
2. Photogrammetry Coastal Cliffs, Sea-Stack Boulders & Botanical Shrubs (`rock_09`, `rock_face_01`, `shrub_03`):
   - Source: Poly Haven (`https://polyhaven.com/license`)
   - License: CC0 1.0 Universal Public Domain Dedication (`CC0-1.0`).
"""
from __future__ import annotations

import argparse
import hashlib
import json
import os
import struct
import tempfile
import urllib.request
from pathlib import Path
import numpy as np

ROOT = Path(__file__).resolve().parent

SOURCES = {
    "car_concept_glb": {
        "url": "https://raw.githubusercontent.com/KhronosGroup/glTF-Sample-Assets/main/Models/CarConcept/glTF-Binary/CarConcept.glb",
        "license": "CC-BY-4.0",
        "attribution": "(c) 2024 Darmstadt Graphics Group GmbH (Eric Chadwick)",
    },
    "rock_09_gltf": {
        "url": "https://dl.polyhaven.org/file/ph-assets/Models/gltf/1k/rock_09/rock_09_1k.gltf",
        "bin_url": "https://dl.polyhaven.org/file/ph-assets/Models/gltf/8k/rock_09/rock_09.bin",
        "license": "CC0-1.0",
        "attribution": "Poly Haven CC0 (rock_09)",
    },
    "rock_face_01_gltf": {
        "url": "https://dl.polyhaven.org/file/ph-assets/Models/gltf/1k/rock_face_01/rock_face_01_1k.gltf",
        "bin_url": "https://dl.polyhaven.org/file/ph-assets/Models/gltf/8k/rock_face_01/rock_face_01.bin",
        "license": "CC0-1.0",
        "attribution": "Poly Haven CC0 (rock_face_01)",
    },
    "shrub_03_gltf": {
        "url": "https://dl.polyhaven.org/file/ph-assets/Models/gltf/1k/shrub_03/shrub_03_1k.gltf",
        "bin_url": "https://dl.polyhaven.org/file/ph-assets/Models/gltf/8k/shrub_03/shrub_03.bin",
        "license": "CC0-1.0",
        "attribution": "Poly Haven CC0 (shrub_03)",
    },
    "shrub_02_gltf": {
        "url": "https://dl.polyhaven.org/file/ph-assets/Models/gltf/1k/shrub_02/shrub_02_1k.gltf",
        "bin_url": "https://dl.polyhaven.org/file/ph-assets/Models/gltf/4k/shrub_02/shrub_02.bin",
        "license": "CC0-1.0",
        "attribution": "Poly Haven CC0 (shrub_02)",
    },
    "pine_sapling_small_gltf": {
        "url": "https://dl.polyhaven.org/file/ph-assets/Models/gltf/1k/pine_sapling_small/pine_sapling_small_1k.gltf",
        "bin_url": "https://dl.polyhaven.org/file/ph-assets/Models/gltf/8k/pine_sapling_small/pine_sapling_small.bin",
        "license": "CC0-1.0",
        "attribution": "Poly Haven CC0 (pine_sapling_small)",
    },
    "coastal_cliff_01_gltf": {
        "url": "https://dl.polyhaven.org/file/ph-assets/Models/gltf/1k/coastal_cliff_01/coastal_cliff_01_1k.gltf",
        "bin_url": "https://dl.polyhaven.org/file/ph-assets/Models/gltf/8k/coastal_cliff_01/coastal_cliff_01.bin",
        "license": "CC0-1.0",
        "attribution": "Poly Haven CC0 (coastal_cliff_01)",
    },
    "namaqualand_cliff_01_gltf": {
        "url": "https://dl.polyhaven.org/file/ph-assets/Models/gltf/1k/namaqualand_cliff_01/namaqualand_cliff_01_1k.gltf",
        "bin_url": "https://dl.polyhaven.org/file/ph-assets/Models/gltf/8k/namaqualand_cliff_01/namaqualand_cliff_01.bin",
        "license": "CC0-1.0",
        "attribution": "Poly Haven CC0 (namaqualand_cliff_01)",
    },
}

# Indexed linear-ready sRGB hex + gloss palette.
# Index 0 (`#5ec2e6`) satisfies `gg - r > .14 && b - r > .2` in `render-three-island.js`
# so custom player/rival/ghost automotive Clearcoat liveries tint `car_paint` body panels cleanly.
PALETTE = [
    ("#5ec2e6", 0.96),  # 0: Tintable Clearcoat primary bodywork
    ("#161d28", 0.76),  # 1: Two-tone gloss carbon/obsidian roof & sideblades
    ("#fff8e4", 0.99),  # 2: Warm LED/Xenon projector headlamp optics
    ("#ff2244", 0.98),  # 3: Ruby LED rear tail-light bar
    ("#ff9428", 0.95),  # 4: Amber LED rear turn signal accents
    ("#09131e", 0.99),  # 5: Deep smoked panoramic glass (white dielectric Fresnel specular)
    ("#1c232e", 0.56),  # 6: Exterior aero carbon splitter/diffuser/wing airfoil/mirrors
    ("#0e131a", 0.22),  # 7: Dark cabin interior & wheel-well backing shell
    ("#f5f9ff", 0.97),  # 8: Forged machined bright silver multi-spoke wheel face (`Rim1`) & swan-neck spine
    ("#161c26", 0.52),  # 9: Deep gunmetal inner rim barrel (`Rim2`)
    ("#c2cedb", 0.86),  # 10: Ventilated steel brake rotor (`Disc`)
    ("#f2a618", 0.88),  # 11: Anodized gold multi-piston Brembo caliper (`Brake`)
    ("#171b21", 0.14),  # 12: Low-profile performance tire carcass (`Tireside`/`Tiretread`)
    ("#c4bdb0", 0.12),  # 13: Sunlit weathered coastal basalt crest (`rock` * rock-albedo)
    ("#9c958a", 0.08),  # 14: Mid-slope stratified volcanic cliff face (`rock` * rock-albedo)
    ("#6e6961", 0.04),  # 15: Deep coastal rock crevice / wet basal wave-cut (`rock` * rock-albedo)
    ("#466434", 0.08),  # 16: Sunlit coastal botanical crown (`pine_tree_cc0` / `shrub`)
    ("#2c4625", 0.05),  # 17: Mid botanical foliage (`pine_tree_cc0` / `shrub`)
    ("#182916", 0.03),  # 18: Deep interior botanical occlusion (`pine_tree_cc0` / `shrub`)
    ("#4c3b2e", 0.04),  # 19: Natural weathered coastal pine bark (`pine_tree_cc0`)
]


def hex_to_rgb_u8(h: str) -> tuple[int, int, int]:
    s = h.lstrip("#")
    return int(s[0:2], 16), int(s[2:4], 16), int(s[4:6], 16)


def sha256_bytes(data: bytes) -> str:
    return hashlib.sha256(data).hexdigest()


def fetch_cached(url: str, cache_dir: Path, filename: str) -> Path:
    dest = cache_dir / filename
    if dest.exists() and dest.stat().st_size > 0:
        return dest
    req = urllib.request.Request(url, headers={"User-Agent": "StarRushAAA-AssetCompiler/1.0"})
    with urllib.request.urlopen(req, timeout=45) as resp:
        dest.write_bytes(resp.read())
    return dest


def load_glb(path: Path) -> tuple[dict, bytes]:
    raw = path.read_bytes()
    magic, version, _ = struct.unpack_from("<4sII", raw, 0)
    if magic != b"glTF" or version != 2:
        raise ValueError(f"Invalid GLB container: {path.name}")
    jlen, _ = struct.unpack_from("<I4s", raw, 12)
    gltf = json.loads(raw[20 : 20 + jlen].decode("utf-8"))
    bin_buf = raw[20 + jlen + 8 :]
    return gltf, bin_buf


def read_acc(gltf: dict, bin_buf: bytes, ai: int) -> np.ndarray:
    acc = gltf["accessors"][ai]
    bv = gltf["bufferViews"][acc["bufferView"]]
    off = bv.get("byteOffset", 0) + acc.get("byteOffset", 0)
    ctype = {5126: np.float32, 5123: np.uint16, 5125: np.uint32, 5121: np.uint8}[acc["componentType"]]
    cols = {"SCALAR": 1, "VEC2": 2, "VEC3": 3, "VEC4": 4}[acc["type"]]
    stride = bv.get("byteStride", 0)
    eb = np.dtype(ctype).itemsize * cols
    if stride and stride != eb:
        raw = np.frombuffer(bin_buf, dtype=np.uint8, count=acc["count"] * stride, offset=off).reshape((acc["count"], stride))
        arr = np.frombuffer(raw[:, :eb].tobytes(), dtype=ctype)
    else:
        arr = np.frombuffer(bin_buf, dtype=ctype, count=acc["count"] * cols, offset=off)
    return arr.reshape((acc["count"], cols)).copy() if cols > 1 else arr.copy()


def quat_to_mat(q: list[float]) -> np.ndarray:
    x, y, z, w = q
    return np.array(
        [
            [1 - 2 * (y * y + z * z), 2 * (x * y - z * w), 2 * (x * z + y * w), 0.0],
            [2 * (x * y + z * w), 1 - 2 * (x * x + z * z), 2 * (y * z - x * w), 0.0],
            [2 * (x * z - y * w), 2 * (y * z + x * w), 1 - 2 * (x * x + y * y), 0.0],
            [0.0, 0.0, 0.0, 1.0],
        ],
        dtype=np.float64,
    )


def compute_world_matrices(gltf: dict) -> dict[int, np.ndarray]:
    wm: dict[int, np.ndarray] = {}

    def local_m(n: dict) -> np.ndarray:
        if "matrix" in n:
            return np.array(n["matrix"], dtype=np.float64).reshape((4, 4)).T
        m = np.eye(4, dtype=np.float64)
        if "translation" in n:
            t = np.eye(4, dtype=np.float64)
            t[:3, 3] = n["translation"]
            m = m @ t
        if "rotation" in n:
            m = m @ quat_to_mat(n["rotation"])
        if "scale" in n:
            m = m @ np.diag([*n["scale"], 1.0])
        return m

    def walk(ni: int, pm: np.ndarray) -> None:
        cur = pm @ local_m(gltf["nodes"][ni])
        wm[ni] = cur
        for ch in gltf["nodes"][ni].get("children", []) or []:
            walk(ch, cur)

    for root_ni in gltf["scenes"][0]["nodes"]:
        walk(root_ni, np.eye(4, dtype=np.float64))
    return wm


def warp_car_coords(pos: np.ndarray, nrm: np.ndarray) -> tuple[np.ndarray, np.ndarray]:
    """Map CarConcept (+Z front, +Y up, +X left) -> Star-Rush-Reborn (+X front, +Y up, +Z right)."""
    cx, cy, cz = pos[:, 0], pos[:, 1], pos[:, 2]
    # Exact axle lock: cz = +1.48485 -> sx = +1.06; cz = -1.31410 -> sx = -1.02; rear bumper cz = -1.94 -> sx = -1.58
    k_mid = 2.08 / (1.48485 - (-1.31410))
    sx = np.where(
        cz < -1.31410,
        -1.02 + (cz - (-1.31410)) * 0.895,
        np.where(
            cz > 1.48485,
            1.06 + (cz - 1.48485) * 0.720,
            (cz - 0.085375) * k_mid + 0.02,
        ),
    )
    sy = cy * 0.82 + 0.0953
    sz = -cx * (0.83 / 0.980)

    nx, ny, nz = nrm[:, 0], nrm[:, 1], nrm[:, 2]
    snx = nz / 0.76
    sny = ny / 0.82
    snz = -nx / 0.847
    nl = np.sqrt(snx * snx + sny * sny + snz * snz)
    out_p = np.column_stack([sx, sy, sz]).astype(np.float32)
    out_n = np.column_stack([snx / np.maximum(nl, 1e-8), sny / np.maximum(nl, 1e-8), snz / np.maximum(nl, 1e-8)]).astype(np.float32)
    return out_p, out_n


def decimate_crease_aware(
    pos: np.ndarray,
    nrm: np.ndarray,
    pal: np.ndarray,
    idx: np.ndarray,
    grid_res: int,
    normal_res: float = 2.0,
) -> tuple[np.ndarray, np.ndarray, np.ndarray, np.ndarray]:
    pmin = pos.min(axis=0)
    pmax = pos.max(axis=0)
    step = float(np.maximum(pmax - pmin, 1e-5).max()) / float(grid_res)
    qpos = np.floor((pos - pmin) / step).astype(np.int64)
    qnrm = np.round(nrm * normal_res).astype(np.int64) + 12
    keys = np.column_stack([qpos, qnrm, pal.astype(np.int64)])
    _, inv = np.unique(keys, axis=0, return_inverse=True)
    n_clusters = int(inv.max()) + 1

    new_pos = np.zeros((n_clusters, 3), dtype=np.float64)
    acc_nrm = np.zeros((n_clusters, 3), dtype=np.float64)
    counts = np.bincount(inv, minlength=n_clusters).astype(np.float64)[:, None]
    for c in range(3):
        new_pos[:, c] = np.bincount(inv, weights=pos[:, c], minlength=n_clusters)
        acc_nrm[:, c] = np.bincount(inv, weights=nrm[:, c], minlength=n_clusters)
    new_pos /= np.maximum(counts, 1.0)
    first_idx = np.zeros(n_clusters, dtype=np.int64)
    first_idx[inv] = np.arange(len(inv))
    new_pal = pal[first_idx]

    tri = inv[idx.reshape((-1, 3))]
    valid = (tri[:, 0] != tri[:, 1]) & (tri[:, 1] != tri[:, 2]) & (tri[:, 2] != tri[:, 0])
    tri = tri[valid]
    s_tri = np.sort(tri, axis=1)
    _, uniq_t = np.unique(s_tri, axis=0, return_index=True)
    tri = tri[np.sort(uniq_t)]

    used = np.unique(tri)
    remap = np.full(n_clusters, -1, dtype=np.int64)
    remap[used] = np.arange(len(used))
    new_pos = new_pos[used].astype(np.float32)
    acc_nrm = acc_nrm[used]
    new_pal = new_pal[used]
    tri = remap[tri]

    p0, p1, p2 = new_pos[tri[:, 0]], new_pos[tri[:, 1]], new_pos[tri[:, 2]]
    fn = np.cross(p1 - p0, p2 - p0)
    valid_area = np.linalg.norm(fn, axis=1) > 1e-10
    tri = tri[valid_area]
    fn = fn[valid_area]

    # Preserve original smooth CAD/photogrammetry normals where non-zero, falling back to area-weighted face normals
    nl = np.linalg.norm(acc_nrm, axis=1, keepdims=True)
    if float((nl > 1e-5).mean()) > 0.95:
        new_nrm = (acc_nrm / np.maximum(nl, 1e-8)).astype(np.float32)
    else:
        new_nrm_f = np.zeros_like(new_pos, dtype=np.float64)
        for k in range(3):
            for c in range(3):
                new_nrm_f[:, c] += np.bincount(tri[:, k], weights=fn[:, c], minlength=len(new_pos))
        nl2 = np.linalg.norm(new_nrm_f, axis=1, keepdims=True)
        new_nrm = (new_nrm_f / np.maximum(nl2, 1e-8)).astype(np.float32)
    if len(new_pos) > 65530:
        raise ValueError(f"Decimated mesh exceeds Uint16 limit: {len(new_pos)} verts")
    return new_pos, new_nrm, new_pal, tri.reshape(-1).astype(np.uint16)


def merge_parts(parts: list[tuple[np.ndarray, np.ndarray, np.ndarray, np.ndarray]]) -> tuple[np.ndarray, np.ndarray, np.ndarray, np.ndarray]:
    pos_l, nrm_l, pal_l, idx_l = [], [], [], []
    v_off = 0
    for p, n, pl, ix in parts:
        pos_l.append(p)
        nrm_l.append(n)
        pal_l.append(pl)
        idx_l.append(ix.astype(np.int64) + v_off)
        v_off += len(p)
    return (
        np.vstack(pos_l).astype(np.float32),
        np.vstack(nrm_l).astype(np.float32),
        np.concatenate(pal_l).astype(np.uint8),
        np.concatenate(idx_l).astype(np.int64),
    )


def build_swan_neck_gt3_wing() -> list[tuple[np.ndarray, np.ndarray, np.ndarray, np.ndarray]]:
    """Build a sculpted 3D cambered NACA airfoil GT3 rear wing with unmistakable overhead swan-neck gooseneck pylons."""
    parts: list[tuple[np.ndarray, np.ndarray, np.ndarray, np.ndarray]] = []

    # 1. Swept cambered 3D airfoil mainplane across 9 spanwise stations z in [-0.84, +0.84]
    n_prof = 14
    prof = []
    for k in range(n_prof):
        ang = (2.0 * np.pi * k) / n_prof
        # u in [0, 1] from trailing edge (0) to leading edge (1) and back
        u = 0.5 * (1.0 - np.cos(ang))
        camber = 0.036 * np.sin(np.pi * u)
        thick = 0.022 * (np.sqrt(np.maximum(u, 1e-4)) * (1.0 - 0.72 * u))
        upper = np.sin(ang) >= 0.0
        y_local = camber + (thick if upper else -thick * 0.65)
        prof.append((u, y_local))

    z_stations = np.array([-0.84, -0.62, -0.36, -0.14, 0.0, 0.14, 0.36, 0.62, 0.84], dtype=np.float32)
    w_pos, w_idx = [], []
    aoa = 0.14  # aggressive GT3 downforce angle of attack
    ca, sa = np.cos(aoa), np.sin(aoa)
    for zi in z_stations:
        az = abs(float(zi))
        chord = 0.31 - 0.035 * (az / 0.84) ** 2
        x_te = -1.595 - 0.045 * (1.0 - (az / 0.84) ** 2)
        y_base = 1.135 + 0.024 * (az / 0.84) ** 2
        for u, yl in prof:
            dx_c = u * chord
            wx = x_te + dx_c * ca - yl * sa
            wy = y_base - dx_c * sa + yl * ca
            w_pos.append([wx, wy, float(zi)])
    for s in range(len(z_stations) - 1):
        b0, b1 = s * n_prof, (s + 1) * n_prof
        for k in range(n_prof):
            kn = (k + 1) % n_prof
            w_pos_idx = [b0 + k, b1 + k, b1 + kn, b0 + k, b1 + kn, b0 + kn]
            w_idx.extend(w_pos_idx)
    wp_arr = np.array(w_pos, dtype=np.float32)
    wi_arr = np.array(w_idx, dtype=np.int64)
    wn_arr = np.zeros_like(wp_arr, dtype=np.float64)
    tris = wi_arr.reshape((-1, 3))
    fn = np.cross(wp_arr[tris[:, 1]] - wp_arr[tris[:, 0]], wp_arr[tris[:, 2]] - wp_arr[tris[:, 0]])
    for k in range(3):
        for c in range(3):
            wn_arr[:, c] += np.bincount(tris[:, k], weights=fn[:, c], minlength=len(wp_arr))
    wn_arr /= np.maximum(np.linalg.norm(wn_arr, axis=1, keepdims=True), 1e-8)
    parts.append((wp_arr, wn_arr.astype(np.float32), np.full(len(wp_arr), 6, dtype=np.uint8), wi_arr))

    # 2. Overhead curved Gooseneck Swan-Neck Pylons (arching UP to y=1.255m OVER the top of the wing!)
    swan_curve = [
        (-1.12, 0.80, 0.085),
        (-1.17, 0.90, 0.074),
        (-1.23, 1.02, 0.066),
        (-1.29, 1.14, 0.060),
        (-1.34, 1.225, 0.056),
        (-1.39, 1.255, 0.054),
        (-1.44, 1.242, 0.052),
        (-1.47, 1.200, 0.048),
        (-1.46, 1.135, 0.052),
    ]
    for side in (-1.0, 1.0):
        zc = side * 0.36
        p_pos, p_idx = [], []
        for cx, cy, chord in swan_curve:
            half_t = 0.017
            ring = [
                [cx + chord * 0.55, cy, zc],
                [cx + chord * 0.20, cy + 0.016, zc + half_t],
                [cx - chord * 0.45, cy + 0.012, zc + half_t * 0.85],
                [cx - chord * 0.55, cy, zc],
                [cx - chord * 0.45, cy - 0.012, zc - half_t * 0.85],
                [cx + chord * 0.20, cy - 0.016, zc - half_t],
            ]
            p_pos.extend(ring)
        nr = 6
        for s in range(len(swan_curve) - 1):
            a0, a1 = s * nr, (s + 1) * nr
            for k in range(nr):
                kn = (k + 1) % nr
                p_idx.extend([a0 + k, a1 + k, a1 + kn, a0 + k, a1 + kn, a0 + kn])
        pp = np.array(p_pos, dtype=np.float32)
        pi = np.array(p_idx, dtype=np.int64)
        pn = np.zeros_like(pp, dtype=np.float64)
        pt = pi.reshape((-1, 3))
        pfn = np.cross(pp[pt[:, 1]] - pp[pt[:, 0]], pp[pt[:, 2]] - pp[pt[:, 0]])
        for k in range(3):
            for c in range(3):
                pn[:, c] += np.bincount(pt[:, k], weights=pfn[:, c], minlength=len(pp))
        pn /= np.maximum(np.linalg.norm(pn, axis=1, keepdims=True), 1e-8)
        # Machined bright titanium-silver upper gooseneck arch (pal=8) so swan-neck silhouette pops unmistakably!
        pal_p = np.where(pp[:, 1] > 1.04, 8, 6).astype(np.uint8)
        parts.append((pp, pn.astype(np.float32), pal_p, pi))

        # Sculpted swept GT3 carbon endplates at z = +-0.848
        ze = side * 0.848
        ht = 0.009 * side
        ep_quad = np.array(
            [
                [-1.25, 1.22, ze + ht], [-1.66, 1.25, ze + ht], [-1.69, 0.99, ze + ht], [-1.31, 0.97, ze + ht],
                [-1.25, 1.22, ze - ht], [-1.66, 1.25, ze - ht], [-1.69, 0.99, ze - ht], [-1.31, 0.97, ze - ht],
            ],
            dtype=np.float32,
        )
        ep_faces = [
            (0, 1, 2), (0, 2, 3), (4, 6, 5), (4, 7, 6),
            (0, 4, 5), (0, 5, 1), (1, 5, 6), (1, 6, 2),
            (2, 6, 7), (2, 7, 3), (3, 7, 4), (3, 4, 0),
        ]
        if side < 0:
            ep_faces = [(a, c, b) for a, b, c in ep_faces]
        ei = np.array(ep_faces, dtype=np.int64).reshape(-1)
        en = np.zeros_like(ep_quad, dtype=np.float64)
        et = ei.reshape((-1, 3))
        efn = np.cross(ep_quad[et[:, 1]] - ep_quad[et[:, 0]], ep_quad[et[:, 2]] - ep_quad[et[:, 0]])
        for k in range(3):
            for c in range(3):
                en[:, c] += np.bincount(et[:, k], weights=efn[:, c], minlength=len(ep_quad))
        en /= np.maximum(np.linalg.norm(en, axis=1, keepdims=True), 1e-8)
        parts.append((ep_quad, en.astype(np.float32), np.full(len(ep_quad), 6, dtype=np.uint8), ei))

    return parts


def extract_car_meshes(gltf: dict, bin_buf: bytes) -> dict[str, tuple[np.ndarray, np.ndarray, np.ndarray, np.ndarray]]:
    wm = compute_world_matrices(gltf)
    materials = [m.get("name", f"mat_{i}") for i, m in enumerate(gltf.get("materials", []))]

    # Explicitly exclude Khronos trademark nodes (License Plate = 32, InteriorSteeringEmblem = 23)
    # plus hidden internal engine/axle/under-hood mechanical nodes (0, 3, 4, 5, 45, 46, 48, 100)
    excluded_nodes = {0, 3, 4, 5, 23, 32, 45, 46, 48, 100}
    wheel_subtrees = {80, 81, 82, 83, 84, 85, 86, 87, 88, 89, 90, 91, 92, 93, 94, 95, 96, 97, 98, 99}
    # Keep a clean dark cabin silhouette so windows are never see-through hollow
    keep_interior = {"InteriorDashMid", "InteriorSeatsColor2", "InteriorRearHatch", "InteriorPillar"}

    paint_parts, glass_parts, carbon_parts = [], [], []

    def transform_prim(ni: int, prim: dict) -> tuple[np.ndarray, np.ndarray, np.ndarray]:
        m = wm[ni]
        pos = read_acc(gltf, bin_buf, prim["attributes"]["POSITION"]).astype(np.float64)
        wpos = (m @ np.hstack([pos, np.ones((len(pos), 1))]).T).T[:, :3]
        if "NORMAL" in prim["attributes"]:
            nrm = read_acc(gltf, bin_buf, prim["attributes"]["NORMAL"]).astype(np.float64)
            nmat = np.linalg.inv(m[:3, :3]).T
            wnrm = (nmat @ nrm.T).T
            nl = np.linalg.norm(wnrm, axis=1, keepdims=True)
            wnrm /= np.maximum(nl, 1e-8)
        else:
            wnrm = np.tile([0.0, 1.0, 0.0], (len(pos), 1))
        idx = read_acc(gltf, bin_buf, prim["indices"]).astype(np.int64) if "indices" in prim else np.arange(len(pos), dtype=np.int64)
        if np.linalg.det(m[:3, :3]) < 0:
            idx = idx.reshape((-1, 3))[:, [0, 2, 1]].reshape(-1)
        return warp_car_coords(wpos, wnrm) + (idx,)

    for ni, n in enumerate(gltf["nodes"]):
        if ni in excluded_nodes or ni in wheel_subtrees:
            continue
        mi = n.get("mesh")
        if mi is None:
            continue
        nname = n.get("name", "")
        if nname.startswith("Interior") and nname not in keep_interior:
            continue
        for prim in gltf["meshes"][mi]["primitives"]:
            mat_name = materials[prim["material"]] if "material" in prim else "none"
            if mat_name == "License":
                continue
            sp, sn, sidx = transform_prim(ni, prim)
            if mat_name == "Glass":
                glass_parts.append((sp, sn, np.full(len(sp), 5, dtype=np.uint8), sidx))
            elif mat_name.startswith("Paint 1"):
                paint_parts.append((sp, sn, np.full(len(sp), 0, dtype=np.uint8), sidx))
            elif mat_name.startswith("Paint 2"):
                paint_parts.append((sp, sn, np.full(len(sp), 1, dtype=np.uint8), sidx))
            elif mat_name == "Headlight":
                paint_parts.append((sp, sn, np.full(len(sp), 2, dtype=np.uint8), sidx))
            elif mat_name == "Brakelight":
                paint_parts.append((sp, sn, np.full(len(sp), 3, dtype=np.uint8), sidx))
            elif mat_name == "Signallight":
                paint_parts.append((sp, sn, np.full(len(sp), 4, dtype=np.uint8), sidx))
            elif nname in keep_interior:
                carbon_parts.append((sp, sn, np.full(len(sp), 7, dtype=np.uint8), sidx))
            else:
                carbon_parts.append((sp, sn, np.full(len(sp), 6, dtype=np.uint8), sidx))

    # Add stationary Brembo brake calipers (`Wheel*BrakePad`: nodes 82, 87, 92, 97) pushed out +0.075m to match wide GT stance
    for cal_ni in (82, 87, 92, 97):
        for prim in gltf["meshes"][gltf["nodes"][cal_ni]["mesh"]]["primitives"]:
            sp, sn, sidx = transform_prim(cal_ni, prim)
            sp = sp.copy()
            sp[:, 2] += np.sign(sp[:, 2]) * 0.075
            carbon_parts.append((sp, sn, np.full(len(sp), 11, dtype=np.uint8), sidx))

    carbon_parts.extend(build_swan_neck_gt3_wing())

    # Extract left forged alloy rim + brake rotor (`car_wheel_l`) & matte vulcanized tire (`car_tire_l`); right side mirrored at runtime!
    rim_parts, tire_parts = [], []
    cx_center, cz_center = +0.9755, +1.4857
    for cni in (81, 83, 84):
        m = wm[cni]
        mi = gltf["nodes"][cni]["mesh"]
        for prim in gltf["meshes"][mi]["primitives"]:
            mat_name = materials[prim["material"]] if "material" in prim else "none"
            pos = read_acc(gltf, bin_buf, prim["attributes"]["POSITION"]).astype(np.float64)
            wpos = (m @ np.hstack([pos, np.ones((len(pos), 1))]).T).T[:, :3]
            nrm = read_acc(gltf, bin_buf, prim["attributes"]["NORMAL"]).astype(np.float64)
            wnrm = (np.linalg.inv(m[:3, :3]).T @ nrm.T).T
            wnrm /= np.maximum(np.linalg.norm(wnrm, axis=1, keepdims=True), 1e-8)
            idx = read_acc(gltf, bin_buf, prim["indices"]).astype(np.int64)
            if np.linalg.det(m[:3, :3]) < 0:
                idx = idx.reshape((-1, 3))[:, [0, 2, 1]].reshape(-1)
            r_scale = 0.378 / 0.3838
            w_scale = 0.50
            wx = (wpos[:, 2] - cz_center) * r_scale
            wy = (wpos[:, 1] - 0.3838) * r_scale
            wz = -(wpos[:, 0] - cx_center) * w_scale
            wnx = wnrm[:, 2]
            wny = wnrm[:, 1]
            wnz = -wnrm[:, 0]
            wnl = np.sqrt(wnx * wnx + wny * wny + wnz * wnz)
            pal_id = 8 if mat_name == "Rim1" else 9 if mat_name == "Rim2" else 10 if mat_name == "Disc" else 12
            part = (
                np.column_stack([wx, wy, wz]).astype(np.float32),
                np.column_stack([wnx / wnl, wny / wnl, wnz / wnl]).astype(np.float32),
                np.full(len(pos), pal_id, dtype=np.uint8),
                idx,
            )
            if pal_id == 12:
                tire_parts.append(part)
            else:
                rim_parts.append(part)

    return {
        # Smooth Class-A automotive shading (`normal_res=0.88` welds continuous body curvature while keeping sharp >60deg panel creases!)
        "car_paint": decimate_crease_aware(*merge_parts(paint_parts), grid_res=78, normal_res=0.88),
        "car_glass": decimate_crease_aware(*merge_parts(glass_parts), grid_res=58, normal_res=0.88),
        "car_carbon": decimate_crease_aware(*merge_parts(carbon_parts), grid_res=48, normal_res=1.6),
        "car_wheel_l": decimate_crease_aware(*merge_parts(rim_parts), grid_res=32, normal_res=2.4),
        "car_tire_l": decimate_crease_aware(*merge_parts(tire_parts), grid_res=20, normal_res=1.8),
    }


def extract_polyhaven_rock(gltf_path: Path, bin_path: Path, grid_res: int) -> tuple[np.ndarray, np.ndarray, np.ndarray, np.ndarray]:
    gltf = json.loads(gltf_path.read_text("utf-8"))
    bbuf = bin_path.read_bytes()
    prim = gltf["meshes"][0]["primitives"][0]
    pos = read_acc(gltf, bbuf, prim["attributes"]["POSITION"]).astype(np.float32)
    nrm = read_acc(gltf, bbuf, prim["attributes"]["NORMAL"]).astype(np.float32)
    idx = read_acc(gltf, bbuf, prim["indices"]).astype(np.int64)

    # Normalize to Star-Rush-Reborn coastalRockData unit envelope: x in [-0.5, 0.5], y in [0.0, 1.0], z in [-0.5, 0.5]
    pmin = pos.min(axis=0)
    pmax = pos.max(axis=0)
    span = np.maximum(pmax - pmin, 1e-6)
    nx = (pos[:, 0] - 0.5 * (pmin[0] + pmax[0])) / span[0]
    ny = (pos[:, 1] - pmin[1]) / span[1]
    nz = (pos[:, 2] - 0.5 * (pmin[2] + pmax[2])) / span[2]
    npos = np.column_stack([nx, ny, nz]).astype(np.float32)

    # Assign natural height + slope rock strata vertex palette (sunlit crest / mid cliff / basal wave-cut)
    pal = np.where((ny > 0.62) & (nrm[:, 1] > 0.45), 13, np.where(ny < 0.22, 15, 14)).astype(np.uint8)
    return decimate_crease_aware(npos, nrm, pal, idx, grid_res=grid_res, normal_res=1.3)


def extract_polyhaven_pine_tree(gltf_path: Path, bin_path: Path) -> tuple[np.ndarray, np.ndarray, np.ndarray, np.ndarray]:
    """Compile Poly Haven CC0 `pine_sapling_small` (all 3 scanned pine sub-trees composed into a rich 5.4m coastal black pine!)."""
    gltf = json.loads(gltf_path.read_text("utf-8"))
    bbuf = bin_path.read_bytes()
    mats = [m.get("name", f"m{i}") for i, m in enumerate(gltf.get("materials", []))]
    placements = [
        (1, 0.0, 0.0, 0.0, 4.35, 4.35, 0.0),      # central tall scanned pine leader
        (0, -0.45, 0.35, 0.22, 3.85, 3.55, 1.9),  # wind-swept left lower bough
        (2, 0.42, 0.55, -0.24, 3.95, 3.65, 4.1),  # wind-swept right upper bough
    ]
    parts = []
    for mi, ox, oy, oz, s_xz, s_y, yaw in placements:
        m = gltf["meshes"][mi]
        all_p = [read_acc(gltf, bbuf, pr["attributes"]["POSITION"]).astype(np.float32) for pr in m["primitives"]]
        cat_p = np.vstack(all_p)
        pmin, pmax = cat_p.min(axis=0), cat_p.max(axis=0)
        h = max(1e-4, float(pmax[1] - pmin[1]))
        cx, cz = 0.5 * (pmin[0] + pmax[0]), 0.5 * (pmin[2] + pmax[2])
        ca, sa = np.cos(yaw), np.sin(yaw)
        for pr in m["primitives"]:
            mat_name = mats[pr.get("material", 0)] if "material" in pr else ""
            pos = read_acc(gltf, bbuf, pr["attributes"]["POSITION"]).astype(np.float32)
            nrm = read_acc(gltf, bbuf, pr["attributes"]["NORMAL"]).astype(np.float32)
            idx = read_acc(gltf, bbuf, pr["indices"]).astype(np.int64)
            lx = ((pos[:, 0] - cx) / h) * s_xz
            ly = ((pos[:, 1] - pmin[1]) / h) * s_y
            lz = ((pos[:, 2] - cz) / h) * s_xz
            rx = lx * ca - lz * sa + ox
            ry = ly + oy
            rz = lx * sa + lz * ca + oz
            rnx = nrm[:, 0] * ca - nrm[:, 2] * sa
            rnz = nrm[:, 0] * sa + nrm[:, 2] * ca
            if "bark" in mat_name:
                pal = np.full(len(pos), 19, dtype=np.uint8)
                parts.append((np.column_stack([rx, ry, rz]).astype(np.float32), np.column_stack([rnx, nrm[:, 1], rnz]).astype(np.float32), pal, idx))
            else:
                # Subsample dense 130k-vert scanned pine needles cleanly by triangle stride before crease-aware decimation
                tri = idx.reshape((-1, 3))[::18].reshape(-1)
                used = np.unique(tri)
                remap = np.full(len(pos), -1, dtype=np.int64)
                remap[used] = np.arange(len(used))
                sp = np.column_stack([rx, ry, rz])[used].astype(np.float32)
                sn = np.column_stack([rnx, nrm[:, 1], rnz])[used].astype(np.float32)
                rel_y = (sp[:, 1] - sp[:, 1].min()) / max(1e-4, float(sp[:, 1].max() - sp[:, 1].min()))
                pal = np.where((rel_y > 0.62) & (sn[:, 1] > 0.15), 16, np.where(rel_y > 0.28, 17, 18)).astype(np.uint8)
                parts.append((sp, sn, pal, remap[tri]))
    return decimate_crease_aware(*merge_parts(parts), grid_res=24, normal_res=1.1)


def extract_polyhaven_shrub(gltf_path: Path, bin_path: Path, target_h: float = 0.68, grid_res: int = 18) -> tuple[np.ndarray, np.ndarray, np.ndarray, np.ndarray]:
    gltf = json.loads(gltf_path.read_text("utf-8"))
    bbuf = bin_path.read_bytes()
    parts = []
    offsets = [(0.0, 0.0, 0.0, 0.0), (-0.24, -0.02, 0.16, 1.3), (0.22, -0.02, -0.14, 2.5), (0.04, 0.02, 0.22, 4.0)]
    for mi, m in enumerate(gltf["meshes"][:4]):
        prim = m["primitives"][0]
        pos = read_acc(gltf, bbuf, prim["attributes"]["POSITION"]).astype(np.float32)
        nrm = read_acc(gltf, bbuf, prim["attributes"]["NORMAL"]).astype(np.float32)
        idx = read_acc(gltf, bbuf, prim["indices"]).astype(np.int64)
        pmin, pmax = pos.min(axis=0), pos.max(axis=0)
        h = max(1e-4, float(pmax[1] - pmin[1]))
        sc = target_h / h
        pos = (pos - np.array([0.5 * (pmin[0] + pmax[0]), pmin[1], 0.5 * (pmin[2] + pmax[2])], dtype=np.float32)) * sc
        ox, oy, oz, yaw = offsets[mi % len(offsets)]
        ca, sa = np.cos(yaw), np.sin(yaw)
        rx = pos[:, 0] * ca - pos[:, 2] * sa + ox
        ry = pos[:, 1] + oy
        rz = pos[:, 0] * sa + pos[:, 2] * ca + oz
        rnx = nrm[:, 0] * ca - nrm[:, 2] * sa
        rnz = nrm[:, 0] * sa + nrm[:, 2] * ca
        rel_y = (ry - ry.min()) / max(1e-4, float(ry.max() - ry.min()))
        pal = np.where(rel_y > 0.66, 16, np.where(rel_y > 0.30, 17, 18)).astype(np.uint8)
        parts.append((np.column_stack([rx, ry, rz]).astype(np.float32), np.column_stack([rnx, nrm[:, 1], rnz]).astype(np.float32), pal, idx))
    return decimate_crease_aware(*merge_parts(parts), grid_res=grid_res, normal_res=1.1)


def pack_aaam_binary(meshes: dict[str, tuple[np.ndarray, np.ndarray, np.ndarray, np.ndarray]]) -> tuple[bytes, dict]:
    buf = bytearray()
    buf.extend(struct.pack("<4sHHHH", b"AAAM", 1, len(meshes), len(PALETTE), 0))
    for hex_c, gloss in PALETTE:
        r, g, b = hex_to_rgb_u8(hex_c)
        buf.extend(struct.pack("<BBBB", r, g, b, int(round(np.clip(gloss, 0.0, 1.0) * 255.0))))

    meta = {}
    for name, (pos, nrm, pal, idx) in meshes.items():
        nb = name.encode("ascii")
        buf.append(len(nb))
        buf.extend(nb)
        while len(buf) % 4 != 0:
            buf.append(0)
        pmin = pos.min(axis=0).astype(np.float32)
        pmax = pos.max(axis=0).astype(np.float32)
        span = np.maximum(pmax - pmin, 1e-6).astype(np.float32)
        buf.extend(struct.pack("<6f", float(pmin[0]), float(pmin[1]), float(pmin[2]), float(span[0]), float(span[1]), float(span[2])))
        vcnt = len(pos)
        tcnt = len(idx) // 3
        buf.extend(struct.pack("<HH", vcnt, tcnt))

        qpos = np.clip(np.round(((pos - pmin) / span) * 65535.0), 0, 65535).astype("<u2")
        buf.extend(qpos.tobytes())

        qnrm = np.clip(np.round(nrm * 127.0), -127, 127).astype(np.int8)
        np_pack = np.zeros((vcnt, 4), dtype=np.uint8)
        np_pack[:, :3] = qnrm.view(np.uint8)
        np_pack[:, 3] = pal
        buf.extend(np_pack.tobytes())
        while len(buf) % 2 != 0:
            buf.append(0)

        buf.extend(idx.astype("<u2").tobytes())
        while len(buf) % 4 != 0:
            buf.append(0)

        meta[name] = {
            "verts": int(vcnt),
            "tris": int(tcnt),
            "min": [round(float(x), 4) for x in pmin],
            "max": [round(float(x), 4) for x in pmax],
        }
    return bytes(buf), meta


def main() -> None:
    parser = argparse.ArgumentParser()
    parser.add_argument("--cache-dir", default=os.environ.get("AAA_MESH_CACHE", ""))
    args = parser.parse_args()

    cache_dir = Path(args.cache_dir) if args.cache_dir else Path(tempfile.gettempdir()) / "star-rush-aaa-cc0-cache"
    cache_dir.mkdir(parents=True, exist_ok=True)

    car_glb = fetch_cached(SOURCES["car_concept_glb"]["url"], cache_dir, "CarConcept.glb")
    r09_gltf = fetch_cached(SOURCES["rock_09_gltf"]["url"], cache_dir, "rock_09.gltf")
    r09_bin = fetch_cached(SOURCES["rock_09_gltf"]["bin_url"], cache_dir, "rock_09.bin")
    rf1_gltf = fetch_cached(SOURCES["rock_face_01_gltf"]["url"], cache_dir, "rock_face_01.gltf")
    rf1_bin = fetch_cached(SOURCES["rock_face_01_gltf"]["bin_url"], cache_dir, "rock_face_01.bin")
    sh3_gltf = fetch_cached(SOURCES["shrub_03_gltf"]["url"], cache_dir, "shrub_03.gltf")
    sh3_bin = fetch_cached(SOURCES["shrub_03_gltf"]["bin_url"], cache_dir, "shrub_03.bin")
    sh2_gltf = fetch_cached(SOURCES["shrub_02_gltf"]["url"], cache_dir, "shrub_02.gltf")
    sh2_bin = fetch_cached(SOURCES["shrub_02_gltf"]["bin_url"], cache_dir, "shrub_02.bin")
    ps_gltf = fetch_cached(SOURCES["pine_sapling_small_gltf"]["url"], cache_dir, "pine_sapling_small.gltf")
    ps_bin = fetch_cached(SOURCES["pine_sapling_small_gltf"]["bin_url"], cache_dir, "pine_sapling_small.bin")
    cc1_gltf = fetch_cached(SOURCES["coastal_cliff_01_gltf"]["url"], cache_dir, "coastal_cliff_01.gltf")
    cc1_bin = fetch_cached(SOURCES["coastal_cliff_01_gltf"]["bin_url"], cache_dir, "coastal_cliff_01.bin")
    nc1_gltf = fetch_cached(SOURCES["namaqualand_cliff_01_gltf"]["url"], cache_dir, "namaqualand_cliff_01.gltf")
    nc1_bin = fetch_cached(SOURCES["namaqualand_cliff_01_gltf"]["bin_url"], cache_dir, "namaqualand_cliff_01.bin")

    car_gltf, car_bin = load_glb(car_glb)
    meshes = extract_car_meshes(car_gltf, car_bin)
    meshes["rock_09"] = extract_polyhaven_rock(r09_gltf, r09_bin, grid_res=14)
    meshes["rock_face_01"] = extract_polyhaven_rock(rf1_gltf, rf1_bin, grid_res=15)
    meshes["coastal_cliff_01"] = extract_polyhaven_rock(cc1_gltf, cc1_bin, grid_res=10)
    meshes["rock_cliff_02"] = extract_polyhaven_rock(nc1_gltf, nc1_bin, grid_res=11)
    meshes["pine_tree_cc0"] = extract_polyhaven_pine_tree(ps_gltf, ps_bin)
    meshes["shrub_02"] = extract_polyhaven_shrub(sh2_gltf, sh2_bin, target_h=0.92, grid_res=10)
    meshes["shrub_03"] = extract_polyhaven_shrub(sh3_gltf, sh3_bin, target_h=0.62, grid_res=15)

    packed, mesh_meta = pack_aaam_binary(meshes)
    out_bin = ROOT / "aaa-meshes.bin"
    out_bin.write_bytes(packed)

    manifest = {
        "schema": "star-rush-aaa-meshes/v1",
        "binary": {
            "file": "aaa-meshes.bin",
            "bytes": len(packed),
            "sha256": sha256_bytes(packed),
        },
        "sources": {
            "CarConcept": {
                "url": SOURCES["car_concept_glb"]["url"],
                "sha256": sha256_bytes(car_glb.read_bytes()),
                "license": "CC-BY-4.0",
                "attribution": "Copyright (c) 2024 Darmstadt Graphics Group GmbH. Model and textures by Eric Chadwick. Khronos trademark logo nodes (License Plate, InteriorSteeringEmblem) excluded.",
            },
            "rock_09": {
                "url": SOURCES["rock_09_gltf"]["url"],
                "binSha256": sha256_bytes(r09_bin.read_bytes()),
                "license": "CC0-1.0",
                "attribution": "Poly Haven CC0 1.0 Public Domain (rock_09)",
            },
            "rock_face_01": {
                "url": SOURCES["rock_face_01_gltf"]["url"],
                "binSha256": sha256_bytes(rf1_bin.read_bytes()),
                "license": "CC0-1.0",
                "attribution": "Poly Haven CC0 1.0 Public Domain (rock_face_01)",
            },
            "coastal_cliff_01": {
                "url": SOURCES["coastal_cliff_01_gltf"]["url"],
                "binSha256": sha256_bytes(cc1_bin.read_bytes()),
                "license": "CC0-1.0",
                "attribution": "Poly Haven CC0 1.0 Public Domain (coastal_cliff_01)",
            },
            "namaqualand_cliff_01": {
                "url": SOURCES["namaqualand_cliff_01_gltf"]["url"],
                "binSha256": sha256_bytes(nc1_bin.read_bytes()),
                "license": "CC0-1.0",
                "attribution": "Poly Haven CC0 1.0 Public Domain (namaqualand_cliff_01)",
            },
            "pine_sapling_small": {
                "url": SOURCES["pine_sapling_small_gltf"]["url"],
                "binSha256": sha256_bytes(ps_bin.read_bytes()),
                "license": "CC0-1.0",
                "attribution": "Poly Haven CC0 1.0 Public Domain (pine_sapling_small)",
            },
            "shrub_02": {
                "url": SOURCES["shrub_02_gltf"]["url"],
                "binSha256": sha256_bytes(sh2_bin.read_bytes()),
                "license": "CC0-1.0",
                "attribution": "Poly Haven CC0 1.0 Public Domain (shrub_02)",
            },
            "shrub_03": {
                "url": SOURCES["shrub_03_gltf"]["url"],
                "binSha256": sha256_bytes(sh3_bin.read_bytes()),
                "license": "CC0-1.0",
                "attribution": "Poly Haven CC0 1.0 Public Domain (shrub_03)",
            },
        },
        "meshes": mesh_meta,
    }
    (ROOT / "aaa-meshes-manifest.json").write_text(json.dumps(manifest, indent=2) + "\n", encoding="utf-8", newline="\n")
    print(json.dumps({"bytes": len(packed), "sizeKB": round(len(packed) / 1024, 1), "meshes": mesh_meta}, indent=2))


if __name__ == "__main__":
    main()
