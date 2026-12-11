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
import urllib.parse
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


def fetch_polyhaven_pair(key: str, cache_dir: Path, stem: str) -> tuple[Path, Path]:
    gltf_url = SOURCES[key]["url"]
    gltf_path = fetch_cached(gltf_url, cache_dir, f"{stem}.gltf")
    bin_dest = cache_dir / f"{stem}.bin"
    if bin_dest.exists() and bin_dest.stat().st_size > 0:
        return gltf_path, bin_dest
    g = json.loads(gltf_path.read_text("utf-8"))
    rel_uri = g["buffers"][0]["uri"]
    resolved_bin_url = urllib.parse.urljoin(gltf_url, rel_uri)
    try:
        return gltf_path, fetch_cached(resolved_bin_url, cache_dir, f"{stem}.bin")
    except Exception:
        return gltf_path, fetch_cached(SOURCES[key]["bin_url"], cache_dir, f"{stem}.bin")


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
    sz = -cx * (0.925 / 0.980)

    nx, ny, nz = nrm[:, 0], nrm[:, 1], nrm[:, 2]
    snx = nz / 0.76
    sny = ny / 0.82
    snz = -nx / 0.944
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
    uv: np.ndarray | None = None,
    uv_res: float = 24.0,
) -> tuple[np.ndarray, np.ndarray, np.ndarray, np.ndarray, np.ndarray | None]:
    pmin = pos.min(axis=0)
    pmax = pos.max(axis=0)
    step = float(np.maximum(pmax - pmin, 1e-5).max()) / float(grid_res)
    qpos = np.floor((pos - pmin) / step).astype(np.int64)
    qnrm = np.round(nrm * normal_res).astype(np.int64) + 256
    key_cols = [qpos, qnrm, pal.astype(np.int64)[:, None]]
    if uv is not None:
        quv = np.round(uv * uv_res).astype(np.int64)
        key_cols.append(quv)
    keys = np.hstack(key_cols)
    _, inv = np.unique(keys, axis=0, return_inverse=True)
    n_clusters = int(inv.max()) + 1

    new_pos = np.zeros((n_clusters, 3), dtype=np.float64)
    acc_nrm = np.zeros((n_clusters, 3), dtype=np.float64)
    counts = np.bincount(inv, minlength=n_clusters).astype(np.float64)[:, None]
    for c in range(3):
        new_pos[:, c] = np.bincount(inv, weights=pos[:, c], minlength=n_clusters)
        acc_nrm[:, c] = np.bincount(inv, weights=nrm[:, c], minlength=n_clusters)
    new_pos /= np.maximum(counts, 1.0)
    new_uv = None
    if uv is not None:
        new_uv_f = np.zeros((n_clusters, 2), dtype=np.float64)
        for c in range(2):
            new_uv_f[:, c] = np.bincount(inv, weights=uv[:, c], minlength=n_clusters)
        new_uv = (new_uv_f / np.maximum(counts, 1.0)).astype(np.float32)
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
    if new_uv is not None:
        new_uv = new_uv[used].astype(np.float32)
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
    return new_pos, new_nrm, new_pal, tri.reshape(-1).astype(np.uint16), new_uv


def weld_cad_exact(
    pos: np.ndarray,
    nrm: np.ndarray,
    pal: np.ndarray,
    idx: np.ndarray,
    max_verts: int = 44000,
) -> tuple[np.ndarray, np.ndarray, np.ndarray, np.ndarray, None]:
    """Non-voxel sub-millimeter CAD seam weld preserving native door/hood shutlines & split hard-edge normals."""
    if len(pos) <= max_verts:
        return decimate_crease_aware(pos, nrm, pal, idx, grid_res=3200, normal_res=64.0)
    return decimate_crease_aware(pos, nrm, pal, idx, grid_res=240, normal_res=8.0)


def merge_parts(parts: list[tuple]) -> tuple[np.ndarray, np.ndarray, np.ndarray, np.ndarray, np.ndarray | None]:
    pos_l, nrm_l, pal_l, idx_l, uv_l = [], [], [], [], []
    has_uv = any(len(pt) >= 5 and pt[4] is not None for pt in parts)
    v_off = 0
    for pt in parts:
        p, n, pl, ix = pt[:4]
        uv = pt[4] if len(pt) >= 5 else None
        pos_l.append(p)
        nrm_l.append(n)
        pal_l.append(pl)
        idx_l.append(ix.astype(np.int64) + v_off)
        if has_uv:
            uv_l.append(uv.astype(np.float32) if uv is not None else np.zeros((len(p), 2), dtype=np.float32))
        v_off += len(p)
    return (
        np.vstack(pos_l).astype(np.float32),
        np.vstack(nrm_l).astype(np.float32),
        np.concatenate(pal_l).astype(np.uint8),
        np.concatenate(idx_l).astype(np.int64),
        np.vstack(uv_l).astype(np.float32) if has_uv else None,
    )


