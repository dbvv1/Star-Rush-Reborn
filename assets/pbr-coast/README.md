# 黄金时刻海岸竞速 PBR 材质族与 32-bit Radiance `.hdr` IBL 天空盒（`assets/pbr-coast`）

本目录承载 `Star-Rush-Reborn` 3A 彻底重做（Phase 1）的首批物理材质族、360° 全景天空与 32-bit Radiance Adaptive RLE `.hdr` 环境光资产，严格对齐 [`a1dbv/domains/game-dev/assets/nano-banana-3a-pipeline.md`](https://github.com/dbvv1/a1dbv/blob/main/domains/game-dev/assets/nano-banana-3a-pipeline.md)、`assets/materials.md` 与 `09-web-rendering-and-pipelines.md` 的离线物理门禁。

## 来源、生成配方与许可核实

- **上游母版（`source/nb-*.webp`）**：由项目作者使用 **Gemini 3 Nano Banana** 原生生成黄金时刻海岸超跑 Target Look、360° 天空母版与四类海岸材质母版（生成提示词、SHA-256 指纹与物理参数完整记录于 [`recipe.json`](recipe.json)），在入库前经无水印内裁与二维环形余弦跨边融合（Toroidal Cosine Cross-Blend）处理为无缝母版。
- **确定性物理派生（`derive_pbr.py`）**：
  1. **线性光周期去光影（Linear Periodic Delighting）**：先解码至线性 Rec.709 光空间做环形前缀和环境光归一化并钳位至介电质真实反照率区间（`asphalt Y ∈ [0.024, 0.118]`、`concrete Y ∈ [0.14, 0.46]`、`rock Y ∈ [0.028, 0.215]`、`turf Y ∈ [0.042, 0.235]`），严格保持 `R:G:B` 色度比，输出 `512×512` `*-albedo.webp`。
  2. **同源无损法线与 ORM 打包（`*-normal.webp` / `*-orm.webp`，严格 `VP8L` 无损块）**：从同一连续高频碎石/岩层高度场用周期 Scharr 算子导出 `512×512` **OpenGL（`+Y`）切线空间单位法线**（零低频水波纹、零块状采样网格），并将腔体环境光遮蔽（`R = Cavity AO`）、微湿/轮迹抛光粗糙度（`G = Micro-Wet Roughness`）与零金属度（`B = 0`）打包为无损 `VP8L` WebP（彻底规避有损 YUV 4:2:0 色度下采样导致的法线模长崩塌；运行时统一走 `THREE.NoColorSpace` + 16× 各向异性过滤）。
  3. **360° 黄金时刻太平洋天空与 32-bit Radiance Adaptive RLE `.hdr` IBL（`golden-coast-sky.webp` / `golden-coast-env.hdr`）**：输出带连贯远洋海平线与落日金辉水道的 `2048×1024` 背景全景球（`SRGBColorSpace, toneMapped: false`）及 `512×256` 标准 **32-bit Radiance Adaptive RLE `.hdr`** 高动态范围环境图（满足线性光 `±180°` 跨缝闭合、天顶/天底余弦极点收敛 `std = 0`、太阳核线性峰值辐射度 `>= 22.0` 及下半球 `P10 < 0.05`，经 Three.js `r186` 官方 `HDRLoader.parse()` 校验并在运行时直解为 `HalfFloatType` 送入 `PMREMGenerator.fromEquirectangular()`）。
- **许可**：本目录原创配方脚本与全部生成/派生资产均以 **CC0 1.0 Universal** 奉献至公有领域（见 [`LICENSE.txt`](LICENSE.txt)），零商业闭源/NC/ND/地域禁令污染，可自由商用与二次修改。

## 重建与离线物理审计命令

```bash
python3 assets/pbr-coast/derive_pbr.py
python3 assets/pbr-coast/verify_pbr.py
python3 tools/nano_banana_aaa_pipeline.py --selftest
```

修改任何材质粗糙度、法线强度、太阳辐射度或切换母版时，只改 `recipe.json` 并重跑上述命令，构建脚本 `pbr-coast-assets.mjs` 会自动按 SHA-256 与容器块类型（`VP8L` / `#?RADIANCE`）校验 `manifest.json` 并生成不可变内容哈希 URL。
