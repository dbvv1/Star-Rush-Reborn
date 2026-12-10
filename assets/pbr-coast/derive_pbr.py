#!/usr/bin/env python3
"""Deterministic PBR & 32-bit Radiance .hdr compiler from Gemini 3 Nano Banana sources.

Aligned with `a1dbv/domains/game-dev/assets/nano-banana-3a-pipeline.md`:
- Periodic toroidal C1 upsampling (zero boundary seam discontinuity, zero blocky grid lattice).
- Linear-light Rec.709 Delighting (`Y in [y_min, y_max]`, strict R:G:B chromaticity preservation).
- Smooth multi-scale crushed-aggregate / strata micro-detail -> OpenGL (+Y) Normal + ORM (`VP8L` lossless).
- 360 Equirectangular Golden-Hour Pacific Skybox (`2048x1024` sRGB WebP with coherent ocean horizon & sun path)
  + `512x256` 32-bit Radiance Adaptive RLE `.hdr` (`peak >= 18.0`, lower-hemisphere `P10 < 0.20`, pole `std = 0`).
"""
from __future__ import annotations

import hashlib
import json
import math
from pathlib import Path
import numpy as np
from PIL import Image

ROOT = Path(__file__).resolve().parent


def sha256_bytes(data: bytes) -> str:
    return hashlib.sha256(data).hexdigest()


def srgb_to_linear(arr_u8: np.ndarray) -> np.ndarray:
    x = arr_u8.astype(np.float32) / 255.0
    return np.where(x <= 0.04045, x / 12.92, ((x + 0.055) / 1.055) ** 2.4).astype(np.float32)


def linear_to_srgb_u8(lin: np.ndarray) -> np.ndarray:
    x = np.clip(lin, 0.0, 1.0)
    s = np.where(x <= 0.0031308, x * 12.92, 1.055 * (np.maximum(x, 1e-12) ** (1.0 / 2.4)) - 0.055)
    return np.clip(np.round(s * 255.0), 0, 255).astype(np.uint8)