def loft_solid(rings: list[np.ndarray]) -> tuple[np.ndarray, np.ndarray]:
    """Closed, outward-wound solid lofted through equally sized rings (end caps fanned from each ring centroid)."""
    rings = [np.asarray(r, dtype=np.float64) for r in rings]
    m = len(rings[0])
    pos = np.vstack(rings)
    tris = []
    for s in range(len(rings) - 1):
        a, b = s * m, (s + 1) * m
        for k in range(m):
            kn = (k + 1) % m
            tris.append((a + k, b + k, b + kn))
            tris.append((a + k, b + kn, a + kn))
    c0, c1 = len(pos), len(pos) + 1
    pos = np.vstack([pos, rings[0].mean(axis=0), rings[-1].mean(axis=0)])
    last = (len(rings) - 1) * m
    for k in range(m):
        kn = (k + 1) % m
        tris.append((c0, k, kn))
        tris.append((c1, last + kn, last + k))
    t = np.array(tris, dtype=np.int64)
    vol = np.einsum("ij,ij->i", pos[t[:, 0]], np.cross(pos[t[:, 1]], pos[t[:, 2]])).sum() / 6.0
    if vol < 0.0:
        t = t[:, [0, 2, 1]]
    return pos, t


def crease_smooth(pos: np.ndarray, tris: np.ndarray, pal: int | np.ndarray, crease_deg: float = 40.0) -> tuple[np.ndarray, np.ndarray, np.ndarray, np.ndarray]:
    """Unroll to per-corner vertices; normals average only adjacent faces within `crease_deg` (crisp edges, smooth curvature)."""
    pos = np.asarray(pos, dtype=np.float64)
    tris = np.asarray(tris, dtype=np.int64).reshape((-1, 3))
    fn = np.cross(pos[tris[:, 1]] - pos[tris[:, 0]], pos[tris[:, 2]] - pos[tris[:, 0]])
    fu = fn / np.maximum(np.linalg.norm(fn, axis=1, keepdims=True), 1e-14)
    adj: dict[int, list[int]] = {}
    for t, tri in enumerate(tris):
        for v in tri:
            adj.setdefault(int(v), []).append(t)
    thr = np.cos(np.radians(crease_deg))
    out_p = np.zeros((len(tris) * 3, 3), dtype=np.float64)
    out_n = np.zeros_like(out_p)
    for t, tri in enumerate(tris):
        for c, v in enumerate(tri):
            fs = np.array(adj[int(v)])
            sel = fs[(fu[fs] @ fu[t]) > thr]
            n = fn[sel].sum(axis=0) if len(sel) else fn[t]
            out_p[t * 3 + c] = pos[v]
            out_n[t * 3 + c] = n / max(float(np.linalg.norm(n)), 1e-14)
    pal_arr = np.full(len(out_p), pal, dtype=np.uint8) if np.isscalar(pal) else np.repeat(np.asarray(pal, dtype=np.uint8), 3)
    return out_p.astype(np.float32), out_n.astype(np.float32), pal_arr, np.arange(len(out_p), dtype=np.int64)


def catmull_rom(pts: np.ndarray, per_seg: int) -> np.ndarray:
    p = np.vstack([2 * pts[0] - pts[1], pts, 2 * pts[-1] - pts[-2]])
    out = []
    for i in range(1, len(p) - 2):
        for j in range(per_seg):
            t = j / per_seg
            out.append(0.5 * ((2 * p[i]) + (-p[i - 1] + p[i + 1]) * t + (2 * p[i - 1] - 5 * p[i] + 4 * p[i + 1] - p[i + 2]) * t * t + (-p[i - 1] + 3 * p[i] - 3 * p[i + 1] + p[i + 2]) * t ** 3))
    out.append(pts[-1])
    return np.array(out)


def gt3_wing_profile(chord: float = 0.34, camber: float = 0.048, thick: float = 0.028, gurney: float = 0.018) -> np.ndarray:
    """24 (x_from_trailing_edge, y) points: deeply cambered inverted (downforce) airfoil with an upturned Gurney flap."""
    def cam(u):
        return -camber * 4.0 * u * (1.0 - u)

    def half_t(u):
        x = 1.0 - u
        yt = 5.0 * (0.2969 * np.sqrt(x) - 0.1260 * x - 0.3516 * x * x + 0.2843 * x ** 3 - 0.1036 * x ** 4)
        return 0.8 * thick * yt / 0.4985

    pts = [(0.0, gurney), (0.006 * chord, gurney)]
    for j in range(11):
        u = 0.03 + 0.97 * 0.5 * (1.0 - np.cos(np.pi * j / 10.0))
        pts.append((u * chord, float(cam(u) + half_t(u))))
    for j in range(1, 12):
        u = 0.5 * (1.0 + np.cos(np.pi * j / 11.0))
        pts.append((u * chord, float(cam(u) - 0.62 * half_t(u))))
    return np.array(pts, dtype=np.float64)


