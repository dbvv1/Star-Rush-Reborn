# Star-Rush-Reborn · 3A 海岸竞速重做架构与资产管线方案（Phase 1 + Leapfrog 1/2 落地基线）

对齐 [`a1dbv/domains/game-dev/assets/nano-banana-3a-pipeline.md`](https://github.com/dbvv1/a1dbv/blob/main/domains/game-dev/assets/nano-banana-3a-pipeline.md)（Wave AAA-1）、`09-web-rendering-and-pipelines.md`（Wave AAA-2 七大支柱与 `AAA-Web3D-Blind-Rubric-v2` 反玩具 `<= 4.0/10` 强否决门禁）与 `06-indie-roadmap.md`（Wave AAA-3 离线准入门禁 `tools/audit_aaa_rebuild_and_pipeline_gate.py`）。

## 1. 已落地资产管线与玩具几何清零清单（Zero-Toy Takeover）

| 旧版玩具资产缺陷 | 已落地 3A 替换资产（`/road` `coast-island-v1`） | 许可与来源 |
|---|---|---|
| 敞篷积木车 + 球头火柴人驾驶员 + 悬浮圆锥对手头顶标（`peerMarkers`） | Khronos `CarConcept` 高精度宽体 GT3 闭舱超跑（`37,116` tris `carpaint` 保留 CAD 缝线与顺滑翼子板曲率 + `6,688` tris 曲面天空菲涅尔 `carglass` + `13,547` tris `carcarbon` 含 24×17 NACA 深弯度天鹅颈 GT3 碳纤维尾翼/Gurney 襟翼/18mm 端板/封闭轮拱内衬/固定金色卡钳 + `±0.755m` 轮毂中心 `w_scale = 0.56` 齐平翼子板 `9,663` tris 多辐凹面锻造轮毂与 `3,824` tris 96 段旋转成形 330mm 光头胎 + 自发光贯穿式 LED 尾灯刃/头灯日行灯），`headNode` 与 `peerMarkers` 彻底清零（0 三角形） | `CC-BY-4.0`（© 2024 Darmstadt Graphics Group GmbH / Eric Chadwick，已物理剥离 `License Plate` 与 `InteriorSteeringEmblem` 商标节点） |
| 球体堆积樱花树/松树与糖果色方块商铺 | Poly Haven `pine_sapling_small`（`9,164` tris，`[::7]` 扫描松针密度提升 2.6 倍）配多层 `shrub_02`（`4,159` tris）与 `shrub_03`（`1,860` tris）海岸黑松/灌木群落及建筑混凝土立面 | `CC0-1.0`（Poly Haven + 原创程序化） |
| 起点紫色圆管拱门 + 被镜头裁顶的 `s = 0` 龙门架 | 前移至起跑格正前方 `s = +7.8m` 的 16.7m 全跨度四弦铝合金空间桁架 FIA 计时龙门架 + 五联红绿起跑信号灯组，完整框住四车发车阵列 | `CC0-1.0` |
| 42 顶点低模折面礁石块与漂浮海面巨型薄板 | Poly Haven 摄影测量海岸断崖 `coastal_cliff_01`（`34,136` tris）、`namaqualand_cliff_01`（`15,517` tris）、`rock_face_01`（`7,529` tris）与闭合背衬 `rock_09`（`6,881` tris），深扎至 `y = -2.35m` 路堤与 `y = -3.1m` 岬角礁盘群落 | `CC0-1.0`（Poly Haven） |
| 无纹理纯色地面、皮革凸起法线与多边形白斑海面 | Gemini 3 Nano Banana 2K 母版（右下角水印羽化自愈 + 环面 $C^1$ 消缝 + 小半径高频线性去光）派生 `512×512` 碎玄武岩骨料无损 `VP8L` 法线/ORM（`bad_unit = 0.0000`，`uv1 = uv`）+ 三段样条路肩裙边片元级 `Height-Winner Splatmap`（`exp((h_i-maxH)/0.085)`，彻底消除 25m 粗三角网色块）+ 自定义 GLSL 解析梯度多向太平洋涌浪/水深散射/落日碎金高光海面（零同心圆环、零掠射白雾、零水下三角网穿透） | `CC0-1.0` |

## 2. Worker 预算释放、Physical PBR + 32-bit Radiance `.hdr` IBL 与全岛掠射阴影

1. **Worker 旁路包 Gzip 流式透明解压（释放 `~2.55 MiB` 预算）**：`build.mjs` 对旁路实验包 `/rapier/comparison.js`（裸长 `4.92 MB`）采用构建期 `gzipSync(level=9)` + 运行时 `DecompressionStream('gzip')` 流式响应（100% 兼容 `/rapier/` 路由与 `HEAD`/`405` 守卫），在翻倍升级超跑/断崖/黑松几何精度与 `512×512` 无损法线图后，`worker/index.js` 总体积仍严控在 **`8.74 MiB < 10.0 MiB`**。
2. **真 32-bit Radiance `.hdr` 环境光、世界太阳锁死与全岛一致掠射阴影**：`golden-coast-env.hdr`（`512×256` Adaptive RLE RGBE，`flipY = true` + `HalfFloatType`，峰值 `26.37`，下半球 `P10 = 0.0011`）喂入 `PMREMGenerator`；全景天空（`yaw = 1.0472`）、HDRI 太阳核与世界坐标 `DirectionalLight`（`(-0.2214, +0.2120, -0.9519)`）余弦锁死（`cos_sun = 0.99999 >= 0.98`）；高空俯瞰机位（`coast-full-bend`）采用覆盖全岛的 `680×550m` 正交阴影盒（`radius = 1.35`）消除局部暗圆斑截断，四机位 `sRGB P5 = 8.2..26.8 <= 28`、`P95 - P5 = 141.8..225.3 >= 120`。
3. **主机级双列低矮横向边缘 HUD**：桌面端 `#game.road-driving .speed` 采用 `277×65 px` 双列紧凑遥测子网格（`bottom: 8px; right: 10px`），零原生 `<select>` 暴露且不遮挡中央行车线与竞争车辆。

## 3. Phase 2/3（Round #5 `AAAM v2` + WebGL2 HDR 后处理与载荷视觉化已落地）

1. **`AAAM v2` 16-bit 八面体法线与原生摄影测量 `TEXCOORD_0` UV 管线**：对齐 `a1dbv` Wave AAA-4，废除 `CarConcept` 体素抽稀（提升至 `47,255` tris `carpaint` + `9,888` tris `carglass` + 独立 `664` tris CAD `car_lamps` 灯腔 + `480` tris `car_rotor_l/r` 通风刹车盘），以 16-bit 八面体单位法线消除 8-bit 清漆反射阶梯；完整保留 Poly Haven `coastal_cliff_01`（`58,135` tris）、`namaqualand_cliff_01`（`22,960` tris）、`rock_face_01`（`10,129` tris）与 `rock_09`（`8,574` tris）原生 `uint16` `TEXCOORD_0` 展开 UV。
2. **WebGL2 16-bit 浮点 HDR 后处理（深度重建螺旋 SSAO + 高阈值选择性 Emissive Bloom + 亚像素 FXAA）与车底接触 AO**：采用 `HalfFloatType` 线性帧缓冲与 `DepthTexture`，10-tap 螺旋 Vogel 视空间深度法线重建 SSAO 仅作用于间接光暗缝（不压暗直射高光）；高阈值（`1.68` 线性亮度）双通高斯 Bloom 仅对 HDR 贯穿尾灯刃、氙气头灯、尾灯速度拖影、炽热刹车盘及浪脊碎金触发光学泛光；配合随跳跃高度调制的车底四轮接触斑软遮蔽（`contact-ao`）彻底根除悬浮感。
3. **240Hz 载荷物理视觉化**：高速与重刹下延伸贯穿式红宝石尾灯丝带拖影（`tailtrail`），重刹入弯按热流积分点亮通风刹车盘暗红-橙金炽热辉光（`carrotor`），高滑移角/过弯极限生成三平面交叉体积气溶胶漂移胎烟（`driftsmoke`，彻底替换旧版青色球体粒子）。
