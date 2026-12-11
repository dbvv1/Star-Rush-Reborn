# Star-Rush-Reborn S1 3A 海岸日落资产包（Blender 4.5.16 LTS + 4K HDRI + 2K PBR）

本目录承载 `Star-Rush-Reborn` S1 方案（彻底告别 `< 10 MiB` 单包压图自缚与 `BoxGeometry` 盒子街景）的独立静态按需加载 3A 资产，由 `build.mjs` 在构建期同步至 `dist/client/assets/s1/` 并通过 HTTP 静态路由流式提供。

## 资产清单、生成管线与许可核实

1. **Blender 4.5.16 LTS 无头建模与地形雕刻 GLB（`tools/build_s1_blender_world.py`、`tools/build_s1_blender_car.py`）**：
   - `runtime/s1-architecture.glb`（`CC0-1.0` 原创建模）：采用 Blender 4.5 `bmesh` + `Bevel` 倒角修改器 + 米制建筑 UV 展开导出，包含双层日式海岸町屋别墅（`Villa_Machiya_A`、`Villa_Coastal_B`，含石砌院落台基与围墙、瓦垄屋檐、椽木、内凹立体窗框与暖光室内玻璃、悬挑杉木阳台与格栅百叶）、海滨咖啡馆（`Cafe_Seaside_A`，含立体条纹遮阳篷与露台护栏）、海岬八角灯塔（`Harbor_Lighthouse`）、双面立体双柱镀锌钢弯道反光诱导牌（`Chevron_Sign_Left/Right`，彻底淘汰 2D 纸片箭头牌）、箱式空间桁架龙门架（`Start_Gantry_GT`）以及风姿虬劲的多枝干海岸黑松与常绿灌木簇（`Tree_CoastalPine_A/B`、`Shrub_Coastal_A`）。
   - `runtime/s1-coastal-peninsula.glb`、`runtime/s1-shore-sdf.png`（`1024×1024`）与 `runtime/s1-placements.json`（`CC0-1.0`）：基于全环 `1876.3m` 闭合赛道样条构建单网格平滑顶点权重海岸半岛，片元级按高度胜者 Splatmap 无锯齿融合海岸草甸、碎石路肩、分层岩壁与潮湿金色沙滩，彻底消除锯齿岸线、悬空落水建筑与鸟瞰遮挡断头，并驱动有机拍岸浪花泡沫。
   - `runtime/s1-supercar.glb`（`CC-BY-4.0`）：基于 Khronos `glTF-Sample-Assets` `Models/CarConcept`（`© 2024 Darmstadt Graphics Group GmbH`，模型与贴图作者 `Eric Chadwick`，已物理剥离 `License Plate` 与 `InteriorSteeringEmblem` 商标节点），在 Blender 4.5 中校准 glTF Y-up 轴向与轮毂中心原点，增补前后立体蜂窝进气格栅、碳纤维前铲、五鳍片后文丘里扩散器、双出倒角钛合金排气管、天鹅颈 NACA 翼型碳纤维尾翼、双透镜头灯与贯穿式红宝石尾灯刃、固定六活塞卡钳及独立转向/滚动轮毂宽胎总成。
2. **4K 日落 Radiance `.hdr` 环境光、Gemini 3 Nano Banana 2K 草甸与 Poly Haven 2K 物理 PBR 贴图组（`tools/compile_s1_pbr_hdri.py`）**：
   - `runtime/sunset-coast-4k.hdr`（`4096×2048` 32-bit Radiance Adaptive RLE `.hdr`）与 `runtime/sunset-sky-4k.webp`：源自 Poly Haven `kloppenheim_06_puresky`（`CC0-1.0`），锁死太平洋黄金时刻落日方位向量 `(-0.2214, +0.2120, -0.9519)`（`cos >= 0.999`），校准地平线暖雾衔接。
   - `runtime/s1-turf-{albedo,normal,orm}.webp`（`2048×2048`，法线与 ORM 无损 `VP8L`）：由 Gemini 3 Nano Banana 原生生成 2K 太平洋海岸草甸与野生三叶草正交无缝 Albedo 母版，自动去水印、周期余弦无缝融合并派生多尺度切线空间法线与腔体 AO/粗糙度。
   - `runtime/s1-{asphalt,cliff,plaster,rooftile,timber,sand,stone}-{albedo,normal,orm}.webp`（`2048×2048`，法线与 ORM 严格采用无损 `VP8L`）：源自 Poly Haven `CC0-1.0` 2K 扫描材质集（`asphalt_02`、`rock_face_03`、`painted_plaster_wall`、`roof_slates_02`、`wood_planks_dirt`、`coast_sand_01`、`castle_brick_02_white`），含微湿海岸柏油低粗糙度反光区校准。

## 本地重建命令

```bash
python3 tools/compile_s1_pbr_hdri.py
blender --background --python tools/build_s1_blender_world.py
blender --background --python tools/build_s1_blender_car.py
```
