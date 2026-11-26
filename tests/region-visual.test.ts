import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
// 这条 import 不只是装饰：`scripts/verify/model.mjs` 按 import 图决定该跑哪些单测，而本文件是靠
// readFileSync 读源码文本判定的（那张图里看不见），所以显式挂上组件本身——改 `RegionOverlay.tsx`
// 才会把它带进验证范围（改 CSS 那侧走 model.mjs 里 visual 名单那条路）。
import { RegionOverlay } from '../src/components/RegionOverlay';
// 同上：这个文件靠 readFileSync 读源码判定，那条 import 图看不见，所以显式挂上编辑器入口本身。
import { ShapeEditor } from '../src/workshop/ShapeEditor';

// 真人 2026-11-25：「目前游戏中对于效果范围的显示效果虽然符合需求但是太生硬了」。
// 改前那三层（面 / 边界 / 命中格）把颜色、线宽、透明度全写死在 `RegionOverlay.tsx` 的 JSX 属性上，
// 于是深色主题覆盖不到（`theme-dark.css` 里一条 region 都没有），改一处还要四处同步；画法和几何也缠在一起。
// 这里钉的是「别再退回写死的那份」这一层，几何与判定仍由 tests/regions.test.ts 钉。
// 三条实测口径写在 docs/REGION-VISUAL-RESEARCH.md，都在下面各钉一条，因为它们都是重新写就会错的那种：
// 渐变非 userSpaceOnUse 会被线条类的 ±3,000,000 端点压扁；入场缩放漏写 origin 就绕视口中心甩走；
// defs 放到 tint 变量的兄弟层上，渐变停靠点读不到变量、只剩兜底色。

const overlay = readFileSync(new URL('../src/components/RegionOverlay.tsx', import.meta.url), 'utf8');
const minimal = readFileSync(new URL('../src/minimal.css', import.meta.url), 'utf8');
const dark = readFileSync(new URL('../src/theme-dark.css', import.meta.url), 'utf8');
const board = readFileSync(new URL('../src/components/Board.tsx', import.meta.url), 'utf8');
const selection = readFileSync(new URL('../src/components/RegionSelection.tsx', import.meta.url), 'utf8');
const config = readFileSync(new URL('../src/workshop/RegionConfig.tsx', import.meta.url), 'utf8');
const play = readFileSync(new URL('../src/components/Play.tsx', import.meta.url), 'utf8');
// 真人 2026-11-26：自定义形状改成画布上直接编辑，下面两条判据要读这几份。
const editor = readFileSync(new URL('../src/workshop/ShapeEditor.tsx', import.meta.url), 'utf8');
const editing = readFileSync(new URL('../src/shared/regionEditing.ts', import.meta.url), 'utf8');
const regions = readFileSync(new URL('../src/shared/regions.ts', import.meta.url), 'utf8');
const mapCanvas = readFileSync(new URL('../src/workshop/MapCanvas.tsx', import.meta.url), 'utf8');
// 挂 `--region-tint` 的那层根节点在源码里的位置：渐变停靠点要用 var() 继承到变量，
// `<defs>` 就必须落在它之后（下面两条判据共用这个下标）。
const tintLayerAt = overlay.search(/className=\{instant \? 'region-overlay region-still' : 'region-overlay'\}/);

