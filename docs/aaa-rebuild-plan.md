# Star-Rush-Reborn · 3A 海岸竞速重做架构与资产管线方案（Phase 1 资产基线与 Phase 2 渲染跃迁架构）

对齐 [`a1dbv/domains/game-dev/assets/nano-banana-3a-pipeline.md`](https://github.com/dbvv1/a1dbv/blob/main/domains/game-dev/assets/nano-banana-3a-pipeline.md)（Wave AAA-1）、`09-web-rendering-and-pipelines.md`（Wave AAA-2 七大支柱与 `AAA-Web3D-Blind-Rubric-v2` 反玩具 `<= 4.0/10` 强否决门禁）与 `06-indie-roadmap.md`（Wave AAA-3 离线准入门禁 `tools/audit_aaa_rebuild_and_pipeline_gate.py`）。

## 1. Phase 1 已落地资产管线与玩具几何清零清单（Zero-Toy Takeover）

| 旧版玩具资产缺陷 | Phase 1 已落地替换资产（`/road` `coast-island-v1`） | 许可与来源 |
|---|---|---|
| 敞篷积木车 + 球头火柴人驾驶员 + 悬浮圆锥对手头顶标（`peerMarkers`） | Khronos `CarConcept` 顺滑法线双色金属清漆闭舱超跑（`15,491` tris `carpaint` + `3,897` tris 天空渐变菲涅尔 `carglass` + `6,955` tris `carcarbon` 含 NACA 翼型天鹅颈 GT3 碳纤维尾翼/扩散器/固定卡钳 + `±0.936m` 齐平轮距 `7,795` tris 多辐锻造轮毂/通风刹车盘），`headNode` 与 `peerMarkers` 彻底清零（0 三角形） | `CC-BY-4.0`（© 2024 Darmstadt Graphics Group GmbH / Eric Chadwick，已物理剥离 `License Plate` 与 `InteriorSteeringEmblem` 商标节点） |
| 球体堆积樱花树/松树与糖果色方块商铺 | Poly Haven `pine_sapling_small`（`4,075` tris）树干枝条配多层 `shrub_02`（`4,159` tris）与 `shrub_03`（`1,860` tris）海岸针叶/灌木群落及建筑混凝土立面 | `CC0-1.0`（Poly Haven + 原创程序化） |
| 起点紫色圆管拱门 + 悬空彩球 | 16.7m 全跨度纤细镂空四弦铝合金空间桁架龙门架（`0.038m` 弦杆，`1.65m` 通透跨距）+ 中置下挂紧凑 FIA LED 起跑信号舱 | `CC0-1.0` |
| 42 顶点低模折面礁石块（`rock_largeA`）混入草地网格 | Poly Haven 摄影测量海岸断崖 `coastal_cliff_01`（`19,160` tris）、`namaqualand_cliff_01`（`9,977` tris）、`rock_face_01`（`4,823` tris）与闭合背衬 `rock_09`（`4,086` tris），`+Z` 扫描面经 `atan2` 严格朝向赛道与海湾且采用连续斜向三维 UV 投影消除跨轴撕裂 | `CC0-1.0`（Poly Haven） |
| 无纹理纯色地面与有损法线/多边形白斑海面 | Gemini 3 Nano Banana 2K 母版（先做右下角水印羽化自愈再过环面 $C^1$ 消缝与小半径线性去光）派生 `512×512` Albedo + `256×256` 2-LSB 无损 `VP8L` OpenGL 法线/ORM（`bad_unit = 0.0000`，`uv1 = uv`），配 `MeshPhysicalMaterial` `specularIntensity` 掠射角 $f_{90}$ 菲涅尔限幅与 `164×164` 无混叠海面 | `CC0-1.0` |

## 2. Physical PBR + 32-bit Radiance `.hdr` PMREM IBL 与主机级边缘 HUD

1. **色调映射、掠射菲涅尔标定与实时软阴影**：`THREE.ACESFilmicToneMapping`（`exposure = 1.18`），`THREE.PCFShadowMap` `2048×2048` 软阴影；针对低仰角落日逆光赛道与远海掠射角（$\cos\theta \to 0$ 时标准 Schlick 菲涅尔 $f_{90} \to 1.0$ 引发泛白），将 `asphalt` 与 `sea` 升为 `MeshPhysicalMaterial` 并用 `specularIntensity`（`0.24` / `0.56`）与暖金高光色标定，四机位全部通过 `target-look` 光度门禁（`sRGB P5 = 5.8..27.3 <= 32`，`P95 - P5 = 174.1..219.1 >= 110`）。
2. **真 32-bit Radiance `.hdr` 环境光与世界太阳锁死**：`golden-coast-env.hdr`（`512×256` Adaptive RLE RGBE，`flipY = true` + `HalfFloatType`，峰值 `26.37`，下半球 `P10 = 0.0011 < 0.05`）喂入 `PMREMGenerator`；背景全景球（`yaw = 1.0472`）、HDRI 太阳核与世界坐标 `DirectionalLight` 三者余弦锁死（`cos_sun = 0.99999 >= 0.98`）。
3. **主机级双列低矮横向边缘 HUD（盲评 C5 已 PASS）**：桌面端 `#game.road-driving .speed` 采用双列紧凑遥测子网格（实测 `277×65 px`，贴合右下底边 `bottom: 8px; right: 10px`），完整保留换挡灯带、转向/抓地力、油门/刹车与二维摩擦圆 G-G 仪且零原生 `<select>` 泄漏。

## 3. Phase 2（`ms_mxhmirad_107f`）根因架构跃迁清单（突破 10-Float 无 UV 顶点色管线天花板）

经严苛对标 Forza Horizon / Gran Turismo 的独立盲评实证，旧版 `engine.js` 的 **10-float 无 UV 顶点色 `sourceData` 管线**（`[px, py, pz, nx, ny, nz, r, g, b, gloss]`）会剥离外部 3D 资产原有的烘焙 UV 贴图与植被 Alpha 镂空叶片，形成 `~5.2/10` 架构天花板。Phase 2 直接在 `render-three-island.js` 执行以下三项根因重构：

1. **原生保留 glTF UV 与烘焙 PBR/Alpha-Cutout 贴图通道**：扩展 `AAAM v2` / Three.js `BufferGeometry` 支持原生 `uv` + `tangent` 与紧凑纹理图集，为 `CarConcept` 恢复车门缝线法线/灯具自发光贴图/锻造轮毂细节，为海岸岩壁与松树恢复摄影测量原生 UV 烘焙贴图及 `alphaTest: 0.45` 针叶簇镂空卡。
2. **高密样条地形裙边替代旧版 `scenery.js` 粗三角网（`landscapeNode`）**：在 `/road` `coast-island-v1` 下停用旧版 `~25m` 粗 Delaunay 顶点色地形网格（彻底消除起跑区左路肩粗三角形色块过渡），改用沿赛道样条连续向外延展至海平面以下的高密高度场与片元着色器高度混合（Height-Lerp Splatmap：湿礁石/海滩砾石/海岸草甸）。
3. **片元级多倍频 Gerstner/FFT 海浪着色器与选择性后处理管线**：将平铺法线海面升级为自定义 GLSL 多尺度涌浪 + 水深吸收 + 落日碎金高光着色器，并接入选择性 `Bloom`（仅作用于太阳高光火花与超跑 LED 尾灯刃）与间接光 `GTAO`。
