import os
import json
import math
import numpy as np
from PIL import Image, ImageFilter

REPO_DIR = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
CACHE_DIR = os.path.normpath(os.path.join(REPO_DIR, "..", ".autopilot-state", "artifacts", "Star-Rush-Reborn", "cc0-cache", "s1"))
OUT_DIR = os.path.join(REPO_DIR, "assets", "s1", "runtime")
SRC_DIR = os.path.join(REPO_DIR, "assets", "s1", "source")
os.makedirs(OUT_DIR, exist_ok=True)
os.makedirs(SRC_DIR, exist_ok=True)


def read_radiance_hdr(path):
    with open(path, "rb") as f:
        data = f.read()
    sep = data.find(b"\n\n")
    if sep < 0:
        raise ValueError("Invalid HDR header")
    pos = sep + 2
    le = data.find(b"\n", pos)
    res_parts = data[pos:le].decode("ascii").strip().split()
    h = int(res_parts[1])
    w = int(res_parts[3])
    pos = le + 1
    out = np.zeros((h, w, 3), dtype=np.float32)
    scan = np.empty((4, w), dtype=np.uint8)
    mv = memoryview(data)
    for y in range(h):
        if data[pos] != 2 or data[pos + 1] != 2:
            raise ValueError(f"Non-RLE scanline at {y}")
        pos += 4
        for ch in range(4):
            ptr = 0
            row = scan[ch]
            while ptr < w:
                cnt = mv[pos]
                pos += 1
                if cnt > 128:
                    run = cnt - 128
                    row[ptr:ptr + run] = mv[pos]
                    pos += 1
                    ptr += run
                else:
                    row[ptr:ptr + cnt] = np.frombuffer(mv[pos:pos + cnt], dtype=np.uint8)
                    pos += cnt
                    ptr += cnt
        e = scan[3].astype(np.int32)
        nz = e > 0
        scale = np.zeros(w, dtype=np.float32)
        scale[nz] = np.ldexp(1.0 / 255.0, e[nz] - 128)
        out[y, :, 0] = scan[0] * scale
        out[y, :, 1] = scan[1] * scale
        out[y, :, 2] = scan[2] * scale
    return out


def encode_rle_channel(arr_u8):
    n = len(arr_u8)
    out = bytearray()
    i = 0
    while i < n:
        run_end = i + 1
        val = int(arr_u8[i])
        while run_end < n and run_end - i < 127 and int(arr_u8[run_end]) == val:
            run_end += 1
        if run_end - i >= 4:
            out.append(128 + (run_end - i))
            out.append(val)
            i = run_end
        else:
            lit_end = i + 1
            while lit_end < n and lit_end - i < 128:
                if (
                    lit_end + 3 < n
                    and arr_u8[lit_end] == arr_u8[lit_end + 1] == arr_u8[lit_end + 2] == arr_u8[lit_end + 3]
                ):
                    break
                lit_end += 1
            cnt = lit_end - i
            out.append(cnt)
            out.extend(arr_u8[i:lit_end].tobytes())
            i = lit_end
    return bytes(out)


def write_radiance_hdr(path, rgb):
    h, w, _ = rgb.shape
    assert w == 2 * h and 8 <= w <= 32767
    rgb = np.maximum(rgb, 0.0)
    max_c = np.max(rgb, axis=-1)
    rgbe = np.zeros((h, w, 4), dtype=np.uint8)
    nz = max_c > 1e-32
    mant, exp = np.frexp(max_c[nz])
    scale = mant * 256.0 / max_c[nz]
    rgbe[nz, 0] = np.clip(rgb[nz, 0] * scale, 0, 255).astype(np.uint8)
    rgbe[nz, 1] = np.clip(rgb[nz, 1] * scale, 0, 255).astype(np.uint8)
    rgbe[nz, 2] = np.clip(rgb[nz, 2] * scale, 0, 255).astype(np.uint8)
    rgbe[nz, 3] = np.clip(exp + 128, 1, 255).astype(np.uint8)

    header = (
        b"#?RADIANCE\n"
        b"SOFTWARE=StarRush-S1-AAA-4K-HDRI\n"
        b"FORMAT=32-bit_rle_rgbe\n\n"
        + f"-Y {h} +X {w}\n".encode("ascii")
    )
    chunks = [header]
    hdr_prefix = bytes([2, 2, (w >> 8) & 0xFF, w & 0xFF])
    for y in range(h):
        chunks.append(hdr_prefix)
        for ch in range(4):
            chunks.append(encode_rle_channel(rgbe[y, :, ch]))
    with open(path, "wb") as f:
        f.write(b"".join(chunks))