def build_swan_neck_gt3_wing() -> list[tuple[np.ndarray, np.ndarray, np.ndarray, np.ndarray]]:
    """Cambered 24-point x 17-station carbon mainplane + swept endplates + thick overhead swan-neck pylons."""
    parts: list[tuple[np.ndarray, np.ndarray, np.ndarray, np.ndarray]] = []
    aoa = 0.14
    ca, sa = np.cos(aoa), np.sin(aoa)
    prof = gt3_wing_profile()
    z_stations = np.linspace(-0.86, 0.86, 17)
    hook_x, hook_y = -1.50, 1.155

    def wing_rings(y_base: float) -> list[np.ndarray]:
        rings = []
        for zi in z_stations:
            t = (abs(float(zi)) / 0.86) ** 2
            x_te = -1.640 + 0.030 * t
            yb = y_base + 0.012 * t
            wx = x_te + prof[:, 0] * ca - prof[:, 1] * sa
            wy = yb - prof[:, 0] * sa + prof[:, 1] * ca
            rings.append(np.column_stack([wx, wy, np.full(len(prof), zi)]))
        return rings

    # Land the pylon hook exactly on the mainplane upper surface: shift the wing so top surface at x=hook_x is hook_y.
    probe = wing_rings(1.18)[len(z_stations) // 2 + 4]
    up = probe[2:13]
    order = np.argsort(up[:, 0])
    y_top = float(np.interp(hook_x, up[order, 0], up[order, 1]))
    y_base = 1.18 + (hook_y - y_top)

    wp, wt = loft_solid(wing_rings(y_base))
    parts.append(crease_smooth(wp, wt, 6, 38.0))

    # Swept sculpted carbon endplates (x -1.24..-1.70, y 0.95..1.28, 18 mm thick) hugging the wing tips.
    poly = np.array([[-1.285, 0.975], [-1.690, 0.985], [-1.705, 1.285], [-1.335, 1.270], [-1.240, 1.130]], dtype=np.float64)
    for side in (-1.0, 1.0):
        z_in, z_out = (0.86, 0.878) if side > 0 else (-0.878, -0.86)
        r0 = np.column_stack([poly, np.full(len(poly), z_in)])
        r1 = np.column_stack([poly, np.full(len(poly), z_out)])
        ep, et = loft_solid([r0, r1])
        parts.append(crease_smooth(ep, et, 6, 30.0))

    # Thick gooseneck pylons: rise from the rear deck, arch over the leading edge to y=1.295, hook down onto the plane.
    ctrl = np.array(
        [[-1.080, 0.790], [-1.120, 0.930], [-1.190, 1.080], [-1.270, 1.205], [-1.335, 1.280],
         [-1.410, 1.295], [-1.470, 1.255], [-1.505, 1.195], [hook_x - 0.008, hook_y - 0.006]],
        dtype=np.float64,
    )
    curve = catmull_rom(ctrl, 7)
    tang = np.gradient(curve, axis=0)
    tang /= np.maximum(np.linalg.norm(tang, axis=1, keepdims=True), 1e-9)
    half_t = 0.024
    ring_ang = np.linspace(0.0, 2.0 * np.pi, 10, endpoint=False)
    for side in (-1.0, 1.0):
        zc = side * 0.34
        rings = []
        for i, (cx, cy) in enumerate(curve):
            f = i / (len(curve) - 1)
            chord = 0.095 + (0.068 - 0.095) * f
            nrm2 = np.array([-tang[i, 1], tang[i, 0]])
            ring = []
            for a in ring_ang:
                fa = np.cos(a) * 0.5 * chord
                lat = np.sin(a) * half_t * (1.0 - 0.30 * max(0.0, -np.cos(a)))
                ring.append([cx + nrm2[0] * fa, cy + nrm2[1] * fa, zc + lat])
            rings.append(ring)
        pp, pt = loft_solid(rings)
        pal = np.where(pp[pt][:, :, 1].mean(axis=1) > 1.04, 8, 6).astype(np.uint8)
        parts.append(crease_smooth(pp, pt, pal, 55.0))
    return parts


def build_gt3_tire(half_w: float, radius: float = 0.378, n_around: int = 96) -> tuple[np.ndarray, np.ndarray, np.ndarray, np.ndarray]:
    """Procedural revolved low-profile slick: round shoulders and sidewalls, no polygonal source facets (hub at origin, axle = z)."""
    side = np.array(
        [(0.286, 0.80), (0.296, 0.90), (0.312, 0.965), (0.334, 0.995), (0.354, 0.975), (0.369, 0.915), (0.376, 0.80), (radius - 0.0006, 0.62), (radius, 0.36), (radius + 0.0007, 0.12)],
        dtype=np.float64,
    )
    prof = np.vstack([side * [1.0, -1.0], [radius + 0.0007, 0.0], side[::-1] * [1.0, 1.0]])
    prof = prof[np.r_[True, np.any(np.abs(np.diff(prof, axis=0)) > 1e-9, axis=1)]]
    pts = np.column_stack([prof[:, 0], prof[:, 1] * half_w])
    d = np.gradient(pts, axis=0)
    prof_n = np.column_stack([d[:, 1], -d[:, 0]])
    prof_n /= np.maximum(np.linalg.norm(prof_n, axis=1, keepdims=True), 1e-12)
    m = len(pts)
    phi = np.linspace(0.0, 2.0 * np.pi, n_around, endpoint=False)
    pos = np.zeros((m * n_around, 3))
    nrm = np.zeros_like(pos)
    for i in range(m):
        sl = slice(i * n_around, (i + 1) * n_around)
        pos[sl, 0] = pts[i, 0] * np.cos(phi)
        pos[sl, 1] = pts[i, 0] * np.sin(phi)
        pos[sl, 2] = pts[i, 1]
        nrm[sl, 0] = prof_n[i, 0] * np.cos(phi)
        nrm[sl, 1] = prof_n[i, 0] * np.sin(phi)
        nrm[sl, 2] = prof_n[i, 1]
    tris = []
    for i in range(m - 1):
        for j in range(n_around):
            jn = (j + 1) % n_around
            a, b, c, e = i * n_around + j, i * n_around + jn, (i + 1) * n_around + j, (i + 1) * n_around + jn
            tris.append((a, c, e))
            tris.append((a, e, b))
    t = np.array(tris, dtype=np.int64)
    fn = np.cross(pos[t[:, 1]] - pos[t[:, 0]], pos[t[:, 2]] - pos[t[:, 0]])
    # winding must agree with the analytic outward profile normal on the tread
    tread = np.abs(pos[t[:, 0], 2]) < 0.05
    if float(np.einsum("ij,ij->i", fn[tread], nrm[t[tread, 0]]).sum()) < 0.0:
        t = t[:, [0, 2, 1]]
    return pos.astype(np.float32), nrm.astype(np.float32), np.full(len(pos), 12, dtype=np.uint8), t.reshape(-1)

def build_wheel_arch_shells(arch_r: float = 0.40) -> list[tuple[np.ndarray, np.ndarray, np.ndarray, np.ndarray]]:
    """Opaque dark (pal 7) wheel-arch housings: cylindrical upper shell + inner bulkhead, double sided, no see-through gaps."""
    parts = []
    ang = np.radians(np.linspace(-14.0, 194.0, 27))
    for xc, yc in ((1.06, 0.37), (-1.02, 0.38)):
        for side in (-1.0, 1.0):
            z_in, z_out = side * 0.50, side * 1.00
            rings = []
            for z in (z_in, z_out):
                rings.append(np.column_stack([xc + arch_r * np.cos(ang), yc + arch_r * np.sin(ang), np.full(len(ang), z)]))
            n_a = len(ang)
            pos = np.vstack(rings + [np.array([[xc, yc, z_in]])])
            tris = []
            for k in range(n_a - 1):
                tris.append((k, n_a + k, n_a + k + 1))
                tris.append((k, n_a + k + 1, k + 1))
                tris.append((2 * n_a, k + 1, k))  # inner bulkhead fan
            t = np.array(tris, dtype=np.int64)
            both = np.vstack([t, t[:, [0, 2, 1]]])
            p, n, pl, ix = crease_smooth(pos, both, 7, 20.0)
            parts.append((p, n, pl, ix))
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

    paint_parts, glass_parts, carbon_parts, lamp_parts = [], [], [], []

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
                lamp_parts.append((sp, sn, np.full(len(sp), 2, dtype=np.uint8), sidx))
            elif mat_name == "Brakelight":
                lamp_parts.append((sp, sn, np.full(len(sp), 3, dtype=np.uint8), sidx))
            elif mat_name == "Signallight":
                lamp_parts.append((sp, sn, np.full(len(sp), 4, dtype=np.uint8), sidx))
            elif nname in keep_interior:
                carbon_parts.append((sp, sn, np.full(len(sp), 7, dtype=np.uint8), sidx))
            else:
                carbon_parts.append((sp, sn, np.full(len(sp), 6, dtype=np.uint8), sidx))

    # Stationary gold Brembo calipers (`Wheel*BrakePad`: nodes 82, 87, 92, 97): re-centre laterally inside the rim barrel (|z| = 0.785 m hub plane)
    for cal_ni in (82, 87, 92, 97):
        cal_prims = [transform_prim(cal_ni, prim) for prim in gltf["meshes"][gltf["nodes"][cal_ni]["mesh"]]["primitives"]]
        z_all = np.concatenate([sp[:, 2] for sp, _, _ in cal_prims])
        z_mid = 0.5 * float(z_all.min() + z_all.max())
        dz = np.sign(z_mid) * 0.755 - z_mid
        for sp, sn, sidx in cal_prims:
            sp = sp.copy()
            sp[:, 2] += dz
            carbon_parts.append((sp, sn, np.full(len(sp), 11, dtype=np.uint8), sidx))

    carbon_parts.extend(build_swan_neck_gt3_wing())
    carbon_parts.extend(build_wheel_arch_shells())

    # Extract left forged alloy rim (`car_wheel_l`), ventilated brake rotor (`car_rotor_l`) & matte vulcanized tire (`car_tire_l`); right side mirrored at runtime!
    rim_parts, rotor_parts, tire_parts = [], [], []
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
            w_scale = 0.56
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
            elif pal_id == 10:
                rotor_parts.append(part)
            else:
                rim_parts.append(part)

    # Source tyre is a ~200-vertex octagonal hull: replace with a smooth revolved GT3 slick matched to the scaled rim width.
    tire_parts = [build_gt3_tire(0.5 * (1.271 - 0.68) * w_scale)]

    mp_paint = merge_parts(paint_parts)
    mp_glass = merge_parts(glass_parts)
    mp_lamps = merge_parts(lamp_parts)
    mp_carbon = merge_parts(carbon_parts)
    mp_rim = merge_parts(rim_parts)
    mp_rotor = merge_parts(rotor_parts)
    mp_tire = merge_parts(tire_parts)

    return {
        # Wave AAA-4 compliant CAD seam weld + 16-bit octahedral normals (zero 8-bit reflection staircase!)
        "car_paint": weld_cad_exact(*mp_paint[:4], max_verts=32000),
        "car_glass": weld_cad_exact(*mp_glass[:4], max_verts=16000),
        "car_lamps": weld_cad_exact(*mp_lamps[:4], max_verts=16000),
        "car_carbon": decimate_crease_aware(*mp_carbon[:4], grid_res=160, normal_res=4.0),
        "car_wheel_l": decimate_crease_aware(*mp_rim[:4], grid_res=96, normal_res=4.5),
        "car_rotor_l": decimate_crease_aware(*mp_rotor[:4], grid_res=64, normal_res=4.0),
        "car_tire_l": decimate_crease_aware(*mp_tire[:4], grid_res=64, normal_res=3.2),
    }


def read_uv0(gltf: dict, bbuf: bytes, prim: dict, vcnt: int) -> np.ndarray | None:
    if "TEXCOORD_0" not in prim["attributes"]:
        return None
    uv = read_acc(gltf, bbuf, prim["attributes"]["TEXCOORD_0"]).astype(np.float32)
    if len(uv) != vcnt:
        return None
    return uv


def extract_polyhaven_rock(gltf_path: Path, bin_path: Path, grid_res: int, atlas_band: str | None = None) -> tuple[np.ndarray, np.ndarray, np.ndarray, np.ndarray, np.ndarray | None]:
    gltf = json.loads(gltf_path.read_text("utf-8"))
    bbuf = bin_path.read_bytes()
    prim = gltf["meshes"][0]["primitives"][0]
    pos = read_acc(gltf, bbuf, prim["attributes"]["POSITION"]).astype(np.float32)
    nrm = read_acc(gltf, bbuf, prim["attributes"]["NORMAL"]).astype(np.float32)
    uv = read_uv0(gltf, bbuf, prim, len(pos))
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
    dec = decimate_crease_aware(npos, nrm, pal, idx, grid_res=grid_res, normal_res=1.5, uv=uv, uv_res=14.0 if atlas_band else 10.0)
    if atlas_band in ("top", "bottom") and len(dec) >= 5 and dec[4] is not None:
        ouv = dec[4]
        u_m = 0.008 + np.clip(ouv[:, 0], 0.0, 1.0) * 0.984
        v_base = 0.508 if atlas_band == "top" else 0.008
        v_m = v_base + np.clip(1.0 - ouv[:, 1], 0.0, 1.0) * 0.484
        return dec[0], dec[1], dec[2], dec[3], np.column_stack([u_m, v_m]).astype(np.float32)
    return dec


def subsample_intact_cards(pos: np.ndarray, nrm: np.ndarray, uv: np.ndarray, idx: np.ndarray, target_tris: int) -> tuple[np.ndarray, np.ndarray, np.ndarray, np.ndarray]:
    """Subsample whole connected botanical twig/leaf cards so UV alpha cards are never sliced or welded across seams."""
    tris = idx.reshape((-1, 3))
    nt = len(tris)
    if nt <= target_tris:
        return pos, nrm, uv, idx
    nv = len(pos)
    parent = np.arange(nv, dtype=np.int64)

    def find_all(x: np.ndarray) -> np.ndarray:
        while True:
            px = parent[x]
            ppx = parent[px]
            if np.array_equal(px, ppx):
                return px
            parent[x] = ppx
            x = ppx

    for c0, c1 in ((0, 1), (1, 2), (0, 2)):
        ra = find_all(tris[:, c0])
        rb = find_all(tris[:, c1])
        lo = np.minimum(ra, rb)
        hi = np.maximum(ra, rb)
        parent[hi] = np.minimum(parent[hi], lo)
    roots = find_all(np.arange(nv, dtype=np.int64))
    tri_comp = roots[tris[:, 0]]
    uniq_c = np.unique(tri_comp)
    step = max(1, int(round(nt / max(target_tris, 1))))
    keep_c = uniq_c[::step]
    mask = np.isin(tri_comp, keep_c)
    sel_tris = tris[mask].reshape(-1)
    used = np.unique(sel_tris)
    remap = np.full(nv, -1, dtype=np.int64)
    remap[used] = np.arange(len(used), dtype=np.int64)
    return pos[used], nrm[used], uv[used], remap[sel_tris]


def build_nano_banana_bough_fan(center: tuple[float, float, float], radius: float, height: float, yaw: float, tilt: float) -> tuple[np.ndarray, np.ndarray, np.ndarray, np.ndarray, np.ndarray]:
    """Curved 3D crossed botanical bough fan cards mapped to Q3 (`nb-pine-bough.webp` RGBA cutout)."""
    cx, cy, cz = center
    pos_l, nrm_l, uv_l, idx_l = [], [], [], []
    # 5 intersecting curved bough fans at golden-angle azimuths for lush 360-degree needle silhouette
    for k in range(5):
        ang = yaw + k * 1.256637 + (k % 2) * 0.18
        ca, sa = np.cos(ang), np.sin(ang)
        pitch = tilt + (0.26 if k % 2 == 0 else 0.42)
        cp, sp = np.cos(pitch), np.sin(pitch)
        base = len(pos_l)
        # 3x2 curved card grid (4 tris per bough fan) so light wraps smoothly across the needle cluster
        u_Steps = [(-1.0, 0.516), (0.0, 0.750), (1.0, 0.984)]
        v_Steps = [(0.0, 0.016), (0.55, 0.255), (1.0, 0.484)]
        for vi, (vf, tv) in enumerate(v_Steps):
            for ui, (uf, tu) in enumerate(u_Steps):
                lx = uf * radius * (0.45 + 0.55 * vf)
                ly = vf * height
                lz = -0.14 * radius * (uf * uf) + 0.10 * height * (vf * vf)
                # Tilt outward from branch stem and rotate around Y
                ty = ly * cp - lz * sp
                tz = ly * sp + lz * cp
                wx = cx + lx * ca - tz * sa
                wy = cy + ty
                wz = cz + lx * sa + tz * ca
                # Smooth outward dome normal for rich canopy shading
                nx = (lx * 0.45) * ca - (tz + 0.35) * sa
                ny = 0.68 + 0.32 * vf
                nz = (lx * 0.45) * sa + (tz + 0.35) * ca
                nl = max(1e-5, float(np.hypot(np.hypot(nx, ny), nz)))
                pos_l.append([wx, wy, wz])
                nrm_l.append([nx / nl, ny / nl, nz / nl])
                uv_l.append([tu, tv])
        for r in range(2):
            for c in range(2):
                i0 = base + r * 3 + c
                i1 = i0 + 1
                i2 = i0 + 3
                i3 = i2 + 1
                idx_l.extend([i0, i1, i3, i0, i3, i2])
    pos_a = np.array(pos_l, dtype=np.float32)
    nrm_a = np.array(nrm_l, dtype=np.float32)
    uv_a = np.array(uv_l, dtype=np.float32)
    rel_y = (pos_a[:, 1] - pos_a[:, 1].min()) / max(1e-4, float(pos_a[:, 1].max() - pos_a[:, 1].min()))
    pal_a = np.where(rel_y > 0.55, 16, 17).astype(np.uint8)
    return pos_a, nrm_a, pal_a, np.array(idx_l, dtype=np.int64), uv_a


def extract_polyhaven_pine_tree(gltf_path: Path, bin_path: Path) -> tuple[np.ndarray, np.ndarray, np.ndarray, np.ndarray, np.ndarray | None]:
    """Compile Poly Haven CC0 `pine_sapling_small` + Nano Banana RGBA bough fans with 100% intact botanical UV cards."""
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
            uv = read_uv0(gltf, bbuf, pr, len(pos))
            if uv is None:
                uv = np.zeros((len(pos), 2), dtype=np.float32)
            idx = read_acc(gltf, bbuf, pr["indices"]).astype(np.int64)
            lx = ((pos[:, 0] - cx) / h) * s_xz
            ly = ((pos[:, 1] - pmin[1]) / h) * s_y
            lz = ((pos[:, 2] - cz) / h) * s_xz
            rx = lx * ca - lz * sa + ox
            ry = ly + oy
            rz = lx * sa + lz * ca + oz
            rnx = nrm[:, 0] * ca - nrm[:, 2] * sa
            rnz = nrm[:, 0] * sa + nrm[:, 2] * ca
            wpos = np.column_stack([rx, ry, rz]).astype(np.float32)
            wnrm = np.column_stack([rnx, nrm[:, 1], rnz]).astype(np.float32)
            if "bark" in mat_name:
                # Map bark UVs cleanly into Q0 (top-left of foliage-albedo.webp: u in [0.012, 0.488], v in [0.512, 0.988])
                bu = 0.012 + np.mod(uv[:, 0], 1.0) * 0.476
                bv = 0.512 + (1.0 - np.mod(uv[:, 1], 1.0)) * 0.476
                pal = np.full(len(wpos), 19, dtype=np.uint8)
                parts.append((wpos, wnrm, pal, idx, np.column_stack([bu, bv]).astype(np.float32)))
            else:
                sp, sn, suv, sidx = subsample_intact_cards(wpos, wnrm, uv, idx, target_tris=820)
                tu = 0.512 + np.clip(suv[:, 0], 0.0, 1.0) * 0.476
                tv = 0.512 + (1.0 - np.clip(suv[:, 1], 0.0, 1.0)) * 0.476
                rel_y = (sp[:, 1] - sp[:, 1].min()) / max(1e-4, float(sp[:, 1].max() - sp[:, 1].min()))
                pal = np.where((rel_y > 0.58) & (sn[:, 1] > 0.10), 16, np.where(rel_y > 0.25, 17, 18)).astype(np.uint8)
                parts.append((sp, sn, pal, sidx, np.column_stack([tu, tv]).astype(np.float32)))
    # Layer 11 wind-swept Japanese coastal black pine bough fans (Q3: Gemini 3 Nano Banana native RGBA needle clusters)
    crown_pads = [
        ((0.0, 2.15, 0.0), 0.96, 0.92, 0.2, 0.18),
        ((-0.62, 2.38, 0.28), 0.92, 0.88, 1.3, 0.24),
        ((0.58, 2.52, -0.26), 0.92, 0.88, 2.5, 0.22),
        ((-0.36, 2.96, -0.38), 0.88, 0.84, 3.7, 0.20),
        ((0.44, 3.12, 0.34), 0.86, 0.82, 4.9, 0.20),
        ((-0.52, 3.45, 0.16), 0.82, 0.78, 0.8, 0.16),
        ((0.36, 3.62, -0.22), 0.80, 0.76, 2.1, 0.16),
        ((0.0, 3.88, 0.05), 0.78, 0.74, 3.4, 0.12),
        ((-0.22, 4.18, -0.10), 0.68, 0.66, 4.6, 0.10),
        ((0.18, 4.32, 0.08), 0.64, 0.62, 5.8, 0.08),
    ]
    for center, rad, hgt, cyaw, ctilt in crown_pads:
        parts.append(build_nano_banana_bough_fan(center, rad, hgt, cyaw, ctilt))
    return merge_parts(parts)


def extract_polyhaven_shrub(gltf_path: Path, bin_path: Path, target_h: float = 0.68, target_tris: int = 4200) -> tuple[np.ndarray, np.ndarray, np.ndarray, np.ndarray, np.ndarray | None]:
    """Compile Poly Haven CC0 botanical shrubs mapped to Q2 (`foliage-albedo.webp` bottom-left RGBA cutout) with zero UV welding."""
    gltf = json.loads(gltf_path.read_text("utf-8"))
    bbuf = bin_path.read_bytes()
    parts = []
    offsets = [(0.0, 0.0, 0.0, 0.0), (-0.22, -0.02, 0.15, 1.6), (0.20, -0.02, -0.14, 3.3)]
    use_meshes = gltf["meshes"][:2] if target_tris < 3000 else gltf["meshes"][:3]
    per_mesh_tris = max(600, target_tris // max(1, len(use_meshes)))
    for mi, m in enumerate(use_meshes):
        prim = m["primitives"][0]
        pos = read_acc(gltf, bbuf, prim["attributes"]["POSITION"]).astype(np.float32)
        nrm = read_acc(gltf, bbuf, prim["attributes"]["NORMAL"]).astype(np.float32)
        uv = read_uv0(gltf, bbuf, prim, len(pos))
        if uv is None:
            uv = np.zeros((len(pos), 2), dtype=np.float32)
        idx = read_acc(gltf, bbuf, prim["indices"]).astype(np.int64)
        sp, sn, suv, sidx = subsample_intact_cards(pos, nrm, uv, idx, target_tris=per_mesh_tris)
        pmin, pmax = sp.min(axis=0), sp.max(axis=0)
        h = max(1e-4, float(pmax[1] - pmin[1]))
        sc = target_h / h
        sp = (sp - np.array([0.5 * (pmin[0] + pmax[0]), pmin[1], 0.5 * (pmin[2] + pmax[2])], dtype=np.float32)) * sc
        ox, oy, oz, yaw = offsets[mi % len(offsets)]
        ca, sa = np.cos(yaw), np.sin(yaw)
        rx = sp[:, 0] * ca - sp[:, 2] * sa + ox
        ry = sp[:, 1] + oy
        rz = sp[:, 0] * sa + sp[:, 2] * ca + oz
        rnx = sn[:, 0] * ca - sn[:, 2] * sa
        rnz = sn[:, 0] * sa + sn[:, 2] * ca
        rel_y = (ry - ry.min()) / max(1e-4, float(ry.max() - ry.min()))
        pal = np.where(rel_y > 0.62, 16, np.where(rel_y > 0.28, 17, 18)).astype(np.uint8)
        qu = 0.012 + np.clip(suv[:, 0], 0.0, 1.0) * 0.476
        qv = 0.012 + (1.0 - np.clip(suv[:, 1], 0.0, 1.0)) * 0.476
        parts.append((np.column_stack([rx, ry, rz]).astype(np.float32), np.column_stack([rnx, sn[:, 1], rnz]).astype(np.float32), pal, sidx, np.column_stack([qu, qv]).astype(np.float32)))
    return merge_parts(parts)


def oct_encode_normals(nrm: np.ndarray) -> np.ndarray:
    """16-bit octahedral unit-normal encoding (`int16[vcnt, 2]`, <0.002 deg error, eliminates 8-bit Clearcoat reflection staircase)."""
    l1 = np.maximum(np.abs(nrm[:, 0]) + np.abs(nrm[:, 1]) + np.abs(nrm[:, 2]), 1e-8)
    ox = nrm[:, 0] / l1
    oy = nrm[:, 1] / l1
    neg = nrm[:, 2] < 0.0
    if np.any(neg):
        tx = (1.0 - np.abs(oy[neg])) * np.where(ox[neg] >= 0.0, 1.0, -1.0)
        ty = (1.0 - np.abs(ox[neg])) * np.where(oy[neg] >= 0.0, 1.0, -1.0)
        ox[neg], oy[neg] = tx, ty
    q = np.clip(np.round(np.column_stack([ox, oy]) * 32767.0), -32767, 32767).astype("<i2")
    return q


def pack_aaam_binary(meshes: dict[str, tuple]) -> tuple[bytes, dict]:
    buf = bytearray()
    # AAAM v2: 16-bit quantized positions + 16-bit octahedral normals + uint8 palette + optional 16-bit native TEXCOORD_0 UVs
    buf.extend(struct.pack("<4sHHHH", b"AAAM", 2, len(meshes), len(PALETTE), 0))
    for hex_c, gloss in PALETTE:
        r, g, b = hex_to_rgb_u8(hex_c)
        buf.extend(struct.pack("<BBBB", r, g, b, int(round(np.clip(gloss, 0.0, 1.0) * 255.0))))

    meta = {}
    for name, entry in meshes.items():
        pos, nrm, pal, idx = entry[:4]
        uv = entry[4] if len(entry) >= 5 else None
        has_uv = uv is not None and len(uv) == len(pos)
        flags = 1 if has_uv else 0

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
        buf.extend(struct.pack("<HHHH", vcnt, tcnt, flags, 0))

        qpos = np.clip(np.round(((pos - pmin) / span) * 65535.0), 0, 65535).astype("<u2")
        buf.extend(qpos.tobytes())

        qoct = oct_encode_normals(nrm)
        buf.extend(qoct.tobytes())

        buf.extend(pal.astype(np.uint8).tobytes())
        while len(buf) % 4 != 0:
            buf.append(0)

        if has_uv:
            umin = uv.min(axis=0).astype(np.float32)
            umax = uv.max(axis=0).astype(np.float32)
            uspan = np.maximum(umax - umin, 1e-6).astype(np.float32)
            buf.extend(struct.pack("<4f", float(umin[0]), float(umin[1]), float(uspan[0]), float(uspan[1])))
            quv = np.clip(np.round(((uv - umin) / uspan) * 65535.0), 0, 65535).astype("<u2")
            buf.extend(quv.tobytes())
            while len(buf) % 4 != 0:
                buf.append(0)

        buf.extend(idx.astype("<u2").tobytes())
        while len(buf) % 4 != 0:
            buf.append(0)

        meta[name] = {
            "verts": int(vcnt),
            "tris": int(tcnt),
            "hasNativeUv": bool(has_uv),
            "normalBits": 16,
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
    r09_gltf, r09_bin = fetch_polyhaven_pair("rock_09_gltf", cache_dir, "rock_09")
    rf1_gltf, rf1_bin = fetch_polyhaven_pair("rock_face_01_gltf", cache_dir, "rock_face_01")
    sh3_gltf, sh3_bin = fetch_polyhaven_pair("shrub_03_gltf", cache_dir, "shrub_03")
    sh2_gltf, sh2_bin = fetch_polyhaven_pair("shrub_02_gltf", cache_dir, "shrub_02")
    ps_gltf, ps_bin = fetch_polyhaven_pair("pine_sapling_small_gltf", cache_dir, "pine_sapling_small")
    cc1_gltf, cc1_bin = fetch_polyhaven_pair("coastal_cliff_01_gltf", cache_dir, "coastal_cliff_01")
    nc1_gltf, nc1_bin = fetch_polyhaven_pair("namaqualand_cliff_01_gltf", cache_dir, "namaqualand_cliff_01")

    car_gltf, car_bin = load_glb(car_glb)
    meshes = extract_car_meshes(car_gltf, car_bin)
    meshes["rock_09"] = extract_polyhaven_rock(r09_gltf, r09_bin, grid_res=24)
    meshes["rock_face_01"] = extract_polyhaven_rock(rf1_gltf, rf1_bin, grid_res=26)
    meshes["coastal_cliff_01"] = extract_polyhaven_rock(cc1_gltf, cc1_bin, grid_res=18, atlas_band="top")
    meshes["rock_cliff_02"] = extract_polyhaven_rock(nc1_gltf, nc1_bin, grid_res=20, atlas_band="bottom")
    meshes["pine_tree_cc0"] = extract_polyhaven_pine_tree(ps_gltf, ps_bin)
    meshes["shrub_02"] = extract_polyhaven_shrub(sh2_gltf, sh2_bin, target_h=0.92, target_tris=4200)
    meshes["shrub_03"] = extract_polyhaven_shrub(sh3_gltf, sh3_bin, target_h=0.62, target_tris=2100)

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
