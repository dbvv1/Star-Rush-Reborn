# Star-Rush-Reborn 3A 海岸竞速彻底重做方案（对齐 `a1dbv` Wave AAA-1）

> 依据：`a1dbv/domains/game-dev/assets/nano-banana-3a-pipeline.md`、`09-web-rendering-and-pipelines.md`、`assets/materials.md`、`assets/3d.md` 及 `hub_collab` `aaa1-nano-banana-pipeline-and-redlines`。

## 1. 旧版玩具感病灶诊断与清零裁定

旧版虽通过工程单测，但在真实追尾机位下存在四类典型玩具级视觉缺陷（按 `a1dbv` 反玩具盲评红线均属 `<= 4.0/10 FAIL` 项）：
1. **球头火柴人敞篷玩具车（`racer.js`）**：用 `box` 叠积木车身、`ball` 拼大头娃娃与圆棒手臂，无封闭玻璃座舱与双层车漆反射。
2. **球体堆积植被与紫色圆管起跑门（`scenery.js` & `race.js`）**：`cherry()` 用 10 个粉红球体充当树冠，`pine()` 用 3 个绿球体叠树，起跑线使用紫色圆管加悬浮圆球。
3. **无纹理顶点色平涂地表与海面盒**：柏油路、混凝土路缘/护栏、海岸礁石与草坡均无切线空间法线、微湿粗糙度与腔体 AO 贴图；海面仅为单一顶点色扁盒。
4. **假 `128×64` 8-bit 线性渐变环境贴图（`render-three-island.js`）**：缺乏 32-bit HDR 太阳圆盘辐射度（HDR Sun Lobe），导致金属与清漆高光扁平发灰。

## 2. 解耦重做架构：锁死 `120 Hz` 模拟内核与历史探针契约

为确保彻底重做表现层的同时**零回归通过全部 296+ 项单测与确定性物理回放**：
- **权威模拟与历史探针零侵入**：`engine.js`、`circuit.js`（固定 SHA-256 `3ffe538e...`）、`road-vehicle-core.js`、`handling.js`、`racer.js`、`scenery.js`、`race.js` 保持原字节不变，100% 兼容 `tests/scene-authoring.mjs` 离线探针、`experiments/rapier-road-comparison`、`/legacy` 与 `?scene=baseline` 回退入口。
- **公路默认（`/road` `coast-island-v1`）表现层彻底接管**：
  1. **资产层（`assets/pbr-coast/` + `tools/nano_banana_aaa_pipeline.py` + `pbr-coast-assets.mjs`）**：通过 Gemini 3 Nano Banana 原生生成黄金时刻海岸超跑 3A Target Look、无缝母版与 360° 天空母版，`derive_pbr.py` 自动输出周期无缝 `512×512` `asphalt`、`concrete`、`rock`、`turf` 贴图族（`Albedo sRGB` + 无损 `VP8L` `OpenGL +Y Normal` + 无损 `VP8L` 原生 `ORM [R=Cavity AO, G=Micro-Wet Roughness, B=Metalness=0]`）、`512×512` 无损 `VP8L` 多向涌浪海面法线 `water-normal.webp`、`2048×1024` 黄金时刻太平洋海平线 360° 全景天空 `golden-coast-sky.webp` 与 `512×256` 标准 **32-bit Radiance Adaptive RLE `golden-coast-env.hdr`**（满足天顶/天底余弦极点收敛与线性跨缝闭合，构建期强校验 `VP8L` 与 `#?RADIANCE` 容器头）。
  2. **几何与场景重构层（`aaa-coast-world.js`）**：在 `/road` `coast-island-v1` 启动时淘汰全部玩具几何：
     - **封闭座舱中置超跑（Closed-Cockpit GT Supercar）**：18 点平滑截面 × 16 站位流线型曲面车身（`carpaint` 双层清漆）、独立介电质熏黑全景玻璃座舱（`carglass` `metalness=0, ior=1.54` 锐利天空菲涅尔反射，彻底移除球头火柴人，`headNode` 置为 0 三角面姿态锚点）、独立碳纤维空气动力学套件（`carcarbon` 前风刀、侧裙、6 鳍片文丘里扩散器、天鹅颈尾翼、烧蓝钛合金排气）、LED 投射头灯与贯穿式尾灯带，配外露式 10 辐锻造轮毂、通风钢制刹车盘与金色六活塞卡钳（同步覆盖玩家、3 名金属车漆 AI 对手与最佳幽灵车）。
     - **多层次三维植物冠层与海岸混凝土/雪松港湾建筑群**：以非球体、非扁平圆锥的多瓣有机三维植物冠层重构海岸黑松（`cherry0..2`）、山脊扁柏（`pine`）、灌木与棕榈；将港湾商业街（`coast-town-shop-*`）、看台、维修站、别墅、`street.glb`、路标与路边锥桶/粉色路障全面重构为日本太平洋海岸清水混凝土、炭化雪松木格栅、深岩板屋顶、公路镀锌 W 型钢护栏与里程桩，并将 `k=0` 紫色圆管拱门重做为四弦空间铝合金桁架赛事计时龙门架。
  3. **Physical PBR + 32-bit Radiance `.hdr` PMREM IBL 渲染层（`render-three-island.js`）**：
     - High/Medium 档采用零额外依赖的 Radiance Adaptive RLE `.hdr` 原生解码器（单测中与 Three.js `r186` 官方 `HDRLoader.parse()` 逐像素对齐校验）直解 `golden-coast-env.hdr`（`HalfFloatType, LinearSRGBColorSpace, flipY: true`）送入 `PMREMGenerator.fromEquirectangular()` 生成预滤波环境光，配合 `THREE.ACESFilmicToneMapping` 与黄金时刻低仰角暖阳 `2048²` 软阴影（彻底规避已弃用的 `RGBELoader`、2D Canvas 预乘 Alpha 尾数污染及 `vm.runInNewContext` 模块导入限制）。
     - 超跑车身采用 `THREE.MeshPhysicalMaterial`（`clearcoat: 1.0, clearcoatRoughness: 0.045`），深色座舱玻璃与金属漆面在同一物理双层 BRDF 下呈现锐利菲涅尔天空高光；海面采用 `MeshPhysicalMaterial` + 动态滚动海浪法线呈现黄金时刻波光反射；路面绑定样条对齐 UV、路缘/礁石/草坡绑定主轴三平面 UV，并同时挂载 `uv` 与 `uv1` 零额外缓冲开销驱动 `Albedo + Lossless Normal + ORM (Roughness + AO)` 完整 PBR 材质。
     - Low 档严格维持 `MeshLambertMaterial` + 贴地接触阴影快速路径，保证高/中/低三档单调性能预算与帧率滞回治理。