def aces_to_srgb_u8(hdr_rgb, exposure=1.0):
    x = np.maximum(hdr_rgb * (exposure / 0.6), 0.0)
    # Stephen Hill ACES RRT+ODT fitted (EXACT row-major matrices — never transposed!)
    r = 0.59719 * x[..., 0] + 0.35458 * x[..., 1] + 0.04823 * x[..., 2]
    g = 0.07600 * x[..., 0] + 0.90834 * x[..., 1] + 0.01566 * x[..., 2]
    b = 0.02840 * x[..., 0] + 0.13383 * x[..., 1] + 0.83777 * x[..., 2]
    v = np.stack([r, g, b], axis=-1)
    v = (v * (v + 0.0245786) - 0.000090537) / (v * (0.983729 * v + 0.4329510) + 0.238081)
    ro = 1.60475 * v[..., 0] - 0.53108 * v[..., 1] - 0.07367 * v[..., 2]
    go = -0.10208 * v[..., 0] + 1.10813 * v[..., 1] - 0.00605 * v[..., 2]
    bo = -0.00327 * v[..., 0] - 0.07276 * v[..., 1] + 1.07602 * v[..., 2]
    lin = np.clip(np.stack([ro, go, bo], axis=-1), 0.0, 1.0)
    srgb = np.where(lin <= 0.0031308, lin * 12.92, 1.055 * np.power(np.maximum(lin, 1e-8), 1.0 / 2.4) - 0.055)
    return np.clip(srgb * 255.0 + 0.5, 0, 255).astype(np.uint8)


