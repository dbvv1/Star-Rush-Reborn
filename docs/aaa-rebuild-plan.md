# Star-Rush-Reborn · 3A 海岸竞速重做架构与资产管线方案（Phase 1 交付基线）

对齐 [`a1dbv/domains/game-dev/assets/nano-banana-3a-pipeline.md`](https://github.com/dbvv1/a1dbv/blob/main/domains/game-dev/assets/nano-banana-3a-pipeline.md)（Wave AAA-1）、`09-web-rendering-and-pipelines.md`（Wave AAA-2 七大支柱与 `AAA-Web3D-Blind-Rubric-v2` 反玩具 `<= 4.0/10` 强否决门禁）与 `06-indie-roadmap.md`（Wave AAA-3 离线准入门禁 `tools/audit_aaa_rebuild_and_pipeline_gate.py`）。

## 1. 彻底清除旧玩具几何清单（Zero-Toy Takeover）

| 旧版玩具资产缺陷 | Phase 1 彻底替换方案（`/road` `coast-island-v1`） | 许可与来源 |
|---|---|---|
| 敞篷积木车 + 球头火柴人驾驶员 + 悬浮圆锥对手头顶标（`peerMarkers`） | Khronos `CarConcept` 顺滑法线双色金属清漆闭舱超跑（`15,491` tris `carpaint` + `3,897` tris 高菲涅尔 `carglass` + `6,955` tris `carcarbon` 含 NACA 翼型天鹅颈 GT3 碳纤维尾翼/扩散器/固定卡钳 + `±0.908m` 齐平轮距 `7,795` tris 多辐锻造轮毂/通风刹车盘），`headNode` 与 `peerMarkers` 彻底清零（0 三角形） | `CC-BY-4.0`（© 2024 Darmstadt Graphics Group GmbH / Eric Chadwick，已剥离商标牌照节点） |
| 球体堆积樱花树/松树与糖果色方块商铺 | Poly Haven `pine_sapling_small`（`4,075` tris）写实海岸松树、`shrub_02`（`4,159` tris）与 `shrub_03`（`1,860` tris）有机灌木群落及暖砂岩/深色清水混凝土/雪松百叶海岸建筑群 | `CC0-1.0`（Poly Haven + 原创程序化） |
| 起点紫色圆管拱门 + 悬空彩球 | 16.6m 全跨度纤细镂空四弦银色铝合金空间桁架龙门架（`0.038m` 弦杆，`1.65m` 通透跨距）+ 中置下挂紧凑 FIA LED 起跑信号舱 | `CC0-1.0` |
| 42 顶点低模折面礁石块（`rock_largeA`）混入草地网格 | Poly Haven 摄影测量海岸断崖与海蚀柱 `coastal_cliff_01`（`19,160` tris）、`namaqualand_cliff_01`（`9,977` tris）、`rock_face_01`（`4,823` tris）与 `rock_09`（`4,086` tris），绑定 `rock` PBR 三贴图 | `CC0-1.0`（Poly Haven） |
| 无纹理纯色地面与平面死水/色块交错 | Gemini 3 Nano Banana 派生 `512×512` 磨损玄武岩柏油/混凝土/礁石/海岸草甸 Albedo + `256×256` 无损 `VP8L` OpenGL 法线 + ORM（`uv1 = uv`），剔除与海面穿插的旧版 `coastalShoreLayers` 白色平面带，配合 `164×164` 细分多尺度太平洋涌浪动态法线反射海面 | `CC0-1.0` |

## 2. Physical PBR + 32-bit Radiance `.hdr` PMREM IBL 渲染基线

1. **色调映射与全机位实时阴影**：`THREE.ACESFilmicToneMapping`（`exposure = 1.18`），`THREE.PCFShadowMap` `2048×2048` 软阴影（含 `coast-full-bend` 俯瞰机位 `highShadow` 远距悬崖/建筑/林木投射阴影）。
2. **真 32-bit Radiance `.hdr` 环境光与太阳方位镜像锁死**：`golden-coast-env.hdr`（`512×256` Adaptive RLE RGBE，经水平镜像修正 `SphereGeometry(BackSide)` 与 `PMREMGenerator` 顺逆时针 `u` 映射差异，下半球 `P10 = 0.0011 < 0.05`）生成预过滤 IBL；背景全景球（`yaw = 1.0472`）、HDRI 太阳核与主方向光三维方向向量严格同向（`cos_sun = 0.99999 >= 0.98`）。
3. **主机级低矮横向边缘 HUD**：桌面端 `#game.road-driving .speed` 采用横向紧凑三列网格（高度 `< 80px`，贴合右下底边 `bottom: 8px; right: 10px`），零原生表单泄漏、零遮挡右道对手超跑。
