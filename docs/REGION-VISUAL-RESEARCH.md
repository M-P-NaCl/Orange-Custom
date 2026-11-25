# 效果范围显示 · 观感调查

日期 2026-11-25。触发：真人「目前游戏中对于效果范围的显示效果虽然符合需求但是太生硬了，研究一下怎么让它更好看」。

调查那一天**先只做实验台与实拍，`src/` 一字未改**；当天下午拍板（三步全做、上色跟发动者座位色），按下面的 E／F 档实现，见文末第 7 节「实施记录」与 `docs/DEVELOPMENT.md` 的 DEV-125。之后同一晚又两次复验追加意见，记在第 8、9 两节。

实验台与实拍都在 `.cache/`（不入库）：

- 实验台：`.cache/region-style-lab/index.html`，跑 `node .cache/region-style-lab/serve.mjs .cache/region-style-lab 8791` 后开 `http://127.0.0.1:8791/`。
  几何从 `src/shared/regions.ts` 的 `regionPath` / `regionContains` 原样移植，格子与棋子画法照搬 `src/components/Board.tsx`（34×34 / rx10 圆角格、同系衬环、棋子圆心在格中心上方 26、座位色 `SEAT_COLORS`），地图用内置「环形地图」（中心 450,380，半径 355，24 格）。
- 实拍：`.cache/screenshots/region-style-lab/lab-1-variants.png`（六种画法近景）、`lab-2-overview.png`（整盘）、`lab-3-shapes.png`（六种形状）、`region-lab-2.png`（上一版整页，含被推翻的画法）。

## 1 现在到底「生硬」在哪

不是颜色选错，是**四个层次共用同一种画法、且全是瞬时**。逐条都能在代码里指着说：

| 现象 | 出处 | 说明 |
| --- | --- | --- |
| 面／边界／命中格三层同权重 | `src/components/RegionOverlay.tsx:29-30` | 面 `fill #468ade` + `fillOpacity .18`；边界 `stroke #2272c9` **3px**；命中格 `r=25` 圈 **3px**。格子本体描边只有 2px（`Board.tsx:291`），所以范围层一出现就比地图本体重一档，眼睛先看到一块板，不是板里有哪些格 |
| 一层不透明蓝压在主图上 | `src/components/Board.tsx:379` | `{overlay}` 画在所有格子与棋子**之后**（最上层）。实证明见 `lab-1-variants.png` 的 A 卡：圈内 1 号棋子的座位橙被压灰、格面图标发闷 |
| 命中格圆圈圈不到人 | `RegionOverlay.tsx:30` vs `Board.tsx:368` | 棋子圆心在 `y-26`，命中圈圆心在格中心、半径 25 → 只圈格子。「命中几个单位」在图上没有答案，只有 `RegionSelection.tsx:29` 那句文字 |
| 没有入场也没有退场 | `Play.tsx:440`、`RegionSelection.tsx:28` | overlay 直接随快照／cue 挂载，瞬时出现、瞬时消失。炸弹圈（`engine/fields.ts:76-77`）尤其明显：爆炸就地贴一块蓝，爆炸结束立刻抽掉 |
| 深色主题下边界几乎消失 | `theme-dark.css`（全文无 `region`）| 颜色写死在 JSX 属性上，深色覆盖够不着。深色棋盘底是 #272727（`.board-stage`／`.board-area`），#468ade 打到 18% 之后与点阵纹理混在一起，实拍对照 `lab-1-variants.png` 的 F 卡 |
| 方向与终点读不出来 | `shared/regions.ts:136-145` | 扇形夹角小于 360° 时只有楔形本身，尖角朝哪要盯着弧线找；直线／射线／线段共用同一条 `±3,000,000` 的矩形带 → 线段看不出终点在哪，与射线一个长相 |
| 旋转手柄是孤立的一点 | `RegionOverlay.tsx:32` | 手柄在锚点外 90 单位，两者之间没有任何连线，看着像另一个控件（对照 `MapCanvas`／节点图「手柄挂在线端」的既有习惯） |
| 工坊小预览各写一遍颜色 | `workshop/RegionConfig.tsx:17` | `#468ade33` / `#2272c9` 又写死一次，与 overlay 不同步 |