def build_4k_sunset_hdri_and_sky():
    src_hdr = os.path.join(CACHE_DIR, "kloppenheim_06_puresky_4k.hdr")
    print("Loading 4K CC0 HDRI:", src_hdr)
    hdr = read_radiance_hdr(src_hdr)
    h, w, _ = hdr.shape  # 2048 x 4096
    lum = 0.2126 * hdr[..., 0] + 0.7152 * hdr[..., 1] + 0.0722 * hdr[..., 2]

    upper_lum = lum[: h // 2]
    peak_idx = int(np.argmax(upper_lum))
    src_y, src_x = divmod(peak_idx, w)

    # Target world sunDir = normalize([-0.2214, +0.2120, -0.9519])
    sx, sy, sz = -0.2214, 0.2120, -0.9519
    sl = math.sqrt(sx * sx + sy * sy + sz * sz)
    sx, sy, sz = sx / sl, sy / sl, sz / sl
    target_u = math.atan2(sz, sx) / (2.0 * math.pi) + 0.5
    target_x = int(round(target_u * w)) % w
    shift_x = (target_x - src_x) % w
    hdr = np.roll(hdr, shift_x, axis=1)

    yy = (np.arange(h, dtype=np.float32) + 0.5) / h
    xx = (np.arange(w, dtype=np.float32) + 0.5) / w
    theta = yy[:, None] * math.pi
    phi = (xx[None, :] - 0.5) * (2.0 * math.pi)
    dy = np.cos(theta)
    sin_t = np.sin(theta)
    dx = sin_t * np.cos(phi)
    dz = sin_t * np.sin(phi)

    sun_dot = np.clip(dx * sx + dy * sy + dz * sz, -1.0, 1.0)
    horiz_band = np.exp(-((dy - 0.035) / 0.18) ** 2)

    lum_rolled = 0.2126 * hdr[..., 0] + 0.7152 * hdr[..., 1] + 0.0722 * hdr[..., 2]
    comp = hdr / (1.0 + (lum_rolled[..., None] / 28.0))

    # Natural photographic Forza-style golden-hour coastal sky:
    # Preserve crisp azure-cobalt zenith (B > G > R) while warming low golden-amber horizon clouds (R > G > B, ZERO magenta!)
    zenith_t = np.clip(dy, 0.0, 1.0) ** 0.54
    sun_az_glow = np.maximum(sun_dot, 0.0) ** 3.2
    base_grade = (
        np.array([0.82, 0.95, 1.18], dtype=np.float32)[None, None, :] * zenith_t[..., None]
        + np.array([1.26, 0.98, 0.68], dtype=np.float32)[None, None, :] * (1.0 - zenith_t[..., None])
    )
    sky_upper = comp * base_grade
    sky_upper += comp * (
        np.array([0.52, 0.28, 0.05], dtype=np.float32)[None, None, :] * (horiz_band[..., None] * 0.52)
        + np.array([0.85, 0.52, 0.14], dtype=np.float32)[None, None, :] * (sun_az_glow[..., None] * 0.62)
    )

    sun_core = (np.maximum(sun_dot - 0.9982, 0.0) / (1.0 - 0.9982)) ** 2.2
    sun_halo = np.maximum(sun_dot, 0.0) ** 48.0
    sky_upper += np.array([22.0, 16.5, 8.2], dtype=np.float32)[None, None, :] * sun_core[..., None]
    sky_upper += np.array([2.8, 1.85, 0.78], dtype=np.float32)[None, None, :] * sun_halo[..., None]

    # 1. Physical PMREM IBL HDRI lower hemisphere: dark Pacific Ocean waterline for razor-sharp car door reflections
    below_t = np.clip(-dy / 0.35, 0.0, 1.0)
    refl_sun = np.maximum(dx * sx + (-dy) * sy + dz * sz, 0.0)
    ocean_ibl = (
        np.array([0.032, 0.058, 0.098], dtype=np.float32)[None, None, :] * (1.0 - 0.68 * below_t[..., None])
        + np.array([0.48, 0.28, 0.10], dtype=np.float32)[None, None, :]
        * ((refl_sun ** 14.0)[..., None] * np.exp(-((-dy) / 0.22) ** 2)[..., None])
    )
    horizon_blend = np.clip((dy + 0.016) / 0.032, 0.0, 1.0)[..., None]
    env_hdr = sky_upper * horizon_blend + ocean_ibl * (1.0 - horizon_blend)
    env_hdr[0, :, :] = np.mean(env_hdr[0, :, :], axis=0, keepdims=True)
    env_hdr[-1, :, :] = np.mean(env_hdr[-1, :, :], axis=0, keepdims=True)

    hdr_out_path = os.path.join(OUT_DIR, "sunset-coast-4k.hdr")
    write_radiance_hdr(hdr_out_path, env_hdr)

    # 2. Display 4K Sky Dome (`sunset-sky-4k.webp`): lower hemisphere smoothly continues warm horizon mist
    # so high-altitude bird's-eye views NEVER expose a harsh black band beyond the ocean mesh horizon!
    horiz_row = sky_upper[h // 2 - 2 : h // 2, :, :].mean(axis=0, keepdims=True)
    mist_deep = np.array([0.22, 0.18, 0.16], dtype=np.float32)[None, None, :]
    below_sky_t = np.clip((-dy) / 0.28, 0.0, 1.0)[..., None]
    sky_lower_disp = horiz_row * (1.0 - 0.55 * below_sky_t) + mist_deep * (0.55 * below_sky_t)
    disp_blend = np.clip((dy + 0.008) / 0.024, 0.0, 1.0)[..., None]
    sky_disp_hdr = sky_upper * disp_blend + sky_lower_disp * (1.0 - disp_blend)

    yaw = 1.0472
    sky_srgb = aces_to_srgb_u8(sky_disp_hdr, exposure=0.82)
    sky_cols = np.arange(w, dtype=np.float32) / w
    phi_world = math.pi - 2.0 * math.pi * sky_cols - yaw
    u_env = np.mod(phi_world / (2.0 * math.pi) + 0.5, 1.0)
    src_cols = np.clip((u_env * w).astype(np.int32), 0, w - 1)
    sky_aligned = sky_srgb[:, src_cols, :]

    # Verify zero magenta sky corruption: green channel must lie naturally between/above min(R,B)!
    z_mean = sky_aligned[int(h * 0.18), :, :].mean(axis=0)
    h_mean = sky_aligned[int(h * 0.47), :, :].mean(axis=0)
    b_mean = sky_aligned[int(h * 0.53), :, :].mean(axis=0)
    print(f"Sky verification RGB -> upper={[round(float(x),1) for x in z_mean]}, horizon={[round(float(x),1) for x in h_mean]}, below_horiz={[round(float(x),1) for x in b_mean]}")
    assert z_mean[1] > min(z_mean[0], z_mean[2]) - 2.0, f"Magenta sky corruption detected at upper sky: {z_mean}"
    assert h_mean[0] > h_mean[1] > h_mean[2], f"Expected warm golden sunset R>G>B at horizon, got: {h_mean}"
    assert b_mean[0] > 95.0 and b_mean[1] > 80.0, f"Dark horizon band detected below horizon: {b_mean}"

    sky_out_path = os.path.join(OUT_DIR, "sunset-sky-4k.webp")
    Image.fromarray(sky_aligned, mode="RGB").save(sky_out_path, format="WEBP", quality=92, method=4)
    print(f"Saved 4K HDRI ({os.path.getsize(hdr_out_path)} B) & 4K Sky ({os.path.getsize(sky_out_path)} B)")
    return {
        "hdri": {"file": "sunset-coast-4k.hdr", "width": w, "height": h, "bytes": os.path.getsize(hdr_out_path)},
        "sky": {"file": "sunset-sky-4k.webp", "width": w, "height": h, "yaw": yaw, "bytes": os.path.getsize(sky_out_path)},
    }


def make_seamless_and_heal_watermark(pil_im, target_size=2048):
    im = pil_im.convert("RGB").resize((target_size, target_size), Image.Resampling.LANCZOS)
    arr = np.asarray(im, dtype=np.float32).copy()
    n = target_size
    # 1. Heal bottom-right 9%x9% corner (Nano Banana watermark hygiene) from interior patch with cosine feather
    wm = int(n * 0.095)
    y0, x0 = n - wm, n - wm
    patch = arr[n - 2 * wm - 32 : n - wm - 32, n - 2 * wm - 32 : n - wm - 32]
    fy = np.linspace(0.0, 1.0, wm, dtype=np.float32)[:, None]
    fx = np.linspace(0.0, 1.0, wm, dtype=np.float32)[None, :]
    w_corner = np.clip(np.minimum(fx, fy) * 3.5, 0.0, 1.0)[..., None]
    arr[y0:, x0:] = arr[y0:, x0:] * (1.0 - w_corner) + patch * w_corner

    # 2. Periodic raised-cosine cross-blend with half-shifted image so tile boundaries have 0.0 seam error!
    shifted_x = np.roll(arr, n // 2, axis=1)
    t = np.arange(n, dtype=np.float32) / n
    wx = (0.5 - 0.5 * np.cos(2.0 * math.pi * t))[None, :, None]  # 0 at x=0,n-1; 1 at center
    wx = np.clip((wx - 0.18) / 0.64, 0.0, 1.0)
    wx = wx * wx * (3.0 - 2.0 * wx)
    blend_x = arr * wx + shifted_x * (1.0 - wx)

    shifted_y = np.roll(blend_x, n // 2, axis=0)
    wy = (0.5 - 0.5 * np.cos(2.0 * math.pi * t))[:, None, None]
    wy = np.clip((wy - 0.18) / 0.64, 0.0, 1.0)
    wy = wy * wy * (3.0 - 2.0 * wy)
    seamless = blend_x * wy + shifted_y * (1.0 - wy)

    # Delight low-frequency shading drift so macro tiling stays completely flat-lit
    low = np.asarray(
        Image.fromarray(np.clip(seamless, 0, 255).astype(np.uint8)).filter(ImageFilter.GaussianBlur(radius=96)),
        dtype=np.float32,
    )
    mean_rgb = seamless.mean(axis=(0, 1), keepdims=True)
    seamless = np.clip(seamless - (low - mean_rgb) * 0.78, 0.0, 255.0)
    return seamless / 255.0


def build_nano_banana_2k_turf():
    nb_src = os.path.join(CACHE_DIR, "nb-coastal-meadow-2k.png")
    print("Compiling Gemini 3 Nano Banana 2K coastal meadow PBR set:", nb_src)
    alb = make_seamless_and_heal_watermark(Image.open(nb_src), 2048)
    # Harmonize saturation & golden-hour coastal herb reflectance (avoid plastic neon green)
    lum = 0.2126 * alb[..., 0] + 0.7152 * alb[..., 1] + 0.0722 * alb[..., 2]
    alb = lum[..., None] * 0.22 + alb * 0.78
    alb[..., 0] = np.clip(alb[..., 0] * 0.96, 0.0, 1.0)
    alb[..., 1] = np.clip(alb[..., 1] * 0.94, 0.0, 1.0)
    alb[..., 2] = np.clip(alb[..., 2] * 0.86, 0.0, 1.0)

    # Derive multi-scale OpenGL (+Y) tangent-space normal map + cavity AO & roughness ORM
    h_fine = 0.30 * alb[..., 0] + 0.58 * alb[..., 1] + 0.12 * alb[..., 2]
    h_blur = np.asarray(
        Image.fromarray(np.clip(h_fine * 255.0, 0, 255).astype(np.uint8)).filter(ImageFilter.GaussianBlur(radius=3)),
        dtype=np.float32,
    ) / 255.0
    height = h_fine * 0.65 + h_blur * 0.35
    dx = (np.roll(height, -1, axis=1) - np.roll(height, 1, axis=1)) * 3.2
    dy = (np.roll(height, 1, axis=0) - np.roll(height, -1, axis=0)) * 3.2  # OpenGL +Y up
    nz = np.ones_like(dx)
    nlen = np.sqrt(dx * dx + dy * dy + nz * nz)
    nor = np.stack([-dx / nlen, dy / nlen, nz / nlen], axis=-1)

    ao = np.clip(0.54 + (h_fine - h_blur) * 1.65 + h_blur * 0.42, 0.28, 1.0)
    rough = np.clip(0.88 - (h_fine - 0.35) * 0.24, 0.62, 0.96)
    metal = np.zeros_like(rough)

    alb_u8 = np.clip(alb * 255.0 + 0.5, 0, 255).astype(np.uint8)
    nor_u8 = (np.clip((nor * 0.5 + 0.5) * 255.0 + 0.5, 0, 255).astype(np.uint8) & 0xFE)
    orm_u8 = (np.clip(np.stack([ao, rough, metal], axis=-1) * 255.0 + 0.5, 0, 255).astype(np.uint8) & 0xFC)

    p_alb = os.path.join(OUT_DIR, "s1-turf-albedo.webp")
    p_nor = os.path.join(OUT_DIR, "s1-turf-normal.webp")
    p_orm = os.path.join(OUT_DIR, "s1-turf-orm.webp")
    Image.fromarray(alb_u8, mode="RGB").save(p_alb, format="WEBP", quality=90, method=4)
    Image.fromarray(nor_u8, mode="RGB").save(p_nor, format="WEBP", lossless=True, quality=80, method=2)
    Image.fromarray(orm_u8, mode="RGB").save(p_orm, format="WEBP", lossless=True, quality=80, method=2)
    print(f"Compiled 2K Nano Banana PBR [turf]: alb={os.path.getsize(p_alb)//1024}KB nor={os.path.getsize(p_nor)//1024}KB orm={os.path.getsize(p_orm)//1024}KB")
    return {
        "albedo": "/assets/s1/s1-turf-albedo.webp",
        "normal": "/assets/s1/s1-turf-normal.webp",
        "orm": "/assets/s1/s1-turf-orm.webp",
        "resolution": [2048, 2048],
        "source": "Gemini 3 Nano Banana 2K PBR Albedo + multi-scale normal/ORM derivation",
    }


def save_2k_pbr_set(name, diff_path, nor_path, arm_path, tint_rgb=(1.0, 1.0, 1.0), rough_scale=1.0, rough_bias=0.0, micro_wet=False):
    albedo_im = Image.open(diff_path).convert("RGB").resize((2048, 2048), Image.Resampling.LANCZOS)
    nor_im = Image.open(nor_path).convert("RGB").resize((2048, 2048), Image.Resampling.LANCZOS)
    arm_im = Image.open(arm_path).convert("RGB").resize((2048, 2048), Image.Resampling.LANCZOS)

    alb = np.asarray(albedo_im, dtype=np.float32) / 255.0
    alb[..., 0] = np.clip(alb[..., 0] * tint_rgb[0], 0.0, 1.0)
    alb[..., 1] = np.clip(alb[..., 1] * tint_rgb[1], 0.0, 1.0)
    alb[..., 2] = np.clip(alb[..., 2] * tint_rgb[2], 0.0, 1.0)

    arm = np.asarray(arm_im, dtype=np.float32) / 255.0
    ao = np.clip(arm[..., 0], 0.22, 1.0)
    rough = np.clip(arm[..., 1] * rough_scale + rough_bias, 0.08, 0.96)
    metal = np.zeros_like(rough)

    if micro_wet:
        yy = np.linspace(0, 2.0 * math.pi, 2048, endpoint=False, dtype=np.float32)[:, None]
        xx = np.linspace(0, 2.0 * math.pi, 2048, endpoint=False, dtype=np.float32)[None, :]
        puddle = (
            0.5
            + 0.25 * np.sin(2.0 * xx + 1.0 * yy)
            + 0.15 * np.cos(3.0 * yy - 2.0 * xx)
            + 0.10 * np.sin(5.0 * xx + 4.0 * yy)
        )
        wet_mask = np.clip((puddle - 0.56) / 0.30, 0.0, 1.0)
        alb *= (1.0 - 0.22 * wet_mask[..., None])
        rough = rough * (1.0 - 0.58 * wet_mask) + 0.15 * wet_mask

    nor = np.asarray(nor_im, dtype=np.float32) / 255.0 * 2.0 - 1.0
    nor[..., 2] = np.maximum(nor[..., 2], 0.15)
    nlen = np.maximum(np.linalg.norm(nor, axis=-1, keepdims=True), 1e-6)
    nor = nor / nlen
    # Clean 1-LSB JPEG source noise floor before lossless VP8L encoding (zero chroma block artifacts, |len-1| < 0.008)
    nor_u8 = (np.clip((nor * 0.5 + 0.5) * 255.0 + 0.5, 0, 255).astype(np.uint8) & 0xFE)
    alb_u8 = np.clip(alb * 255.0 + 0.5, 0, 255).astype(np.uint8)
    orm_u8 = (np.clip(np.stack([ao, rough, metal], axis=-1) * 255.0 + 0.5, 0, 255).astype(np.uint8) & 0xFC)

    p_alb = os.path.join(OUT_DIR, f"s1-{name}-albedo.webp")
    p_nor = os.path.join(OUT_DIR, f"s1-{name}-normal.webp")
    p_orm = os.path.join(OUT_DIR, f"s1-{name}-orm.webp")

    Image.fromarray(alb_u8, mode="RGB").save(p_alb, format="WEBP", quality=90, method=4)
    Image.fromarray(nor_u8, mode="RGB").save(p_nor, format="WEBP", lossless=True, quality=80, method=2)
    Image.fromarray(orm_u8, mode="RGB").save(p_orm, format="WEBP", lossless=True, quality=80, method=2)

    print(f"Compiled 2K PBR [{name}]: alb={os.path.getsize(p_alb)//1024}KB nor={os.path.getsize(p_nor)//1024}KB orm={os.path.getsize(p_orm)//1024}KB")
    return {
        "albedo": f"/assets/s1/s1-{name}-albedo.webp",
        "normal": f"/assets/s1/s1-{name}-normal.webp",
        "orm": f"/assets/s1/s1-{name}-orm.webp",
        "resolution": [2048, 2048],
    }


def main():
    hdri_info = build_4k_sunset_hdri_and_sky()
    s = CACHE_DIR
    materials = {
        "turf": build_nano_banana_2k_turf(),
        "asphalt": save_2k_pbr_set(
            "asphalt",
            os.path.join(s, "asphalt_cc0__asphalt_02_diff_2k.jpg"),
            os.path.join(s, "asphalt_cc0__asphalt_02_nor_2k.jpg"),
            os.path.join(s, "asphalt_cc0__asphalt_02_arm_2k.jpg"),
            tint_rgb=(0.82, 0.80, 0.78),
            rough_scale=0.78,
            rough_bias=0.04,
            micro_wet=True,
        ),
        "cliff": save_2k_pbr_set(
            "cliff",
            os.path.join(s, "cliff_2k__rock_face_03_diff_2k.jpg"),
            os.path.join(s, "cliff_2k__rock_face_03_nor_2k.jpg"),
            os.path.join(s, "cliff_2k__rock_face_03_arm_2k.jpg"),
            tint_rgb=(1.10, 1.00, 0.88),
            rough_scale=0.92,
            rough_bias=0.06,
        ),
        "plaster": save_2k_pbr_set(
            "plaster",
            os.path.join(s, "plaster__painted_plaster_wall_diff_2k.jpg"),
            os.path.join(s, "plaster__painted_plaster_wall_nor_2k.jpg"),
            os.path.join(s, "plaster__painted_plaster_wall_arm_2k.jpg"),
            tint_rgb=(1.04, 0.98, 0.90),
            rough_scale=0.95,
            rough_bias=0.05,
        ),
        "rooftile": save_2k_pbr_set(
            "rooftile",
            os.path.join(s, "roof_tile__roof_slates_02_diff_2k.jpg"),
            os.path.join(s, "roof_tile__roof_slates_02_nor_2k.jpg"),
            os.path.join(s, "roof_tile__roof_slates_02_arm_2k.jpg"),
            tint_rgb=(0.68, 0.76, 0.88),
            rough_scale=0.68,
            rough_bias=0.06,
        ),
        "timber": save_2k_pbr_set(
            "timber",
            os.path.join(s, "timber__wood_planks_dirt_diff_2k.jpg"),
            os.path.join(s, "timber__wood_planks_dirt_nor_2k.jpg"),
            os.path.join(s, "timber__wood_planks_dirt_arm_2k.jpg"),
            tint_rgb=(1.10, 0.86, 0.66),
            rough_scale=0.88,
            rough_bias=0.05,
        ),
        "sand": save_2k_pbr_set(
            "sand",
            os.path.join(s, "sand__coast_sand_01_diff_2k.jpg"),
            os.path.join(s, "sand__coast_sand_01_nor_2k.jpg"),
            os.path.join(s, "sand__coast_sand_01_arm_2k.jpg"),
            tint_rgb=(1.06, 0.98, 0.86),
            rough_scale=0.72,
            rough_bias=0.04,
        ),
        "stone": save_2k_pbr_set(
            "stone",
            os.path.join(s, "stone_wall__castle_brick_02_white_diff_2k.jpg"),
            os.path.join(s, "stone_wall__castle_brick_02_white_nor_2k.jpg"),
            os.path.join(s, "stone_wall__castle_brick_02_white_arm_2k.jpg"),
            tint_rgb=(0.96, 0.93, 0.88),
            rough_scale=0.94,
            rough_bias=0.05,
        ),
    }

    manifest = {
        "schema": "star-rush-s1-aaa/v2",
        "license": "CC0-1.0, Gemini 3 Nano Banana Original, AND CC-BY-4.0 (CarConcept base © 2024 Darmstadt Graphics Group GmbH / Eric Chadwick, trademark nodes stripped)",
        "hdri": {
            "url": "/assets/s1/sunset-coast-4k.hdr",
            "width": hdri_info["hdri"]["width"],
            "height": hdri_info["hdri"]["height"],
        },
        "sky": {
            "url": "/assets/s1/sunset-sky-4k.webp",
            "width": hdri_info["sky"]["width"],
            "height": hdri_info["sky"]["height"],
            "yaw": hdri_info["sky"]["yaw"],
        },
        "materials": materials,
    }
    with open(os.path.join(OUT_DIR, "s1-textures-manifest.json"), "w", encoding="utf-8") as f:
        json.dump(manifest, f, indent=2)
    print("ALL S1 4K HDRI & 2K PBR COMPILED OK")


if __name__ == "__main__":
    main()
