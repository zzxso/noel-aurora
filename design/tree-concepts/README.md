# 星河篇 · 圣诞树造型提案

这一轮只产出供挑选的静态概念图，**没有改线上页面，也没有动星河篇现有实现**。

- 四张全尺寸概念图：`screenshots/tree-styles/A-crystal-aurora.png`、`B-liquid-gold.png`、`C-aurora-plumes.png`、`D-celestial-lattice.png`（1600×1000）。
- 选择板：`screenshots/tree-styles/tree-options-sheet.jpg`（带 A/B/C/D 标签与风格说明）。
- 选项元数据：`screenshots/tree-styles/options.json`。

四款共用同一套星河篇视觉语境：深蓝黑星夜、底部金蓝星池、树顶多轨星环、细碎四芒星。

| 编号 | 名称 | 核心结构 | 气质 |
| --- | --- | --- | --- |
| A | 冰晶琉璃 CRYSTAL AURORA | 11 层切面玻璃褶边，逐层叠出锥形；冰蓝—雪紫玻璃片、水晶吊坠与冰晶碎片 | 清冷、雕塑感、高级 |
| B | 鎏金丝瀑 LIQUID GOLD | 680 根自树冠倾泻的流金丝线 + 8 层缎带光弧 + 垂落金珠 | 奢华、温暖、丝滑 |
| C | 极光羽衣 AURORA PLUMES | 8 层孔雀羽扇，每片羽毛有独立羽轴、羽脉与星露，翡翠青→极光紫→玫瑰粉 | 梦幻、灵动、色彩最丰富 |
| D | 星轨钻石 CELESTIAL LATTICE | 10 层星点与菱形星轨网格、阶梯钻石轮廓、悬挂星饰、底部行星环 | 极简、未来、几何 |

## 复现

```bash
node scripts/tree-concepts.mjs crystal,gold,aurora,lattice
python design/tree-concepts/make_sheet.py
```

概念图由 `design/tree-concepts/tree-styles.js` 用 Canvas 2D 绘制，不依赖生产代码；选定方向后，再用 Three.js/WebGL 将它做成会随两枚光点拖尾逐层生长的真实 3D 树体。