describe('效果范围叠加层的画法来源', () => {
  it('组件仍然导出同一个叠加层入口', () => {
    expect(typeof RegionOverlay).toBe('function');
  });

  it('三层颜色不再写死在组件里，只从 --region-tint 推', () => {
    expect(overlay).not.toMatch(/fill="#/);
    expect(overlay).not.toMatch(/stroke="#/);
    expect(overlay).not.toMatch(/fillOpacity=\{|strokeWidth=\{?"/);
    expect(minimal).toMatch(/\.region-overlay\{--region-tint:#468ade/);
    // 深浅两档都要有：漏了深色那一条，边界就会重新和深色棋盘纹理混在一起。
    expect(dark).toMatch(/html\[data-theme="dark"\] \.region-overlay\{--region-tint:/);
  });

  it('边界是「浅底 + 实线」两条叠，两档主题都不靠动画表达边界', () => {
    // 实验台实拍推翻过单条浅色虚线的做法：浅棋盘上整条看不见。实线同样要两条叠才在深浅两档都读得到。
    const bed = minimal.match(/\.region-overlay \.region-bed\{([^}]*)\}/)?.[1] ?? '';
    const edge = minimal.match(/\.region-overlay \.region-edge\{([^}]*)\}/)?.[1] ?? '';
    for (const rule of [bed, edge]) {
      expect(rule).toMatch(/stroke-opacity:\s*\.[5-9]/);
      expect(rule).not.toMatch(/stroke-dasharray|animation/);
    }
    // 浅底必须比实线粗，否则实线把它盖光，深色档就看不出边界外沿。
    expect(Number(bed.match(/stroke-width:([\d.]+)/)?.[1])).toBeGreaterThan(Number(edge.match(/stroke-width:([\d.]+)/)?.[1]));
  });

  // 真人 2026-11-25 两轮追加：先「会动的虚线太张扬」（当时有三条同时在跑、方向和速度都不一样），
  // 收成一条之后再一句「不必使用虚线，用实线即可」。所以现在整套范围只剩入场那一下动画，
  // 没有循环动画、也没有任何虚线——这条钉的就是「别再往范围层塞循环动画或 dasharray」。
  it('范围层没有循环动画也没有虚线，只剩一次性的入场', () => {
    const block = minimal.slice(minimal.indexOf('.region-overlay{--region-tint'), minimal.indexOf('@keyframes region-enter'));
    expect(block).not.toMatch(/stroke-dasharray/);
    expect(block).not.toMatch(/infinite/);
    // 只允许两条「会启动」的入场动画：形状层淡入、命中格／命中单位错峰淡入（`animation:none` 那类
    // 关掉动画的覆盖规则不算，见下面预览那条判据）。
    const animated = [...block.matchAll(/^([^{}\n]+)\{[^}]*animation:(?!none)/gm)].map(m => m[1].trim());
    expect(animated.sort()).toEqual(['.region-enter', '.region-hits>g,.region-units>g'].sort());
    expect(minimal).toMatch(/@keyframes region-enter\{from\{opacity:0;transform:scale\(\.86\)\}\}/);
    // 入场缩放必须绕锚点：origin 由组件写成地图坐标（四种 viewBox × 两种尺寸实测漂移 0）。
    expect(overlay).toMatch(/className="region-enter" style=\{\{ transformOrigin: `\$\{region\.x\}px \$\{region\.y\}px` \}\}/);
    expect(minimal).toMatch(/\.region-enter\{transform-box:view-box/);
    // defs 要挂在带 --region-tint 的那层之内：渐变停靠点的 stop-color 用 var() 才继承得到。
    expect(tintLayerAt).toBeGreaterThan(-1);
    expect(overlay.indexOf('<defs')).toBeGreaterThan(tintLayerAt);
    expect(minimal).toMatch(/\.region-overlay \.region-wash-core\{stop-color:var\(--region-tint\)/);
  });

  // 真人 2026-11-25 追加：「在区域预览窗口中以及手动调整区域期间不必让被选中的特效延迟出现。
  // 实际效果处理时的展示不用改。」预览与选区那两张窗口是边拖边看的，140–520ms 的错峰延迟会让刚命中的
  // 格子排在指针后面；对局里那次展示是一次性的，照旧从锚点长出来。所以这行为分叉必须留在。
  it('预览与手动调整那两张窗口立刻到位，对局那次展示照旧入场', () => {
    expect(overlay).toMatch(/className=\{instant \? 'region-overlay region-still' : 'region-overlay'\}/);
    // 组件在 instant 那侧连 delay 都不写：命中格与命中单位各一处。
    expect(overlay.match(/style=\{instant \? undefined : \{ animationDelay/g)).not.toBeNull();
    expect([...overlay.matchAll(/style=\{instant \? undefined : \{ animationDelay/g)].length).toBe(2);
    expect(minimal).toMatch(/\.region-overlay\.region-still \.region-enter,\.region-overlay\.region-still \.region-hits>g,\.region-overlay\.region-still \.region-units>g\{animation:none\}/);
    // 挂上 instant 的：选区弹窗（待选与预览共用这条）、工坊那张形状小预览。
    expect(selection).toContain('<RegionOverlay instant ');
    expect(config).toContain('<RegionOverlay instant ');
    // 对局棋盘那个叠加层必须不挂：实际效果期间的展示照旧入场，这是真人点名不要改的那一侧。
    expect(play).toContain('overlay={areaShown ? <RegionOverlay region={areaShown}');
    expect(play).not.toMatch(/<RegionOverlay[^>]*\binstant\b/);
  });

  it('渐变绑几何尺寸且必须 userSpaceOnUse，多边形另有兜底半径', () => {    expect(overlay).toMatch(/gradientUnits="userSpaceOnUse"/);
    expect(overlay).not.toMatch(/<radialGradient(?![^>]*gradientUnits="userSpaceOnUse")/);
    // 正方形取半对角、多边形没有 size 要退回顶点外接圆，否则整块不填色。
    expect(overlay).toMatch(/region\.shape === 'square' \? region\.size \* 0\.71/);
    expect(overlay).toMatch(/'polygon' \? Math\.max\(1, \.\.\.region\.vertices\.map/);
  });

  it('入场缩放写死绕锚点的 origin，defs 挂在带 tint 变量的层内', () => {
    // 四种 viewBox × 两种尺寸实测漂移 0 的那条写法；漏写 transform-origin 会漂 29.4px（见调查专题）。
    expect(overlay).toMatch(/className="region-enter" style=\{\{ transformOrigin: `\$\{region\.x\}px \$\{region\.y\}px` \}\}/);
    expect(minimal).toMatch(/\.region-enter\{transform-box:view-box/);
    // 渐变停靠点的 stop-color 用 var()，只有 defs 嵌在挂变量的那层之内才继承得到。
    expect(tintLayerAt).toBeGreaterThan(-1);
    expect(overlay.indexOf('<defs')).toBeGreaterThan(tintLayerAt);
    expect(minimal).toMatch(/\.region-overlay \.region-wash-core\{stop-color:var\(--region-tint\)/);
  });

  it('命中框与格子本体同心，棋子环跟着棋子的排布偏移', () => {
    // `Board.tsx` 的 panel-body 是 34×34 / rx10、左上角 (-17,-18) → 视觉中心在格点上方 1。
    const body = board.match(/className="panel-body" x="(-?\d+(?:\.\d+)?)" y="(-?\d+(?:\.\d+)?)" width="(\d+)" height="(\d+)" rx="(\d+)"/);
    expect(body, 'Board.tsx 的格子几何读不到，先同步这条判据').not.toBeNull();
    const [x, y, width, height, bodyRadius] = body!.slice(1).map(Number);
    const ring = overlay.match(/TILE_RING = \{ x: ([-\d.]+), y: ([-\d.]+), width: ([-\d.]+), height: ([-\d.]+), rx: ([-\d.]+) \}/);
    expect(ring).not.toBeNull();
    const [rx, ry, rw, rh, ringRadius] = ring!.slice(1).map(Number);
    const rise = Number(overlay.match(/TILE_RISE_Y = (-?\d+(?:\.\d+)?)/)?.[1]);
    expect(rx + rw / 2).toBeCloseTo(width / 2 + x); // 命中框与格子同一中心
    expect(ry + rh / 2).toBeCloseTo(height / 2 + y);
    expect(rise).toBeCloseTo(height / 2 + y); // 命中格的晕是同一条中线，不能留在格点上
    expect(ringRadius).toBeGreaterThan(bodyRadius); // 外圈圆角随外扩加大，才不会贴着格子的角
    expect(rw).toBeGreaterThan(width);
    // 棋子圆心在格点上方 26、同格多席位按 17 排开：这两处数字必须与 Board 一致，否则锁定环套错棋子。
    expect(Number(overlay.match(/PAWN_RISE = (\d+)/)?.[1])).toBe(26);
    expect(Number(overlay.match(/PAWN_SPACING = (\d+)/)?.[1])).toBe(17);
    expect(board).toMatch(/const offset = \(occupants\.indexOf\(player\) - \(occupants\.length - 1\) \/ 2\) \* 17;/);
    expect(board).toMatch(/panel\.y - 26/);
  });

  // 真人 2026-11-26：「目前游戏中对于效果范围中的『自定义形状』，是通过手动输入节点坐标来进行形状编辑的
  // ……手工调整时非常不直观且难以估测形状」。落点是只在编辑自定义形状时挂上的直接编辑器
  // （`workshop/ShapeEditor.tsx`）。这里钉的是它没有把 DEV-125 收口好的那套画法重写一遍。
  it('形状编辑器复用叠加层那一份画法，不复写颜色', () => {
    expect(typeof ShapeEditor).toBe('function');
    // 形状本体就是实机上那份 `<RegionOverlay instant/>`（instant＝边拖边看不走出场动画）。
    expect(editor).toContain('<RegionOverlay instant region={shape} panels={[]}');
    // 本体不传 change：这一层在没 change 时自己 pointerEvents:none，点到的全是下面那几类手柄。
    expect(editor).not.toMatch(/<RegionOverlay[^>]*\bchange=/);
    // 手柄一律走类名，颜色只有 CSS 一个来源；组件里出现 hex 就是又开了第二套配色。
    expect(editor).not.toMatch(/fill="#/);
    expect(editor).not.toMatch(/stroke="#/);
    expect(editor).not.toMatch(/:\s*#[0-9a-f]{3,8}/i);
    // 深浅两档都要有编辑器把手的规则——漏了深色那条，把手会在 #272727 的面板上糊成一片（DEV-125 同一个坑）。
    for (const file of [minimal, dark])
      expect(file).toMatch(/\.region-shape-(canvas|node|mid|origin-cross)/);
    expect(dark).toMatch(/html\[data-theme="dark"\] \.region-shape-node\{/);
    // 把手一律实线、不闪不动画：与真人 2026-11-25「不必使用虚线，用实线即可」那条决定同向。
    const block = minimal.slice(minimal.indexOf('.region-shape-editor{'));
    expect(block.length).toBeGreaterThan(0);
    expect(block).not.toMatch(/stroke-dasharray|animation|transition/);
  });

  it('多边形已被画布编辑器接管，档位数字与地图编辑器、与校验同源', () => {
    // 逐点填坐标改成折叠的并列视图（AI 编写与外部写坐标那条路不断），小预览只留给其他几种形状。
    expect(config).toContain('<ShapeEditor vertices={draft.vertices}');
    expect(config).toMatch(/draft\.shape !== 'polygon' && <svg viewBox="-180 -180 360 360" className="region-shape-preview"/);
    // 吸附档位 24 必须与 `MapCanvas.tsx` 的 snapPoint 同一格距，两个画布的手感才是一回事。
    const step = mapCanvas.match(/const step = snap \? (\d+) : 1;/)?.[1];
    expect(step, 'MapCanvas.tsx 的吸附步长读不到，先同步这条判据').toBeDefined();
    expect(editing).toMatch(new RegExp(`export const REGION_SNAP_STEP = ${step};`));
    // 顶点上下限只有一份常量：`regionConfig` 与编辑器都读它，改档位不用挨个找。
    expect(regions).toMatch(/c\.vertices\.length < REGION_VERTEX_LIMITS\.min \|\| c\.vertices\.length > REGION_VERTEX_LIMITS\.max/);
    expect(editing).toMatch(/REGION_VERTEX_LIMITS\.max/);
    expect(editing).toMatch(/REGION_VERTEX_LIMITS\.min/);
    // 编辑那一路不许出现自己的非法判定：既不调 `regionConfig`、也不引用那句报错词条——
    // 合法性只有「保存区域设置」那一道闸一处说了算（另两条见 tests/regions.test.ts）。
    expect(editor).not.toMatch(/region\.invalid|regionConfig\(/);
    expect(editing).not.toMatch(/region\.invalid|regionConfig\(|\bthrow\b/);
  });

  it('窗口下面那两颗是正式按钮，不是「能点的文本」', () => {
    // 真人 2026-11-26：「目前区域形状窗口下方的保存和关闭只是能点的文本，应该改成正式的按钮」。
    // 原因不是少写 button 标签（本来就是 `<button>`），而是少按钮类：全站那条 button 复位把裸 `<button>`
    // 压成文本样子，弹窗那边只补了 `.region-modal button{margin}` 一条。现在走兄弟窗口同一张底部条
    // `.region-footer` 与同一档类（关闭＝secondary、保存＝primary 且靠右，见 `.region-footer .button.primary`）。
    expect(config).toContain('<div className="region-footer"><button type="button" className="button secondary"');
    expect(config).toContain('className="button primary" onClick={() => { try {');
    // 形状编辑器折叠区里那一行「删除顶点」以前也是裸的，一起收掉（画布上面那一排本来就有类）。
    expect(editor).toContain('<button type="button" className="button secondary" disabled={!canRemoveVertex(vertices)}');
  });
});