## 2 六种画法实拍结论

同一张图、同一区域（圆心 r=130，命中 3 格、其中 2 格站人），只换画法：

| 画法 | 观感 | 判断 |
| --- | --- | --- |
| A 现状 | 一刀切 | 对照 |
| B 浓淡渐变 + 柔光 + 2px 主线 | 明显柔和，格子与棋子不再被压 | **有效，最省事的一档**：只换画法、不改 DOM 结构 |
| C 斜纹遮罩 + 双色蚂蚁线 | 压过棋子也读得清（可读性最好），但战术图味重 | 可选，取决于口味 |
| D 区域退到 10%，命中格当主角（错峰淡入） | 「命中什么」最清楚 | 单独用边界太弱，看不出夹角与射线 |
| **E = B 的面 + 柔光、C 的双色蚂蚁线、D 的命中格，再加从锚点长出** | 三层重量分开：面 < 线 < 点 | **推荐** |
| F = E 的深色档（晕与打底线换深底、线提亮） | 深色下边界回来了，也不糊白雾 | 必配 |

实拍见 `lab-1-variants.png`（近景）、`lab-2-overview.png`（整盘：A 是一块实心板，E 的边界仍在但不抢戏）、`lab-3-shapes.png`（扇形／正方形／射线／线段／凹多边形／深色正方形都成立）。

一条被推翻的做法值得留：**单条浅色蚂蚁线在浅棋盘上会整条消失**。上一版实验台 E 用「2px #f4f9ff 虚线 + 50% 深蓝底线」，实拍下来边界几乎看不见（`region-lab-2.png`）。修法是把浅色那条做成**实底**（3.4px 白／深色档用深底），深色虚线压在它上面跑（2.2px）。这样动画停掉也有一条实底兜着——正好满足走查与「节奏：无」。

## 3 技术上实测过的结论

都在 Chromium（本项目的运行环境）里量过，不是推断：

1. **柔光不要用 `feGaussianBlur`**。棋盘 viewBox 会被镜头改写、蚂蚁线每帧变，滤镜每帧重算还会随缩放发虚。用同一条 path 再描一遍 `stroke-width:14 / opacity:.12` 就够，任何倍率都锐。
2. **渐变必须 `gradientUnits="userSpaceOnUse"`**。`regions.ts:144-145` 给直线／射线／线段写的 `±3,000,000` 端点，默认的 `objectBoundingBox` 会被这条超长框压成一条细线（实拍确认）。半径绑几何：圆形／扇形用 `size`，正方形用 `size×0.71`（半对角），**多边形没有 `size`，必须兜底顶点外接圆半径**，否则半径 0 整块不填。线条类改用法向 `linearGradient`（两侧浓、中间淡）。
3. **`vector-effect:non-scaling-stroke` 下 `stroke-dasharray` / `stroke-dashoffset` 按屏幕像素算**，所以蚂蚁线在任何缩放速度一致、不会变粗——这正是现有代码已经用了 non-scaling 的好处，保留。
4. **入场缩放的原点是坑，已实测干净**。SVG 元素的 CSS `transform` 默认 `transform-box:view-box`，`transform-origin` 默认 50% 50%（＝视口中心），直接 scale 会把区域甩走。三种写法各钉在动画中点、量锚点漂移（红点＝锚点当下位置，红叉＝应在位置）：

   | 写法 | 圆形 r=130 | 扇形 90°（锚点＝顶点） |
   | --- | --- | --- |
   | `view-box` + `transform-origin:<地图坐标>px` | 0px | 0px |
   | `fill-box` + `origin:center` | 0px | 4px（探针缩放 0.22，折合约 18 地图单位） |
   | keyframes 里重写整套 `translate/rotate/scale` | 0px | 0px |
   | 省略 `transform-origin`（默认视口中心） | — | **29.4px** |

   再把四种 viewBox（含镜头平移后的负坐标与放大裁切）×两种尺寸重跑一遍，**`view-box` + 显式像素 origin 全部 0px**——它按元素自己的用户空间解算，所以棋盘镜头怎么改都不影响。`fill-box/center` 只对圆形（锚点＝包围盒中心）恰好正确，别用。
