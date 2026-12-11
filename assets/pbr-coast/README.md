# 黄金时刻海岸竞速 PBR 材质族、32-bit Radiance `.hdr` IBL 与高精度 3D 资产包（`assets/pbr-coast`）

本目录承载 `Star-Rush-Reborn` 3A 彻底重做（Phase 1）的首批物理材质族、360° 全景天空、32-bit Radiance Adaptive RLE `.hdr` 环境光以及经许可核实的高精度超跑/海岸岩壁/植被三维网格包，严格对齐 [`a1dbv/domains/game-dev/assets/nano-banana-3a-pipeline.md`](https://github.com/dbvv1/a1dbv/blob/main/domains/game-dev/assets/nano-banana-3a-pipeline.md)、`assets/materials.md` 与 `09-web-rendering-and-pipelines.md`（Wave AAA-1 & Wave AAA-2）的离线物理门禁。

## 来源、生成配方与许可核实

- **Nano Banana PBR/HDRI 上游母版（`source/nb-*.webp`，`CC0-1.0`）**：由项目作者使用 **Gemini 3 Nano Banana** 原生生成黄金时刻海岸超跑 Target Look、360° 天空母版与四类海岸材质母版（生成提示词、SHA-256 指纹与物理参数完整记录于 [`recipe.json`](recipe.json)），在入库前经无水印内裁与二维环形余弦跨边融合处理为无缝母版。
- **确定性物理贴图与 Radiance `.hdr` 派生（`derive_pbr.py`，`CC0-1.0`）**：
  1. **线性光周期去光影（Linear Periodic Delighting）**：先解码至线性 Rec.709 光空间消除低频径向光斑并钳位至介电质真实反照率区间（`asphalt Y ∈ [0.024, 0.118]`、`concrete Y ∈ [0.14, 0.46]`、`rock Y ∈ [0.028, 0.215]`、`turf Y ∈ [0.042, 0.235]`），输出 `512×512` `*-albedo.webp`。
  2. **同源无损法线与 ORM 打包（`*-normal.webp` / `*-orm.webp`，严格 `VP8L` 无损块）**：从同一连续碎石/岩层高度场用周期 Scharr 算子导出 `256×256` **OpenGL（`+Y`）切线空间单位法线**，并将腔体环境光遮蔽（`R = Cavity AO`）、微湿/轮迹抛光粗糙度（`G = Micro-Wet Roughness`）与零金属度（`B = 0`）打包为无损 `VP8L` WebP（运行时统一走 `THREE.NoColorSpace`、`uv1 = uv` 零拷贝绑定 + 16× 各向异性过滤，确保单文件 Worker 包体严格控制在 `< 10 MiB`）。
  3. **360° 黄金时刻太平洋天空与 32-bit Radiance Adaptive RLE `.hdr` IBL（`golden-coast-sky.webp` / `golden-coast-env.hdr`）**：输出带深海蓝宝石海平线与落日金辉水道的 `2048×1024` 背景全景球（`yaw = 1.0472` 对齐西北偏北海岬落日方位）及经水平方位镜像对齐（消除 `SphereGeometry(BackSide)` 与 `PMREMGenerator.fromEquirectangular` 之间的顺/逆时针 `u` 映射反向）的 `512×256` 标准 **32-bit Radiance Adaptive RLE `.hdr`** 高动态范围环境图（太阳核线性峰值辐射度 `26.37 >= 18.0`、下半球 `P10 = 0.0011 < 0.05`、极点 `std = 0`，与主方向光三维向量夹角余弦 `0.99999 >= 0.98`）。
- **高精度超跑与海岸摄影测量悬崖/镂空针叶松/灌木三维网格及烘焙图集（`aaa-meshes.bin` / `cliff-*.webp` / `foliage-*.webp`）**：
  1. **Poly Haven 摄影测量海岸悬崖烘焙贴图与 Gemini 3 Nano Banana 原生 RGBA 海岸黑松针叶簇镂空图集（`CC0-1.0` 公有领域）**：`coastal_cliff_01`（`48,350` tris 原生 `TEXCOORD_0` UV）与 `rock_cliff_02`（`namaqualand_cliff_01`，`19,779` tris 原生 UV）直接绑定 `cliff-albedo.webp` 摄影测量烘焙图集与无损 `VP8L` 法线/ORM；`pine_tree_cc0`（`4,374` tris 完整枝卡 + Nano Banana `source/nb-pine-bough.webp` 海岸黑松放射针叶扇面）、`shrub_02`（`3,882` tris）与 `shrub_03`（`2,237` tris）保留 100% 原始 UV 并绑定 `foliage-albedo.webp`（`512×512` 无损 `VP8L` RGBA 镂空图集，`alphaTest = 0.42` + `alphaToCoverage` + 树冠迎光透射散射），彻底消除旧版球体树与实心三角面团块感。
  2. **Khronos `CarConcept` 高精度闭舱超跑、天鹅颈碳纤维尾翼与多辐锻造轮毂/通风刹车盘总成（`CC-BY-4.0`）**：`car_paint`（`15,491` tris 顺滑 Class-A 双色金属清漆车身与灯具）、`car_glass`（`3,897` tris 高菲涅尔反射全景曲面座舱）、`car_carbon`（`6,955` tris 空气动力扩散器/金色固定卡钳/NACA 翼型天鹅颈 GT3 尾翼）及 `car_wheel_l/r`（各 `7,795` tris 轮毂刹车盘 + `504` tris 宽胎，右侧由 `aaa-meshes-runtime.mjs` 运行时无损镜像展开）；版权归属 `© 2024 Darmstadt Graphics Group GmbH (Model & textures by Eric Chadwick)`，已在离线构建阶段显式剔除 `License Plate` 与 `InteriorSteeringEmblem` 商标节点，并在 [`LICENSE.txt`](LICENSE.txt) 与构建产物头部完整保留 `CC-BY-4.0` 署名。

## 重建与离线物理审计命令

```bash
python3 assets/pbr-coast/derive_pbr.py
python3 assets/pbr-coast/prepare_aaa_meshes.py
python3 assets/pbr-coast/verify_pbr.py
python3 tools/nano_banana_aaa_pipeline.py --selftest
python3 tools/audit_aaa_rebuild_and_pipeline_gate.py --selftest
```
