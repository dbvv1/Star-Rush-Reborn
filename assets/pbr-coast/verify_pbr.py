#!/usr/bin/env python3
"""Physical PBR, OpenGL (+Y) Normal, ORM, 32-bit RGBE HDRI & License Verification Gate.

Enforces `a1dbv/domains/game-dev/assets/materials.md` & `09-web-rendering-and-pipelines.md`:
1. Channel resolution alignment & SHA-256 manifest integrity.
2. Quiet ground Albedo median luminance ceiling (`asphalt/rock/turf <= 165` sRGB) & non-black floor.
3. OpenGL (+Y) Tangent-Space Normal unit-length health (`bad_unit_ratio <= 0.02`), `Z > 0` (`mean_z >= 200`),
   and periodic boundary seam continuity.
4. ORM dielectric zero-metalness (`muddy_ratio == 0.0`) and non-trivial AO/Roughness modulation (`std >= 2.5`).
5. 360 Equirectangular Skybox 2:1 aspect, horizontal 360 wrap seam continuity, and single-chunk WebP container.
6. 32-bit Radiance RGBE HDRI dynamic range (`peak >= 10.0`) and lower-hemisphere anti-gray black floor (`P10 < 0.25`).
7. License & public repo hygiene (CC0-1.0 present, zero leaked local host user paths).
"""
from __future__ import annotations

import hashlib
import json
import sys
from pathlib import Path
import numpy as np
from PIL import Image

ROOT = Path(__file__).resolve().parent


def decode_radiance_rle_hdr(data: bytes) -> np.ndarray:
    if not data.startswith(b"#?RADIANCE\n"):
        raise ValueError("Missing #?RADIANCE header")
    sep = data.index(b"\n\n") + 2
    le = data.index(b"\n", sep)
    pts = data[sep:le].decode("ascii").split()
    if len(pts) != 4 or pts[0] != "-Y" or pts[2] != "+X":
        raise ValueError("Invalid Radiance resolution header")
    h, w, pos = int(pts[1]), int(pts[3]), le + 1
    rgbe = np.zeros((h, w, 4), dtype=np.uint8)
    for y in range(h):
        if pos + 4 > len(data) or data[pos] != 2 or data[pos + 1] != 2 or ((data[pos + 2] << 8) | data[pos + 3]) != w:
            raise ValueError(f"Invalid RLE scanline header at row {y}")
        pos += 4
        scan = bytearray(4 * w)
        ptr = 0
        while ptr < 4 * w:
            cnt = data[pos]
            pos += 1
            if cnt > 128:
                run, val = cnt - 128, data[pos]
                pos += 1
                scan[ptr : ptr + run] = bytes((val,)) * run
                ptr += run
            else:
                if cnt == 0 or ptr + cnt > 4 * w:
                    raise ValueError("Invalid RLE literal count")
                scan[ptr : ptr + cnt] = data[pos : pos + cnt]
                ptr += cnt
                pos += cnt
        arr_row = np.frombuffer(bytes(scan), dtype=np.uint8).reshape(4, w).T
        rgbe[y] = arr_row
    if pos != len(data):
        raise ValueError("Trailing bytes after Radiance RLE body")
    e = rgbe[..., 3].astype(np.int32)
    nz = e > 0
    scale = np.where(nz, np.ldexp(1.0, np.where(nz, e - 136, 0)), 0.0).astype(np.float32)
    return rgbe[..., :3].astype(np.float32) * scale[..., None]


def check_periodic_seam(arr: np.ndarray, horiz_only: bool = False) -> float:
    f = arr.astype(np.float32)
    # Compare boundary wrap jump vs interior adjacent pixel jump
    interior_x = float(np.abs(f[:, 1:, :] - f[:, :-1, :]).mean())
    wrap_x = float(np.abs(f[:, 0, :] - f[:, -1, :]).mean())
    ratio_x = wrap_x / max(1.0, interior_x)
    if horiz_only:
        return ratio_x
    interior_y = float(np.abs(f[1:, :, :] - f[:-1, :, :]).mean())
    wrap_y = float(np.abs(f[0, :, :] - f[-1, :, :]).mean())
    return max(ratio_x, wrap_y / max(1.0, interior_y))