5. **涟漪比整块缩放更有信息量**：命中格的淡入延迟按 `140 + 离锚点距离×0.55` ms 排（半径 130 的示例里 5 格排到 140–200ms），扩散方向就是参照点，读得出「从谁身上散开」。

推荐的 DOM 形状（**第一条 path 仍带 `transform` 属性**，现成走查断言不炸）：

```jsx
<g className="region-overlay">
  <g className="region-enter" style={{ transformOrigin: `${region.x}px ${region.y}px` }}>
    <path className="region-wash" d={regionPath(region)} transform={`translate(${region.x} ${region.y}) rotate(${region.angle})`}
          style={{ fill: `url(#${uid}-region-wash)` }} />
    <path className="region-glow" .../><path className="region-base" .../><path className="region-ants" .../>
  </g>
  {/* 命中格圆角框、命中单位环、锚点、带短柄的旋转手柄，逐层各自的类 */}
</g>
```

## 4 落地建议（三步，各自能单独验收）

1. **颜色收口 + 渐变面 + 命中格同形框**（最低风险、收益最大）：`RegionOverlay.tsx` 里三层内联的 `fill` / `stroke` / `strokeWidth` 全部去掉，改 CSS 类；`.region-*` 那组现在只有 `minimal.css:424` 的 `cursor:move`，颜色一律补进这里，`theme-dark.css` 加一份深色档；渐变 `<defs>` 的 id 要带 per-instance 后缀（对局棋盘、选区弹窗、工坊预览同屏可能出现多个 Board，裸 id 会撞）。`RegionConfig.tsx:17` 那张 220×180 小预览读同一组类。
2. **柔光 + 双色蚂蚁线 + 朝向轴／线段终点**：扇形夹角小于 360° 补一条锚点→开口中央的虚线轴与箭头；线段在两端各画一个短端口，与射线「只有一端」区分开。
3. **入场与扩散**：形状层淡入 + 从锚点 `scale(.86)→1`（0.42s），命中格按距离涟漪，命中单位补一圈座位色光晕 + 蓝色锁定环（座位色已经在棋子上，不会新增语义）。

按 AGENTS.md：这三步都是纯演出／界面层，规则、协议、存档、`.ojpack` 与四个版本号都不动。每步单独 `npm.cmd run verify:presentation`，收尾 `npm.cmd run verify:area -- --areas=sandbox,play,presentation`。

## 5 改动前必须知道的现有断言

调查时列的这几条，实施时逐条处理了（结果见第 7 节）：

| 断言 | 位置 | 会被怎么打到 |
| --- | --- | --- |
| `.region-overlay > circle` 数量 6（5 命中格 + 锚点） | `tests/e2e/presentation-data.spec.ts:25` | 命中格若改 `rect`、或加命中单位环，条数直接变。要么保留 `circle` 画命中格（那就别改同形框），要么同步这条断言并在台账写清是判据换形 |
| `.region-overlay path` 的 `d` 含 `A 100 100` | 同上:24 | 为了渐变改 path 几何会炸；渐变只动 `fill`，几何不动即可 |
| `.region-overlay path` first 的 `transform` 含 `translate(500 /` 与 `translate(450 380) rotate(0)` | `tests/e2e/app-sandbox.spec.ts:617,638`、`presentation-data.spec.ts:38` | 新结构里**第一条 path 必须仍带 translate**（本文给的形状已满足）；若改成外层 g 统一 transform，这三条都要跟着改。另外这个选择器本来只有 1 条 path，改成四条之后 Playwright 严格模式会以「解析到多个元素」报错，必须收类名或加 `.first()` |
| `.region-overlay` 有无（0 / 1） | `tests/e2e/app-network.spec.ts:327-352` | 安全，只要还挂在同一个 g 上 |
| 演出专项的游标与等待 | `tests/e2e/presentation*.spec` | 入场动画期间快照已切；`.motion-reduced *{animation:none!important}`（`game-presentation.css:124`）会盖掉动画，所以**静态兜底必须自己成立**——双色描边那条实底线就是干这个的 |

还有一条只在实拍时才暴露：这套走查跑在 Playwright 的假时钟上（`page.clock`），CSS 动画走的是真实渲染时间，所以「挂载后立刻截图」会拍到淡入中途——同一处连拍六张，第三张起才稳定。要实拍入场**结束**的样子就得等 `animationend`（渲染事件，不吃定时器，假时钟下照样触发；动画是 `none` 的那两档 opacity 已是 1，当场返回）。`presentation-data.spec.ts` 里的 `regionSettled()` 就是为这个加的。

## 6 当时待拍的口径与拍板结果

1. **语义色**：调查时倾向维持统一蓝（炸弹圈是场地事件、没有主人，怕两种上色打架）。**真人拍的是「跟着发动者座位色」**，于是实现成：有发动者就整层挂他的座位色，没有主人（`actor` 是空串的场地事件炸弹圈）回落默认蓝——两种上色不打架，因为同一屏上只会出现其一。
2. **命中单位要不要额外标**：标了（座位色光晕 + 锁定环），所以 `presentation-data.spec.ts:25` 那条数圆的断言换成数 `.region-tile`／`.region-origin`。
3. **斜纹**：没有采用，浅色深色都用浓淡渐变（C 那档留在实验台里，想要随时能换）。
4. **常驻 `areaDisplay` 比演出 cue 再淡一档**：没做，同一组件同一档。要加就多一个 CSS 变量，改动面很小，先看真人实玩是否嫌它挂得久。
5. **工坊那张 220×180 形状小预览**：比建议做得更彻底——直接复用同一个 `RegionOverlay`（传空格子清单），所以以后换画法只改一处，不会出现「预览与实机不一致」。

## 7 实施记录（2026-11-25 同日）

- 落地文件：`src/components/RegionOverlay.tsx`（重写画法层，逻辑与拖拽／旋转一行未改）、`src/minimal.css`（`.region-*` 那 20 条画法与三条 keyframes）、`src/theme-dark.css`（深色档三条）、`src/components/RegionSelection.tsx` 与 `RegionPreview.tsx`（多一个 `owner` 出口）、`src/components/Play.tsx`（`areaDisplayOwner()` 回看最近那条 area 演出拿发动者；常驻显示与待选弹窗各接上）、`src/workshop/RegionConfig.tsx`（小预览复用组件）。规则、判定、协议、存档、`.ojpack`、四个版本号与词条一条没动。
- 研究里那三条实测口径都按原样落地：柔光是 14px 低透明度描边不是模糊滤镜；渐变一律 `gradientUnits="userSpaceOnUse"` 并按形状绑半径；入场 `transform-origin` 写地图坐标。
- 新增闸门 `tests/region-visual.test.ts` 七项：钉「组件仍导出同一个入口」「颜色不许再写回 JSX 属性、深浅两档都要有 region 覆盖」「边界必须是两条叠」「渐变必须 userSpaceOnUse 且正方形／多边形各有兜底半径」「入场必须显式写 origin 且 defs 挂在带 tint 变量的层内」「命中框与 `Board.tsx` 的格子几何同心、棋子环的 26／17 两个数字必须与 Board 一致」。后两条是跨文件读源码比的，图变了会红，不会悄悄错位。这条文件显式 import 了组件本身，因为 `scripts/verify/model.mjs` 是按 import 图挑单测的，纯文本读源码的判据在那张图里看不见。
- 走查同步：`presentation-data.spec.ts` 两条区域用例改成按类名数元素（判据换形，不是放宽），并补 `regionSettled()` 之后实拍 `bomb-blast.png`（爆炸圈：默认蓝、5 个命中框、1 个单位环）与 `region-sector.png`（120° 扇形：座位色 + 朝向轴）。浅色与纯深灰的选区实拍沿用 `app-sandbox` 那两条现生成的 `preview.png`／`preview-dark.png`。
- 验收（第一版）：`npm.cmd run verify -- --keep-going` 全绿 186.2 秒（tsc 0 错、词条 3319 条／22 域、节点 111 种／40 目录、38 文件 539 项单测（+1 文件 +6 项）、`npm.cmd run build` 通过、24 分组 159 项浏览器；日志 `.cache/region-look-verify.log`）。功能组跑在 reduced-motion 上＝入场关闭的静态兜底，演出专项组跑在无偏好上＝带动画，两档都过。之后为重生成实拍单跑 presentation-data 分组 20 项全绿（`.cache/region-settle2.log`）；收尾两轮增量：`npm.cmd run verify` 全绿 31.9 秒（tsc ＋ presentation-data ＋ 四组默认冒烟共 5 组 25 项，其余按影响复用，`.cache/region-look-verify2.log`），把重写与新建的三份文件改回仓库那套 CRLF（无 BOM、无混合）之后源码哈希变了，再跑一轮全绿 47 秒（tsc、词条、节点、按 import 图挑中的 6 项单测、build、7 分组 28 项浏览器，`.cache/region-look-verify3.log`），并按 DEV-116 那条口径单独 `npm.cmd run build` 刷新 `dist/client`（`96a42d40d9676752`）。耗时告警仍是既知的那一族（app-library 24.9／presentation-data 22.4／app-sandbox 21.6／app-workshop 21.2 超 20 秒预算），本波只把两条区域用例从数圆改成数类名，没加新用例文件、没裁覆盖。

## 8 追加修正：会动的虚线太张扬（同日 21:5x）

> 本节的两条虚线口径已被第 9 节取代——现在整套范围是实线。这一节留着，是因为它记的教训仍然有效：一次改动里不要塞好几条不同速度、不同方向的循环动画；以及 `stroke-dashoffset` 那个整数倍坑（哪天又要用虚线会再踩）。

真人复验后一句「感觉会动的虚线有些太张扬了，可以收敛一些」。回头看，第一版其实有**三条同时在跑**：边界 2.2s 正向、命中格框 3.4s 反向、命中单位环 2.6s 正向——速度不同、方向相反，一眼扫过去全是碎动，这正是「张扬」的来源，不是某一条太快。

收成一条：

| | 改前 | 改后 |
| --- | --- | --- |
| 在动的层数 | 3（边界／命中格／命中单位） | **1**（只有边界） |
| 边界一圈耗时 | 2.2s 走 36 单位 | **8s 走 28 单位**（non-scaling 下＝约 3.5 屏幕像素／秒） |
| 边界线宽与浓度 | 2.2px / .92 | **1.6px / .55** |
| 边界段落 | 8 10 | **12 16**（更疏，读起来不像在爬） |
| 命中格框 | 5 4 虚线 + 反向 3.4s 动画 | 6 5 虚线，**静止**，.95→.85 / 2.4→2.2px |
| 命中单位环 | 4 4 虚线 + 2.6s 动画 | 同样式，**静止**，.9→.8 / 2→1.8px |

打底线那条一直没动画（3.4px，浅色白 / 深档 #0f1720），所以把跑动收掉之后边界仍然读得到——浅色、纯深灰、整盘与放大四张实拍都重生成核对过。

一个坑值得记：`@keyframes region-ants` 的 `stroke-dashoffset` 必须是 `stroke-dasharray` 段落周期的**整数倍**，否则每圈回到起点会跳一下。第一版是 `-36` 配 `8 10`（周期 18，正好两倍）；这次段落改成 `12 16`（周期 28）之后若仍写 `-36`，就会每 8 秒跳 8 单位。当时配成 `-28`，并且 `tests/region-visual.test.ts` 把「段落周期能否整除」算进判据，顺带钉住「除边界外五条画法规则里不得再有 `animation`」与「蚂蚁线必须比打底线更细更淡」。

验收：`npm.cmd run verify` 全绿 178 秒（38 文件 540 项单测、24 分组 159 项浏览器，日志 `.cache/region-calm-verify.log`）；`npm.cmd run build` 刷新 `dist/client`，修复标识 `8354eaebe6ff5691`。

## 9 再追加：全改实线，展示期间镜头切全图（同日 22:1x）

真人第三次复验原话：「**不必使用虚线，用实线即可。另外，希望在展示区域期间，将镜头切换至全图。**」两件事一起落。

### 9.1 实线

范围层现在**一个 `stroke-dasharray` 都没有**，也没有循环动画：

| 位置 | 改前（第 8 节之后） | 现在 |
| --- | --- | --- |
| 边界 | 打底线 3.4px ＋ 蚂蚁线 1.6px / .55 / 12 16 / 8s | 打底线 3.4px / .8 ＋ **实线 2px / .8**（`.region-ants` 改名 `.region-edge`） |
| 命中格框 | 6 5 虚线，2.2px / .85 | 实线 2.2px / .9 |
| 命中单位环 | 4 4 虚线，1.8px / .8 | 实线 1.8px / .75 |
| 朝向轴与手柄短柄 | 4 5 / 4 4 虚线 | 实线 1.5px / .45（本来就是细淡的辅助线，改实线后不打架） |
| `@keyframes` | region-ants（循环）＋ 两条入场 | **只剩两条一次性**：`region-enter` .42s、`region-tile-in` .34s |

柔光 14px、渐变、命中框几何、入场 origin 都没动。实线在浅深两档仍读得出，靠的还是那三层分工：14px 柔光给「这一块是范围」的软边界，3.4px 白底（深档是 #0f1720）把格子纹理压掉一层，2px 座位色实线给硬边——**用粗细与浓度分层，不再用虚实分层**，所以 `.motion-reduced` 与 `prefers-reduced-motion` 下画法一字不差。

闸门跟着换口径：`tests/region-visual.test.ts` 那条「蚂蚁线必须配打底线」改成「边界是浅底＋实线两条叠，两条都不许有 `stroke-dasharray` 或 `animation`，且浅底必须比实线粗」（浅底不比实线粗就会被盖光，深色档看不出外沿）；新增一条「范围层没有循环动画也没有虚线，只剩一次性的入场」——把 `.region-overlay{--region-tint` 到 `@keyframes region-enter` 之间整段抠出来，断言里面没有 `stroke-dasharray`、没有 `infinite`，再把它**实际含 `animation:` 的选择器列成集合**去等 `[.region-enter, .region-hits>g,.region-units>g]`：谁以后往范围层塞第三条循环动画，这条会直接把名字报出来。

### 9.2 展示期间切全图

没有新做一套镜头模式，接的是 FB-086 那颗「全图」开关现成的那条通道：

- `Board` 多一个 `autoOverview?: boolean`，`Play` 在 `areaShown` 为真时给真（对局棋盘那一份；选区／预览弹窗走 `cameraTools`，本来就框着整盘，不传）。
- `const wholeBoard = !cameraTools && (overview || (!!autoOverview && !autoDismissed))` → 交给 `useBoardCamera` 的 `options.locked`，仍是**唯一一份** `locked`。
- 进「看整盘」那一刻 `useEffect(() => { if (wholeBoard) camera.reset(); }, [wholeBoard])` 复位取景——`locked` 自己只停跟随、不改取景，这段必须补。
- 撤掉时这里不收尾：`locked` 一变假，镜头里那段 `[turn, locked]` 的 effect 就立刻回到回合玩家（zoom ≥1.55），正是 FB-086 定过的退出口径。
- 为什么玩家按的那颗仍然优先：`autoDismissed` 记住「这次展示他自己关掉了」，`autoOverview` 一变（下一个范围或范围撤掉）就清掉，所以一次点击不会永久关掉这个行为，也不会与「换局清空 `overview`」那条打架。
- 「全图」那颗按钮的 `aria-pressed`、「放大」「缩小」的 `disabled` 都改读 `wholeBoard`，所以自动切的时候按钮显示的就是屏幕上真实状态，点它即当场交回跟随。

新走查 `tests/e2e/presentation-data.spec.ts`「a displayed effect range frames the whole board and hands the camera back when it clears」：展示前视野宽度小于整盘（不然下面那句什么也没证明）→ 发一条 area 演出 → 断言「全图」是按下态、`viewBox` 四项与 `mapBoardLayout` 的外接框逐项 `toBeCloseTo` → 推 4500ms 让范围撤掉 → 视野宽度重新小于整盘且按钮弹起。

### 9.3 两条坑（都会咬人，记下来）

1. **单跑 Playwright 用的是上一次流水线构建的产物。** 浏览器夹具起的是 `dist/server.mjs` ＋ `FORGE_CLIENT_DIR=.cache/verify/client`，那份 client 只由 `scripts/verify/run.mjs` 里那条 `vite build --mode verification --outDir .cache/verify/client` 写（`npm run build` 写的是 `dist/client`，不刷新它）。本轮新加的镜头用例第一次报 `aria-pressed` 期望 true 收到 false，就是这份旧产物里根本没有 `autoOverview`——不是实现错了。**改过 `src/` 之后要用 `npm.cmd run verify`（或至少让它的 build 层跑一遍）再判浏览器结果。**
2. **源码文本判据会跟着改名红。** `tests/presentation.test.ts` 那条 FB-086 接线钉写死了 `locked: overview`／`aria-pressed={overview}`／`disabled={overview}` 三句，变量合成 `wholeBoard` 之后当场红（`.cache/region-solid-verify.log`，540 项里 1 红）。这不是回归，是判据本身要跟着口径走：现在钉的是那三句的 `wholeBoard` 版本、`autoOverview` 合成那一行、以及 `camera.reset()` 那句接线，比原来更严。
3. **顺带一条本文件的教训**：这一节第一次提交时用 PowerShell 读整份文件再写回去调章节顺序，`Get-Content` 按系统 ANSI（936）解了 UTF-8，中文整片变成 mojibake，而且**不是无损的**（有些字节被替换成 `?`，反向转回来仍有 373 处修补不上）。改中文文档别用 shell 整文件往返，用文件工具重写；真要动行尾或顺序，就按字节改（0x0A → 0x0D 0x0A），别过编码。

### 9.4 验收

- 第一轮 `npm.cmd run verify -- --keep-going`：e2e **24 分组 160 项全绿**（149.7 秒，含新加的那条镜头用例），单测 540 项里 1 红＝上面第 2 条坑（`.cache/region-solid-verify.log`，总 176.1 秒）。
- 改完判据再来一轮 `npm.cmd run verify`：**全绿 17.5 秒**（38 文件 540 项单测重跑；e2e 与 build 层按影响 REUSE——期间只动了那条单测与文档，e2e 的输入没变，缓存里那份 160 项就是当前 `src` 的结果，`.cache/region-solid-verify2.log`）。
- `npm.cmd run build` 刷新 `dist/client`，**修复标识 `1ace8ae3db68173d`**（`8354eaebe6ff5691` 是收敛成一条虚线那次，`96a42d40d9676752` 是最早那版三条虚线）。
- 实拍重新生成并逐张看过：`.cache/screenshots/regions/region-sector.png`（座位橙 120° 扇形，整盘取景）、`bomb-blast.png`（默认蓝炸弹圈＋5 个命中框，整盘取景）、`preview.png`／`preview-dark.png`（浅色与纯深灰的选区弹窗）。
- 规则、判定、协议、存档、`.ojpack`、四个版本号与词条仍然一字未动（词条数不变：没有新增 UI 文案，镜头那三句悬停说明沿用 FB-086 现成的）。

## 10 再追加：预览与手动调整期间不演出（同日 22:4x）

真人第四次复验：「**在区域预览窗口中以及手动调整区域期间不必让被选中的特效延迟出现。实际效果处理时的展示不用改。**」

根因是这套入场动画与「边拖边看」这件事本身冲突：拖手柄时每帧都在换命中格，新出现的 `<g>` 各自重放 `region-tile-in` 还要等 `140 + 距离×0.55` ms 的 delay（上限 520ms）——离锚点远的那几格永远排在指针后面，看着像拖不动。参数框里改 X／Y／角度同理，整层还要重放 `region-enter` 那 0.42s 的缩放。

落点是一个开关，不是第二套画法：

| | 对局里那次展示 | 预览窗口／手动调整期间 |
| --- | --- | --- |
| 调用点 | `Play.tsx` 的 `overlay` | `RegionSelection.tsx`（待选与预览共用这一条）、`workshop/RegionConfig.tsx` 那张 220×180 小预览 |
| `instant` | 不传 | 传 |
| 根节点类名 | `region-overlay` | `region-overlay region-still` |
| 命中格／命中单位 | 带内联 `animation-delay` | 连 delay 都不写 |
| 生效的 CSS | `.region-enter` 0.42s、`.region-hits>g,.region-units>g` 0.34s | 这三条在 `.region-overlay.region-still` 下 `animation:none` |
| 面／柔光／浅底／实线／命中框几何／座位色 | 同一份 | 同一份 |

所以预览看到的边界粗细、颜色、命中框位置就是实机上的样子，差别只有「那两条一次性入场跑不跑」。

### 10.1 怎么钉住的

- 源码级 `tests/region-visual.test.ts` 新增第 8 项：类名分叉那句必须还在；`instant ? undefined : { animationDelay` 必须正好出现两次（命中格与命中单位各一）；`.region-still` 那条覆盖规则原文；三个调用点各归各的档——`RegionSelection` 与 `RegionConfig` 挂 `instant`，`Play.tsx` 里的 `<RegionOverlay>` 不许挂。
- 浏览器级三处：`app-sandbox` 预览弹窗断言 `.region-overlay` **有** `region-still`；`presentation-data` 的爆炸圈用例断言对局那层**没有**该类、且 5 个命中格仍带 `animation-delay`；同文件那条扇形用例也断言不挂该类。
- **为什么钉 DOM 状态而不是 `getComputedStyle().animationName`**：`styles.css:30` 有一条全局 `@media (prefers-reduced-motion:reduce){*:not(.full-motion):not(.full-motion *){animation:none!important}}`，而 functional 那几组跑在 `reducedMotion:'reduce'` 上，预览弹窗又不在 `.full-motion` 里——计算样式在功能组必然是 `none`，拿它当判据等于什么都没核。类名与内联 delay 在任何动画档下都成立，判据不会被动画偏好掩盖。
- 夹具事实一条：预览弹窗那份是 `区域评估 · sector`，落在环形图空地上（页脚写着「命中格子 0 · 单位 0」），弹窗里没有命中格可数——所以弹窗那侧只能钉类名，命中格的延迟只能在实战那侧钉（爆炸圈有 5 格）。

### 10.2 验收

`npm.cmd run verify -- --keep-going` **全绿 173.2 秒**：tsc 0 错、词条 3319 条／22 域、节点 111 种／40 目录、38 文件 **541 项单测**（＋1 项）、24 分组 **160 项浏览器**全绿（146.1 秒），日志 `.cache/region-instant-verify.log`；`npm.cmd run build` 刷新 `dist/client`，**修复标识 `7d43a3b828cb89e3`**。实拍重新生成并逐张看过：`preview.png`、`preview-dark.png`、`bomb-blast.png`、`region-sector.png`——预览弹窗那张方形范围边界完整、没有停在半透明中途。规则、判定、协议、存档、`.ojpack`、四个版本号与词条仍然一字未动。
