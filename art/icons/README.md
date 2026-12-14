# Frame Clipper 图标候选

九张图标由内置 ImageGen 分别生成。每张原图均为 1254 × 1254 RGBA，带透明背景。用户于 2026-11-29 选定 **A01 Aqua Glass**。

正式资源包括 [透明 PNG](approved/frame-clipper.png)、[Windows ICO](approved/frame-clipper.ico) 和 [资产校验清单](approved/manifest.json)。PNG 保留所选原图的完整字节。ICO 使用等比缩放，含 16、24、32、48、64、128、256 px 七层。Pillow 逐层比对像素及 alpha，Windows 10 通过 `LoadImageW` 加载并核对全部图层的实际尺寸和 32 位色深。可用 `python -B art/icons/build_approved.py --check` 复核。[Windows LoadImageW 文档](https://learn.microsoft.com/en-us/windows/win32/api/winuser/nf-winuser-loadimagew)

[九款图标对照](comparison.png) / [16 至 256 px 浅色与深色对照](size-check.png) / [完整提示词、生成文件和 SHA-256](candidates.json)

| 编号 | 方向 | 造型 |
| --- | --- | --- |
| [A01](originals/A01.png) | Aqua Glass | 蓝绿玻璃胶片与立体定位角 |
| [A02](originals/A02.png) | Aqua Glass | 双层玻璃取景框与四角标记 |
| [A03](originals/A03.png) | Aqua Glass | 蓝色胶片与琥珀色圆环 |
| [B01](originals/B01.png) | Millennium Mascot | 青色拟人胶片夹 |
| [B02](originals/B02.png) | Millennium Mascot | 橙色拟人弹簧剪接器 |
| [B03](originals/B03.png) | Millennium Mascot | 紫蓝独眼胶片盒 |
| [C01](originals/C01.png) | Retro Multimedia | 银色定位拨轮与蓝色胶片窗口 |
| [C02](originals/C02.png) | Retro Multimedia | 蓝色剪辑台、银色范围标记与琥珀播放头 |
| [C03](originals/C03.png) | Retro Multimedia | 银色场记板铰链与蓝色胶片 |

`previews/<编号>/` 保存 16、24、32、48、64、128 和 256 px 的透明 PNG。使用 Pillow 从原图等比缩放及合成对照。可用 `python -B art/icons/build_previews.py` 重建所有预览。

已抽查浅色和深色背景上的 16 至 64 px 实际尺寸。A03 的琥珀圆环、B02 的橙色轮廓和 C01 的银色拨轮在 16 px 仍可分辨。B01 的表情和 C02 的按键细节在该尺寸趋于合并，获选后可评估小尺寸优化。

制作采用 [SPEC.md 的图标规范](../../docs/SPEC.md#36-icon-与配套美术资源codex--imagegen-专项任务)中的视频定位语义及千禧风格，参考居中构图、清晰轮廓和小尺寸可辨性原则。[Apple HIG App icons](https://developer.apple.com/design/human-interface-guidelines/app-icons) / [微软 Windows 应用图标指南](https://learn.microsoft.com/en-us/windows/apps/design/iconography/app-icon-design)

记录的来源为内置 ImageGen。提示词采用原创形状，输入中无第三方图像或商标素材。安装及卸载入口、任务栏、高 DPI 行为以及公开发行前的权利审查待实际集成和验收。