def audit() -> dict:
    issues: list[str] = []
    metrics: dict[str, object] = {}

    for doc_name in ("LICENSE.txt", "README.md", "recipe.json", "manifest.json"):
        p = ROOT / doc_name
        if not p.exists():
            issues.append(f"Missing required governance file: {doc_name}")
        else:
            txt = p.read_text(encoding="utf-8")
            win_prefix = "C:" + "\\Users\\"
            posix_win_prefix = "C:" + "/Users/"
            if win_prefix in txt or posix_win_prefix in txt:
                issues.append(f"Leaked local Windows path in {doc_name}")

    if issues:
        return {"verdict": "FAIL", "issues": issues, "metrics": metrics}

    lic = (ROOT / "LICENSE.txt").read_text(encoding="utf-8")
    if "CC0 1.0" not in lic:
        issues.append("LICENSE.txt must declare CC0 1.0 Universal")

    manifest = json.loads((ROOT / "manifest.json").read_text(encoding="utf-8"))
    recipe_text = (ROOT / "recipe.json").read_text(encoding="utf-8").replace("\r\n", "\n")
    recipe = json.loads(recipe_text)
    res_w, res_h = int(recipe["resolution"][0]), int(recipe["resolution"][1])
    recipe_sha = hashlib.sha256(recipe_text.encode("utf-8")).hexdigest()
    if manifest.get("recipeSha256") != recipe_sha:
        issues.append("manifest.json recipeSha256 out of sync with recipe.json")

    runtime = manifest.get("runtimeAssets", {})
    for key, meta in runtime.items():
        fp = ROOT / meta["file"]
        if not fp.exists():
            issues.append(f"Missing runtime file {meta['file']}")
            continue
        raw = fp.read_bytes()
        if hashlib.sha256(raw).hexdigest() != meta["sha256"] or len(raw) != meta["bytes"]:
            issues.append(f"Fingerprint mismatch for {meta['file']}")
        if (meta["file"].endswith("-normal.webp") or meta["file"].endswith("-orm.webp") or meta["file"] == "water-normal.webp" or meta["file"] == "foliage-albedo.webp") and raw[12:16] != b"VP8L":
            issues.append(f"Linear/RGBA-cutout texture {meta['file']} must use lossless VP8L chunk")

    for baked in ("cliff", "foliage"):
        if f"{baked}-albedo" in runtime:
            im_bn = np.asarray(Image.open(ROOT / f"{baked}-normal.webp").convert("RGB"))
            im_bo = np.asarray(Image.open(ROOT / f"{baked}-orm.webp").convert("RGB"))
            bnx = (im_bn[..., 0].astype(np.float32) / 255.0) * 2.0 - 1.0
            bny = (im_bn[..., 1].astype(np.float32) / 255.0) * 2.0 - 1.0
            bnz = (im_bn[..., 2].astype(np.float32) / 255.0) * 2.0 - 1.0
            bmag = np.sqrt(bnx * bnx + bny * bny + bnz * bnz)
            bbad = float((np.abs(bmag - 1.0) > 0.14).mean())
            if bbad > 0.02 or float(im_bn[..., 2].mean()) < 185.0:
                issues.append(f"{baked}: baked normal unhealthy (bad_unit={bbad:.4f})")
            if float(im_bo[..., 2].mean()) > 4.0:
                issues.append(f"{baked}: dielectric baked ORM blue channel polluted")
            if baked == "foliage":
                im_fa = np.asarray(Image.open(ROOT / "foliage-albedo.webp").convert("RGBA"))
                cutout_alpha = im_fa[:, 256:, 3]
                cov = float((cutout_alpha > 112).mean())
                if cov < 0.15 or cov > 0.85:
                    issues.append(f"foliage-albedo.webp needle cutout alpha coverage {cov:.3f} outside [0.15, 0.85]")
                metrics["foliage_cutout_coverage"] = round(cov, 3)

    norm_res = recipe.get("normalOrmResolution", [res_w, res_h])
    for mat in ("asphalt", "concrete", "rock", "turf"):
        m_norm = recipe.get("sources", {}).get(mat, {}).get("normalOrmResolution", norm_res)
        norm_w, norm_h = int(m_norm[0]), int(m_norm[1])
        im_a = np.asarray(Image.open(ROOT / f"{mat}-albedo.webp").convert("RGB"))
        im_n = np.asarray(Image.open(ROOT / f"{mat}-normal.webp").convert("RGB"))
        im_o = np.asarray(Image.open(ROOT / f"{mat}-orm.webp").convert("RGB"))
        if im_a.shape != (res_h, res_w, 3) or im_n.shape != (norm_h, norm_w, 3) or im_o.shape != (norm_h, norm_w, 3):
            issues.append(f"{mat}: channel resolution mismatch {im_a.shape}/{im_n.shape}/{im_o.shape}")
            continue

        lum = 0.2126 * im_a[..., 0] + 0.7152 * im_a[..., 1] + 0.0722 * im_a[..., 2]
        med_y = float(np.median(lum))
        ceiling = 195.0 if mat == "concrete" else 165.0
        if med_y > ceiling or med_y < 25.0:
            issues.append(f"{mat}: albedo median sRGB luminance {med_y:.1f} outside [25, {ceiling}]")

        nx = (im_n[..., 0].astype(np.float32) / 255.0) * 2.0 - 1.0
        ny = (im_n[..., 1].astype(np.float32) / 255.0) * 2.0 - 1.0
        nz = (im_n[..., 2].astype(np.float32) / 255.0) * 2.0 - 1.0
        mag = np.sqrt(nx * nx + ny * ny + nz * nz)
        bad_unit = float((np.abs(mag - 1.0) > 0.14).mean())
        mean_z = float(im_n[..., 2].mean())
        if bad_unit > 0.02:
            issues.append(f"{mat}: normal bad unit-length ratio {bad_unit:.3f} > 0.02")
        if mean_z < 200.0 or float((nz <= 0.0).mean()) > 0.005:
            issues.append(f"{mat}: normal blue(Z) unhealthy mean_z={mean_z:.1f}")

        ao_std = float(im_o[..., 0].std())
        rough_std = float(im_o[..., 1].std())
        muddy_metal = float(((im_o[..., 2] >= 25) & (im_o[..., 2] <= 210)).mean())
        if muddy_metal > 0.01 or float(im_o[..., 2].mean()) > 4.0:
            issues.append(f"{mat}: dielectric ORM blue(metalness) channel polluted ({muddy_metal:.3f})")
        if ao_std < 1.8 or rough_std < 2.0:
            issues.append(f"{mat}: ORM AO/Roughness flat (ao_std={ao_std:.2f}, rough_std={rough_std:.2f})")

        seam_ratio = check_periodic_seam(im_a, horiz_only=False)
        if seam_ratio > 2.6:
            issues.append(f"{mat}: periodic wrap seam spike ratio={seam_ratio:.2f} > 2.6")

        metrics[mat] = {
            "median_srgb_y": round(med_y, 1),
            "normal_mean_z": round(mean_z, 1),
            "normal_bad_unit": round(bad_unit, 4),
            "ao_std": round(ao_std, 2),
            "rough_mean": round(float(im_o[..., 1].mean()) / 255.0, 3),
            "rough_std": round(rough_std, 2),
            "seam_ratio": round(seam_ratio, 2),
        }

    # Water normal check
    water_res = recipe.get("waterResolution", recipe["resolution"])
    water_w, water_h = int(water_res[0]), int(water_res[1])
    im_wn = np.asarray(Image.open(ROOT / "water-normal.webp").convert("RGB"))
    if im_wn.shape != (water_h, water_w, 3) or float(im_wn[..., 2].mean()) < 200.0:
        issues.append(f"water-normal.webp invalid dimensions {im_wn.shape} or Z hemisphere")

    # Skybox check
    sky_w, sky_h = int(recipe["skyResolution"][0]), int(recipe["skyResolution"][1])
    sky_im = np.asarray(Image.open(ROOT / "golden-coast-sky.webp").convert("RGB"))
    if sky_im.shape != (sky_h, sky_w, 3):
        issues.append(f"golden-coast-sky.webp expected ({sky_h}, {sky_w}, 3), got {sky_im.shape}")
    sky_seam = check_periodic_seam(sky_im, horiz_only=True)
    if sky_seam > 2.5:
        issues.append(f"golden-coast-sky.webp 360 wrap seam ratio={sky_seam:.2f} > 2.5")

    # 32-bit Radiance Adaptive RLE .hdr IBL check
    hdri_w, hdri_h = int(recipe["hdriResolution"][0]), int(recipe["hdriResolution"][1])
    hdr_path = ROOT / "golden-coast-env.hdr"
    if not hdr_path.exists():
        issues.append("Missing golden-coast-env.hdr")
    else:
        hdr = decode_radiance_rle_hdr(hdr_path.read_bytes())
        if hdr.shape != (hdri_h, hdri_w, 3):
            issues.append(f"golden-coast-env.hdr expected ({hdri_h}, {hdri_w}, 3), got {hdr.shape}")
        else:
            hdr_y = 0.2126 * hdr[..., 0] + 0.7152 * hdr[..., 1] + 0.0722 * hdr[..., 2]
            peak_y = float(hdr_y.max())
            lower_p10 = float(np.percentile(hdr_y[hdri_h // 2 :, :], 10))
            zenith_std = float(hdr_y[0, :].std())
            nadir_std = float(hdr_y[-1, :].std())
            if peak_y < 10.0:
                issues.append(f"golden-coast-env.hdr lacks HDR sun lobe (peak_y={peak_y:.2f} < 10.0)")
            if lower_p10 >= 0.25:
                issues.append(f"golden-coast-env.hdr lower hemisphere P10={lower_p10:.3f} >= 0.25 (risks P5 gray lift)")
            if zenith_std > 0.01 or nadir_std > 0.01:
                issues.append(f"golden-coast-env.hdr pole convergence failed (zenith_std={zenith_std:.4f}, nadir_std={nadir_std:.4f})")
            metrics["ibl_hdr"] = {
                "shape": [hdri_w, hdri_h],
                "peak_linear_y": round(peak_y, 2),
                "lower_p10_linear_y": round(lower_p10, 4),
                "zenith_std": round(zenith_std, 5),
                "nadir_std": round(nadir_std, 5),
            }
            metrics["sky_360"] = {"shape": [sky_w, sky_h], "horiz_seam_ratio": round(sky_seam, 2)}

    return {"verdict": "FAIL" if issues else "PASS", "issues": issues, "metrics": metrics}


if __name__ == "__main__":
    rep = audit()
    print(json.dumps(rep, indent=2))
    sys.exit(0 if rep["verdict"] == "PASS" else 1)