## 3. 曝光、黑电平与反发灰门禁（对齐 `a1dbv` 第 9 批教训）

- **色彩空间与无损线性铁律**：仅 `Albedo` 与背景天空球设 `SRGBColorSpace`（背景球 `toneMapped: false` 防止二次色调压缩）；`Normal`、`ORM` 强制无损 `VP8L` 并设 `NoColorSpace`；`.hdr` 解码为线性 `HalfFloatType`。
- **黑电平与对比度红线**：`.hdr` 下半球 10% 分位线性辐射度锁在 `< 0.22`，配合 `ACESFilmicToneMapping` 确保实机截图暗部 `P5 <= 28/255`、明暗跨度 `P95 - P5 >= 130/255`，零品红破图、零全黑死块。

## 4. 三阶段推进矩阵

| 阶段 | 核心目标 | 验收门禁 |
|---|---|---|
| **Phase 1（本轮落地）** | 对齐 `a1dbv` 确立黄金时刻海岸超跑 Target Look；建妥 `assets/pbr-coast/` 零手修 PBR / 32-bit `.hdr` 派生与校验管线；在 `/road` 落地首批 PBR 材质、`HDRLoader` PMREM IBL、封闭座舱超跑、海岸黑松与赛事龙门架 | `verify_pbr.py` + `nano_banana_aaa_pipeline.py --selftest` + `npm run build` + `npm test` 全绿 + RTX 5070 60FPS 实拍 + 严苛 3A 盲评 |
| **Phase 2（下一里程碑）** | 深化海岸分段模块化悬崖/防波堤/隧道口地标几何、PBR 路面动态轮胎橡胶沉积与路肩积水反射、车头投射光锥与尾灯运动拖影、多品种海岸层次植被 GPU Instancing | RTX 5070 60FPS + 多机位对标 Forza Horizon 盲评 ≥8.5 |
| **Phase 3（收官里程碑）** | 强化悬架载荷转移/漂移体积胎烟/刹车盘红热反馈、速度感动态相机、空间声学混音与主机级精简无遮挡 HUD，完整实证回传 `a1dbv` | 全链路 3A 盲评 ≥9.0 + `hub_collab` 反哺 `a1dbv` |