def periodic_upsample(im: Image.Image, target_w: int, target_h: int, wrap_y: bool = True) -> np.ndarray:
    arr = np.asarray(im.convert("RGB"), dtype=np.uint8)
    sh, sw, _ = arr.shape
    pad_x = max(8, sw // 4)
    tiled_x = np.concatenate([arr[:, -pad_x:, :], arr, arr[:, :pad_x, :]], axis=1)
    if wrap_y:
        pad_y = max(8, sh // 4)
        tiled = np.concatenate([tiled_x[-pad_y:, :, :], tiled_x, tiled_x[:pad_y, :, :]], axis=0)
        scale_x = target_w / sw
        scale_y = target_h / sh
        full_w = int(round(tiled.shape[1] * scale_x))
        full_h = int(round(tiled.shape[0] * scale_y))
        up = np.asarray(Image.fromarray(tiled).resize((full_w, full_h), Image.Resampling.BICUBIC))
        ox = int(round(pad_x * scale_x))
        oy = int(round(pad_y * scale_y))
        res = up[oy : oy + target_h, ox : ox + target_w, :].astype(np.float32)
        b = max(16, min(target_w, target_h) // 16)
        for i in range(b):
            a = 0.25 * (1.0 + math.cos(math.pi * i / b))
            lx, rx = res[:, i, :].copy(), res[:, target_w - 1 - i, :].copy()
            res[:, i, :] = (1.0 - a) * lx + a * rx
            res[:, target_w - 1 - i, :] = (1.0 - a) * rx + a * lx
        for i in range(b):
            a = 0.25 * (1.0 + math.cos(math.pi * i / b))
            ty, by = res[i, :, :].copy(), res[target_h - 1 - i, :].copy()
            res[i, :, :] = (1.0 - a) * ty + a * by
            res[target_h - 1 - i, :] = (1.0 - a) * by + a * ty
        return np.clip(np.round(res), 0, 255).astype(np.uint8)
    scale_x = target_w / sw
    full_w = int(round(tiled_x.shape[1] * scale_x))
    up = np.asarray(Image.fromarray(tiled_x).resize((full_w, target_h), Image.Resampling.BICUBIC))
    ox = int(round(pad_x * scale_x))
    return up[:, ox : ox + target_w, :]


def periodic_box_blur(field: np.ndarray, rad: int, passes: int = 2) -> np.ndarray:
    if rad <= 0:
        return field.copy()
    out = field.astype(np.float32)
    win = 2 * rad + 1
    for _ in range(passes):
        tx = np.concatenate([out[:, -rad:], out, out[:, :rad]], axis=1)
        csx = np.pad(np.cumsum(tx, axis=1), ((0, 0), (1, 0)))
        out = (csx[:, win:] - csx[:, :-win]) / float(win)
        ty = np.concatenate([out[-rad:, :], out, out[:rad, :]], axis=0)
        csy = np.pad(np.cumsum(ty, axis=0), ((1, 0), (0, 0)))
        out = (csy[win:, :] - csy[:-win, :]) / float(win)
    return out


def periodic_smooth_grid_noise(h: int, w: int, cells_y: int, cells_x: int, rng: np.random.Generator) -> np.ndarray:
    """Continuous C1 periodic value noise via bicubic upsampling of a wrapped random lattice (ZERO staircase blocks)."""
    grid = rng.standard_normal((cells_y, cells_x)).astype(np.float32)
    pad_y, pad_x = max(2, cells_y // 4), max(2, cells_x // 4)
    tiled_x = np.concatenate([grid[:, -pad_x:], grid, grid[:, :pad_x]], axis=1)
    tiled = np.concatenate([tiled_x[-pad_y:, :], tiled_x, tiled_x[:pad_y, :]], axis=0)
    sx, sy = w / cells_x, h / cells_y
    fw, fh = int(round(tiled.shape[1] * sx)), int(round(tiled.shape[0] * sy))
    im_f = Image.fromarray(tiled, mode="F").resize((fw, fh), Image.Resampling.BICUBIC)
    ox, oy = int(round(pad_x * sx)), int(round(pad_y * sy))
    out = np.asarray(im_f, dtype=np.float32)[oy : oy + h, ox : ox + w]
    return (out - float(out.mean())) / max(1e-5, float(out.std()))


def periodic_micro_detail(h: int, w: int, seed: int, kind: str) -> np.ndarray:
    """Physically structured periodic micro-detail without low-frequency sinusoidal water ripples."""
    rng = np.random.default_rng(seed)
    if kind == "asphalt":
        # Fine sub-centimeter crushed basalt aggregate chips (high frequency only, zero broad ripples!)
        n_med = periodic_smooth_grid_noise(h, w, 96, 96, rng)
        n_fine = periodic_smooth_grid_noise(h, w, 192, 192, rng)
        n_micro = periodic_box_blur(rng.standard_normal((h, w)).astype(np.float32), rad=1, passes=1)
        n_micro /= max(1e-5, float(n_micro.std()))
        chips = np.maximum(-0.8, n_fine) * 0.45 + n_micro * 0.40 + n_med * 0.15
        return ((chips - float(chips.mean())) / max(1e-5, float(chips.std()))).astype(np.float32)
    if kind == "concrete":
        # Architectural board-formed / precast mineral concrete with fine pores
        n_broad = periodic_smooth_grid_noise(h, w, 32, 32, rng)
        n_fine = periodic_smooth_grid_noise(h, w, 160, 160, rng)
        n_grain = periodic_box_blur(rng.standard_normal((h, w)).astype(np.float32), rad=1, passes=1)
        n_grain /= max(1e-5, float(n_grain.std()))
        yy = np.linspace(0.0, 2.0 * math.pi, h, endpoint=False, dtype=np.float32)[:, None]
        seams = -0.22 * (np.cos(4.0 * yy) ** 24)
        mix_f = 0.25 * n_broad + 0.42 * n_fine + 0.33 * n_grain + seams
        return ((mix_f - float(mix_f.mean())) / max(1e-5, float(mix_f.std()))).astype(np.float32)
    if kind == "rock":
        # Stratified coastal volcanic basalt & sea-cliff cleavage ridges
        n_strata = periodic_smooth_grid_noise(h, w, 48, 16, rng)
        n_cracks = -np.abs(periodic_smooth_grid_noise(h, w, 64, 64, rng))
        n_fine = periodic_smooth_grid_noise(h, w, 160, 160, rng)
        mix_f = 0.44 * n_strata + 0.34 * n_cracks + 0.22 * n_fine
        return ((mix_f - float(mix_f.mean())) / max(1e-5, float(mix_f.std()))).astype(np.float32)
    # Coastal fescue & wild sage groundcover blades (anisotropic grass tufts)
    n_tuft = periodic_smooth_grid_noise(h, w, 64, 64, rng)
    n_blade = periodic_smooth_grid_noise(h, w, 192, 96, rng)
    n_fine = periodic_box_blur(rng.standard_normal((h, w)).astype(np.float32), rad=1, passes=1)
    n_fine /= max(1e-5, float(n_fine.std()))
    mix_f = 0.32 * n_tuft + 0.44 * n_blade + 0.24 * n_fine
    return ((mix_f - float(mix_f.mean())) / max(1e-5, float(mix_f.std()))).astype(np.float32)


def delight_linear_periodic(rgb_u8: np.ndarray, y_min: float, y_max: float) -> np.ndarray:
    lin = srgb_to_linear(rgb_u8)
    h, w, _ = lin.shape
    lum = 0.2126 * lin[..., 0] + 0.7152 * lin[..., 1] + 0.0722 * lin[..., 2]
    mean_y = max(1e-4, float(lum.mean()))
    lf = periodic_box_blur(lum, rad=max(6, min(w, h) // 14), passes=2)
    gain = np.clip((mean_y / np.maximum(0.008, lf)) ** 0.72, 0.55, 1.85)[..., None]
    out = lin * gain
    y_cur = 0.2126 * out[..., 0] + 0.7152 * out[..., 1] + 0.0722 * out[..., 2]
    target_mid = 0.45 * (y_min + y_max)
    cur_med = max(1e-4, float(np.median(y_cur)))
    out *= (target_mid / cur_med)
    y_cur = 0.2126 * out[..., 0] + 0.7152 * out[..., 1] + 0.0722 * out[..., 2]

    low_mask = y_cur < y_min
    scale_low = np.where(y_cur > 1e-6, y_min / np.maximum(y_cur, 1e-6), 1.0)
    out = np.where(low_mask[..., None], np.where((y_cur > 1e-6)[..., None], out * scale_low[..., None], y_min), out)

    y_cur = 0.2126 * out[..., 0] + 0.7152 * out[..., 1] + 0.0722 * out[..., 2]
    high_mask = y_cur > y_max
    scale_high = y_max / np.maximum(y_cur, 1e-6)
    out = np.where(high_mask[..., None], out * scale_high[..., None], out)

    peak = np.max(out, axis=-1, keepdims=True)
    out = np.where(peak > 1.0, out / np.maximum(peak, 1.0), out)
    return out.astype(np.float32)


def derive_material(name: str, cfg: dict, size: tuple[int, int]) -> dict[str, Path]:
    w, h = size
    src_path = ROOT / cfg["file"]
    raw = src_path.read_bytes()
    if sha256_bytes(raw) != cfg["sha256"]:
        raise ValueError(f"Source SHA-256 mismatch for {name}")

    up_u8 = periodic_upsample(Image.open(src_path), w, h, wrap_y=True)
    seed_map = {"asphalt": 104729, "concrete": 130073, "rock": 154858, "turf": 179424}
    micro = periodic_micro_detail(h, w, seed_map[name], name)

    lin = delight_linear_periodic(up_u8, float(cfg["yMin"]), float(cfg["yMax"]))
    if name == "asphalt":
        # Cool dark charcoal basalt aggregate + longitudinal spline-aligned rubberized wheel tracks
        gray = (0.2126 * lin[..., 0] + 0.7152 * lin[..., 1] + 0.0722 * lin[..., 2])[..., None]
        lin = 0.35 * lin + 0.65 * gray * np.array([0.96, 0.99, 1.05], dtype=np.float32)
        xx = np.linspace(-1.0, 1.0, w, endpoint=False, dtype=np.float32)[None, :]
        track_wear = np.exp(-((np.abs(xx) - 0.36) / 0.19) ** 2)
        agg = np.clip(micro * 0.085 - 0.08 * track_wear, -0.20, 0.22)[..., None]
        lin = np.clip(lin * (1.0 + agg), cfg["yMin"] * 0.85, cfg["yMax"] * 1.08)
    elif name == "concrete":
        pitting = np.where(micro < -1.75, -0.14, micro * 0.042)[..., None]
        lin = np.clip(lin * (1.0 + pitting), cfg["yMin"] * 0.82, cfg["yMax"] * 1.06)
    elif name == "rock":
        cleavage = (np.tanh(micro * 0.85) * 0.14)[..., None]
        lin = np.clip(lin * (1.0 + cleavage), cfg["yMin"] * 0.80, cfg["yMax"] * 1.12)
    elif name == "turf":
        # Natural muted coastal olive-sage fescue (prevents cartoon neon green!)
        lum_t = (0.2126 * lin[..., 0] + 0.7152 * lin[..., 1] + 0.0722 * lin[..., 2])[..., None]
        natural_olive = lum_t * np.array([0.86, 1.06, 0.66], dtype=np.float32)
        lin = 0.42 * lin + 0.58 * natural_olive
        blades = (micro * 0.095)[..., None]
        lin = np.clip(lin * (1.0 + blades), cfg["yMin"] * 0.85, cfg["yMax"] * 1.08)

    albedo_u8 = linear_to_srgb_u8(lin)

    # Shared physical heightfield: asphalt stays flat at macro scale with crisp micro-stone relief
    lum = 0.2126 * lin[..., 0] + 0.7152 * lin[..., 1] + 0.0722 * lin[..., 2]
    lum_hp = lum - periodic_box_blur(lum, rad=max(3, w // 32) if name == "asphalt" else max(8, w // 12), passes=2)
    lum_std = max(1e-5, float(lum_hp.std()))
    height = np.clip(0.5 + 0.16 * (lum_hp / lum_std) + 0.14 * micro, 0.0, 1.0).astype(np.float32)

    # Periodic Scharr operator -> OpenGL (+Y) tangent-space normal
    strength = float(cfg["normalStrength"])
    hp_l = np.roll(height, 1, axis=1)
    hp_r = np.roll(height, -1, axis=1)
    hp_u = np.roll(height, 1, axis=0)
    hp_d = np.roll(height, -1, axis=0)
    dx = (
        3.0 * (np.roll(hp_r, 1, axis=0) - np.roll(hp_l, 1, axis=0))
        + 10.0 * (hp_r - hp_l)
        + 3.0 * (np.roll(hp_r, -1, axis=0) - np.roll(hp_l, -1, axis=0))
    ) / 32.0
    dy_up = (
        3.0 * (np.roll(hp_u, 1, axis=1) - np.roll(hp_d, 1, axis=1))
        + 10.0 * (hp_u - hp_d)
        + 3.0 * (np.roll(hp_u, -1, axis=1) - np.roll(hp_d, -1, axis=1))
    ) / 32.0
    nx = -dx * strength * 4.0
    ny = -dy_up * strength * 4.0
    nz = np.ones_like(height, dtype=np.float32)
    inv_len = 1.0 / np.sqrt(nx * nx + ny * ny + nz * nz)
    norm_u8 = (np.stack(
        [
            np.clip(np.round((nx * inv_len * 0.5 + 0.5) * 255.0), 0, 255),
            np.clip(np.round((ny * inv_len * 0.5 + 0.5) * 255.0), 0, 255),
            np.clip(np.round((nz * inv_len * 0.5 + 0.5) * 255.0), 140, 255),
        ],
        axis=-1,
    ).astype(np.uint8) & 0xFC) | 0x02

    # Cavity Ambient Occlusion (R) + Micro-Wet / Wheel-Track Roughness (G) + Dielectric Metalness=0 (B)
    local_mean = periodic_box_blur(height, rad=4, passes=2)
    broad_mean = periodic_box_blur(height, rad=14, passes=2)
    cavity = np.clip((local_mean - height) * 3.0 + (broad_mean - height) * 1.6, 0.0, 1.0)
    ao = np.clip(1.0 - float(cfg["aoStrength"]) * cavity, 0.28, 1.0)

    r_lo, r_hi = float(cfg["roughnessRange"][0]), float(cfg["roughnessRange"][1])
    wet_mask = periodic_box_blur((height < np.percentile(height, 24)).astype(np.float32), rad=6, passes=2)
    base_rough = r_lo + (r_hi - r_lo) * np.clip(0.38 + 0.62 * height - 0.44 * wet_mask, 0.0, 1.0)
    if name == "asphalt":
        # Spline-aligned rubberized wheel-track sheen + damp coastal shoulder variation
        xx = np.linspace(-1.0, 1.0, w, endpoint=False, dtype=np.float32)[None, :]
        track_polish = np.exp(-((np.abs(xx) - 0.36) / 0.17) ** 2)
        shoulder_damp = np.exp(-((np.abs(xx) - 0.90) / 0.10) ** 2)
        base_rough = np.clip(base_rough - 0.24 * track_polish - 0.16 * shoulder_damp, r_lo, r_hi)

    orm_u8 = np.stack(
        [
            (np.clip(np.round(ao * 255.0), 0, 255).astype(np.uint8) & 0xFC) | 0x02,
            (np.clip(np.round(base_rough * 255.0), 0, 255).astype(np.uint8) & 0xFC) | 0x02,
            np.zeros((h, w), dtype=np.uint8),
        ],
        axis=-1,
    )

    q = int(cfg.get("webpQuality", 86))
    p_alb = ROOT / f"{name}-albedo.webp"
    p_nrm = ROOT / f"{name}-normal.webp"
    p_orm = ROOT / f"{name}-orm.webp"
    Image.fromarray(albedo_u8, "RGB").save(p_alb, "WEBP", quality=q, method=6)
    Image.fromarray(norm_u8, "RGB").save(p_nrm, "WEBP", lossless=True, quality=90, method=6)
    Image.fromarray(orm_u8, "RGB").save(p_orm, "WEBP", lossless=True, quality=90, method=6)
    return {"albedo": p_alb, "normal": p_nrm, "orm": p_orm}


def derive_water_normal(size: tuple[int, int]) -> Path:
    """512x512 smooth multi-directional Pacific Ocean swell + capillary normal map (zero grid moire)."""
    w, h = size
    yy = np.linspace(0.0, 2.0 * math.pi, h, endpoint=False, dtype=np.float32)[:, None]
    xx = np.linspace(0.0, 2.0 * math.pi, w, endpoint=False, dtype=np.float32)[None, :]
    waves = [
        (2, 1, 0.22, 0.35),
        (-3, 2, 0.18, 1.42),
        (5, -3, 0.13, 2.71),
        (-4, -5, 0.10, 0.88),
        (7, 4, 0.072, 3.64),
        (-9, 6, 0.052, 4.91),
        (11, -8, 0.038, 1.95),
        (-14, 11, 0.026, 5.28),
        (19, 13, 0.018, 2.14),
        (-23, -17, 0.013, 4.07),
    ]
    dh_dx = np.zeros((h, w), dtype=np.float32)
    dh_dy = np.zeros((h, w), dtype=np.float32)
    for kx, ky, amp, ph in waves:
        c = np.cos(kx * xx + ky * yy + ph)
        dh_dx += amp * kx * c * 0.028
        dh_dy += amp * ky * c * 0.028
    nx = -dh_dx
    ny = dh_dy
    nz = np.ones((h, w), dtype=np.float32)
    inv = 1.0 / np.sqrt(nx * nx + ny * ny + nz * nz)
    nrm_u8 = np.stack(
        [
            np.clip(np.round((nx * inv * 0.5 + 0.5) * 255.0), 0, 255),
            np.clip(np.round((ny * inv * 0.5 + 0.5) * 255.0), 0, 255),
            np.clip(np.round((nz * inv * 0.5 + 0.5) * 255.0), 175, 255),
        ],
        axis=-1,
    ).astype(np.uint8)
    out = ROOT / "water-normal.webp"
    Image.fromarray(nrm_u8, "RGB").save(out, "WEBP", lossless=True, quality=90, method=6)
    return out


def _encode_rle_chan(chan: bytes) -> bytes:
    out, n, i = bytearray(), len(chan), 0
    while i < n:
        re_idx = i + 1
        while re_idx < n and (re_idx - i) < 127 and chan[re_idx] == chan[i]:
            re_idx += 1
        if re_idx - i >= 4:
            out.extend((128 + (re_idx - i), chan[i]))
            i = re_idx
        else:
            le_idx = i + 1
            while le_idx < n and (le_idx - i) < 128 and not (
                le_idx + 3 < n and chan[le_idx] == chan[le_idx + 1] == chan[le_idx + 2] == chan[le_idx + 3]
            ):
                le_idx += 1
            out.append(le_idx - i)
            out.extend(chan[i:le_idx])
            i = le_idx
    return bytes(out)


def encode_radiance_rle_hdr(hdr_rgb: np.ndarray, out_path: Path) -> None:
    """Encode linear float32 HDR RGB into standard Radiance 32-bit Adaptive RLE .hdr (Three.js HDRLoader compatible)."""
    hdr = np.maximum(hdr_rgb, 0.0).astype(np.float32)
    ho, wo, _ = hdr.shape
    max_c = np.max(hdr, axis=-1)
    rgbe = np.zeros((ho, wo, 4), dtype=np.uint8)
    nz = max_c > 1e-32
    mant, exp = np.frexp(np.where(nz, max_c, 1.0))
    scale = np.where(nz, (mant * 256.0) / np.where(nz, max_c, 1.0), 0.0)
    ee = np.where(nz, exp + 128, 0)
    ov = ee > 255
    un = ee <= 0
    rgbe[..., 0] = np.where(un, 0, np.where(ov, 255, np.minimum(255, (hdr[..., 0] * scale).astype(np.int32)))).astype(np.uint8)
    rgbe[..., 1] = np.where(un, 0, np.where(ov, 255, np.minimum(255, (hdr[..., 1] * scale).astype(np.int32)))).astype(np.uint8)
    rgbe[..., 2] = np.where(un, 0, np.where(ov, 255, np.minimum(255, (hdr[..., 2] * scale).astype(np.int32)))).astype(np.uint8)
    rgbe[..., 3] = np.where(un, 0, np.where(ov, 255, ee)).astype(np.uint8)

    header = f"#?RADIANCE\nFORMAT=32-bit_rle_rgbe\nEXPOSURE=1.0\n\n-Y {ho} +X {wo}\n".encode("ascii")
    body = bytearray()
    shdr = bytes((2, 2, (wo >> 8) & 0xFF, wo & 0xFF))
    for y in range(ho):
        body.extend(shdr)
        for c in range(4):
            body.extend(_encode_rle_chan(rgbe[y, :, c].tobytes()))
    out_path.write_bytes(header + bytes(body))


def derive_sky_and_hdri(cfg: dict, sky_size: tuple[int, int], hdri_size: tuple[int, int]) -> tuple[Path, Path]:
    src_path = ROOT / cfg["file"]
    if sha256_bytes(src_path.read_bytes()) != cfg["sha256"]:
        raise ValueError("Golden sky source SHA-256 mismatch")
    im = Image.open(src_path).convert("RGB")

    # 1. 2048x1024 seamless equirectangular display skybox with crisp Pacific Ocean horizon & golden sun path
    sw, sh = sky_size
    sky_u8 = periodic_upsample(im, sw, sh, wrap_y=False)
    sky_lin = srgb_to_linear(sky_u8)

    u_sky = (np.arange(sw, dtype=np.float32) + 0.5) / sw
    v_sky = (np.arange(sh, dtype=np.float32) + 0.5) / sh
    uu_s, vv_s = np.meshgrid(u_sky, v_sky)
    sun_u, sun_v = float(cfg["sunUv"][0]), float(cfg["sunUv"][1])
    du = np.abs(((uu_s - sun_u + 0.5) % 1.0) - 0.5)

    # Coherent distant Pacific Ocean horizon below v = 0.502 so elevated survey cameras see true ocean horizon + golden sun glitter
    ocean_blend = np.clip((vv_s - 0.498) / 0.010, 0.0, 1.0)[..., None]
    depth_t = np.clip((vv_s - 0.50) / 0.50, 0.0, 1.0)[..., None]
    ocean_horizon = np.array([0.16, 0.28, 0.39], dtype=np.float32)
    ocean_deep = np.array([0.012, 0.042, 0.082], dtype=np.float32)
    ocean_base = ocean_horizon * (1.0 - depth_t ** 0.55) + ocean_deep * (depth_t ** 0.55)
    glitter_width = 0.022 + 0.14 * np.sqrt(np.maximum(vv_s - 0.498, 0.0))
    sun_glitter = np.exp(-((du / glitter_width) ** 2)) * np.exp(-np.maximum(vv_s - 0.50, 0.0) * 8.5)
    sun_haze = np.exp(-((du / 0.16) ** 2)) * np.exp(-(((vv_s - 0.485) / 0.055) ** 2))
    gold_tint = np.array([0.98, 0.58, 0.22], dtype=np.float32)
    ocean_rgb = ocean_base + sun_glitter[..., None] * np.array([0.95, 0.56, 0.20], dtype=np.float32) * 0.85
    sky_lin = sky_lin * (1.0 - ocean_blend) + ocean_rgb * ocean_blend + sun_haze[..., None] * gold_tint * 0.24
    sky_f = linear_to_srgb_u8(np.clip(sky_lin, 0.0, 1.0)).astype(np.float32)

    band = 48
    for i in range(band):
        alpha = 0.25 * (1.0 + math.cos(math.pi * i / band))
        L = sky_f[:, i, :].copy()
        R = sky_f[:, sw - 1 - i, :].copy()
        sky_f[:, i, :] = (1.0 - alpha) * L + alpha * R
        sky_f[:, sw - 1 - i, :] = (1.0 - alpha) * R + alpha * L
    pband = max(4, sh // 20)
    for d in range(pband):
        wt = math.cos(0.5 * math.pi * d / pband) ** 2
        for yi in (d, sh - 1 - d):
            row_mean = sky_f[yi].mean(axis=0, keepdims=True)
            sky_f[yi] = sky_f[yi] * (1.0 - wt) + row_mean * wt
    sky_out = ROOT / "golden-coast-sky.webp"
    for q in (82, 76, 70, 64):
        Image.fromarray(np.clip(np.round(sky_f), 0, 255).astype(np.uint8), "RGB").save(
            sky_out, "WEBP", quality=q, method=6
        )
        if sky_out.stat().st_size <= 172000:
            break

    # 2. 512x256 32-bit Radiance Adaptive RLE .hdr IBL map (a1dbv Wave AAA-1 contract)
    rw, rh = hdri_size
    ibl_u8 = periodic_upsample(Image.fromarray(np.clip(np.round(sky_f), 0, 255).astype(np.uint8)), rw, rh, wrap_y=False)
    ibl_lin = srgb_to_linear(ibl_u8)
    hband = max(4, rw // 24)
    for d in range(hband):
        wt = 0.5 * (math.cos(0.5 * math.pi * d / hband) ** 2)
        delta = ibl_lin[:, rw - 1, :] - ibl_lin[:, 0, :]
        ibl_lin[:, d, :] = np.maximum(0.0, ibl_lin[:, d, :] + wt * delta)
        xr = rw - 1 - d
        if xr != d:
            ibl_lin[:, xr, :] = np.maximum(0.0, ibl_lin[:, xr, :] - wt * delta)

    u = (np.arange(rw, dtype=np.float32) + 0.5) / rw
    v = (np.arange(rh, dtype=np.float32) + 0.5) / rh
    uu, vv = np.meshgrid(u, v)
    theta = vv * math.pi
    phi = (uu - 0.5) * 2.0 * math.pi

    dir_x = np.sin(theta) * np.cos(phi)
    dir_y = np.cos(theta)
    dir_z = np.sin(theta) * np.sin(phi)

    sun_theta = sun_v * math.pi
    sun_phi = (sun_u - 0.5) * 2.0 * math.pi
    sx = math.sin(sun_theta) * np.cos(sun_phi)
    sy = math.cos(sun_theta)
    sz = math.sin(sun_theta) * np.sin(sun_phi)

    cos_ang = np.clip(dir_x * sx + dir_y * sy + dir_z * sz, -1.0, 1.0)
    peak_hdr = float(cfg["sunPeakHdr"])
    sun_core = peak_hdr * np.exp(-((1.0 - cos_ang) / 0.0022))
    sun_corona = 3.2 * np.exp(-((1.0 - cos_ang) / 0.028))
    sun_color = np.array([1.0, 0.80, 0.52], dtype=np.float32)

    # Upper hemisphere boosted for crisp Clearcoat/glass/ocean Fresnel reflections; lower hemisphere dark (< 0.20) to block gray washout
    hemi_atten = np.where(
        dir_y >= 0.0,
        0.92 + 0.45 * np.sqrt(np.maximum(dir_y, 0.0)),
        0.10 + 0.42 * np.exp(dir_y * 6.0),
    )[..., None]

    hdr = ibl_lin * hemi_atten + (sun_core + sun_corona)[..., None] * sun_color[None, None, :]
    pb = max(2, rh // 16)
    for d in range(pb):
        wt = math.cos(0.5 * math.pi * d / pb) ** 2
        for yi in (d, rh - 1 - d):
            row_mean = hdr[yi].mean(axis=0, keepdims=True)
            hdr[yi] = hdr[yi] * (1.0 - wt) + row_mean * wt

    hdr_out = ROOT / "golden-coast-env.hdr"
    encode_radiance_rle_hdr(hdr, hdr_out)
    return sky_out, hdr_out


def derive_target_look(cfg: dict, size: tuple[int, int]) -> Path:
    src_path = ROOT / cfg["file"]
    if sha256_bytes(src_path.read_bytes()) != cfg["sha256"]:
        raise ValueError("Target look source SHA-256 mismatch")
    im = Image.open(src_path).convert("RGB").resize(size, Image.Resampling.LANCZOS)
    out = ROOT / "target-look.webp"
    im.save(out, "WEBP", quality=84, method=6)
    return out


def main() -> None:
    recipe_text = (ROOT / "recipe.json").read_text(encoding="utf-8").replace("\r\n", "\n")
    recipe_bytes = recipe_text.encode("utf-8")
    (ROOT / "recipe.json").write_bytes(recipe_bytes)
    recipe = json.loads(recipe_text)
    size = tuple(recipe["resolution"])
    files: dict[str, dict] = {}

    for mat in ("asphalt", "concrete", "rock", "turf"):
        outs = derive_material(mat, recipe["sources"][mat], size)
        for ch, p in outs.items():
            b = p.read_bytes()
            files[f"{mat}-{ch}"] = {
                "file": p.name,
                "sha256": sha256_bytes(b),
                "bytes": len(b),
                "width": size[0],
                "height": size[1],
                "colorSpace": "srgb" if ch == "albedo" else "linear",
                "mime": "image/webp",
            }

    water_size = tuple(recipe.get("waterResolution", size))
    wn = derive_water_normal(water_size)
    wb = wn.read_bytes()
    files["water-normal"] = {
        "file": wn.name,
        "sha256": sha256_bytes(wb),
        "bytes": len(wb),
        "width": water_size[0],
        "height": water_size[1],
        "colorSpace": "linear",
        "mime": "image/webp",
    }

    hdri_res = tuple(recipe["hdriResolution"])
    sky_p, hdr_p = derive_sky_and_hdri(
        recipe["sources"]["golden-sky"],
        tuple(recipe["skyResolution"]),
        hdri_res,
    )
    sb = sky_p.read_bytes()
    hb = hdr_p.read_bytes()
    files["golden-coast-sky"] = {
        "file": sky_p.name,
        "sha256": sha256_bytes(sb),
        "bytes": len(sb),
        "width": recipe["skyResolution"][0],
        "height": recipe["skyResolution"][1],
        "colorSpace": "srgb",
        "mime": "image/webp",
        "yaw": recipe["sources"]["golden-sky"]["yaw"],
    }
    files["golden-coast-env"] = {
        "file": hdr_p.name,
        "sha256": sha256_bytes(hb),
        "bytes": len(hb),
        "width": hdri_res[0],
        "height": hdri_res[1],
        "colorSpace": "radiance-hdr-linear",
        "mime": "image/vnd.radiance",
    }

    tl_p = derive_target_look(recipe["sources"]["target-look"], tuple(recipe["targetLookResolution"]))
    tb = tl_p.read_bytes()
    manifest = {
        "pipeline": recipe["pipeline"],
        "license": recipe["license"],
        "recipeSha256": sha256_bytes(recipe_bytes),
        "targetLook": {
            "file": tl_p.name,
            "sha256": sha256_bytes(tb),
            "bytes": len(tb),
            "width": recipe["targetLookResolution"][0],
            "height": recipe["targetLookResolution"][1],
        },
        "runtimeAssets": files,
    }
    (ROOT / "manifest.json").write_text(json.dumps(manifest, indent=2) + "\n", encoding="utf-8")
    total_kb = sum(v["bytes"] for v in files.values()) / 1024.0
    print(f"Derived {len(files)} runtime PBR/HDRI assets ({total_kb:.1f} KB total) + Target Look.")


if __name__ == "__main__":
    main()
