import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import type { EffectFlash, GameEvent, MapDefinition, Panel, PlayerView } from '../shared/types';
import { FIELD_LABELS, PANEL_LABELS, SEAT_COLORS } from '../shared/labels';
import { useInspectPress } from './useInspectPress';
import type { PanelType } from '../shared/types';
import { MAX_ZOOM, useBoardCamera } from './useBoardCamera';
import { BoardTitle } from './BoardTitle';
import { mapBoardLayout } from '../shared/mapLayout';
// DEV-173（真人 2026-12-09）：地图「背景图片」——作品只存链接与摆放参数，运行时按链接加载画成背景。
// 加载与渲染在 components/MapBackground.tsx 一处收口，几何在 shared/mapBackground.ts 一处算；
// 地图编辑器画布（workshop/MapCanvas.tsx）渲染的是同一份，所以对局内显示与编辑期间相同。
import { FieldBackgroundLayer, MapBackgroundLayer } from './MapBackground';
import { movementStepMs, pawnFloatFor } from './presentationQueue';
import { t } from '../shared/text';
import { bannersOnPanel } from '../shared/bannerStatus';
import { matchSettingsFieldEvents } from '../shared/matchSettings';

// FB-072（真人 2026-11-13 21:28 提「优化地图显示」）：格子的填充色与图标原先是这里两行写死的表，
// 三对「带移动」的格子与对应的非移动版本连色连图标都一样。整份搬进 `shared/panelVisuals.ts`
// （18 类重配 ＋ 每格一圈同系深色衬环 ＋ 那三对在主图标右侧挂箭头），对局棋盘、概览页随机展示、
// 工坊地图预览与地图工作区四处都读那一份；衬环的颜色也从那里现推，家园格填席位色时同样现推。
import { PANEL_COLORS, PANEL_STROKES, panelStroke } from '../shared/panelVisuals';
import { PanelGlyph } from './PanelGlyph';
// FB-080（真人 2026-11-14 00:44）：格子上那些卡片类标记的符号、颜色、右下角槽位与上限都在这一份里。
import { DOUBLE_MARK_PILL, DOUBLE_MARK_POSITION, MARKER_BED_RADIUS, MARKER_FONT_SIZE, MARKER_GRID, tileMarkerSlots, tileMarkerSummary, tileMarkers } from '../shared/tileMarkers';
// FB-120（真人 2026-11-30，DEV-136）：作品「持有期间的展示」——谁身上挂着哪份储备、手上哪张 GIFT，
// 在棋子旁边常驻那一两行小徽。判定一律不参与，颗数／合并／排布／字号全部在 `shared/displayEffects.ts`
// （与 FB-080 那套格子标记同一类分工），这边只负责画。卡内储备那份定义不在 `catalog.reserves` 里，
// 所以反查走 `engine/reserves.ts` 的 `findReserve`（对局那边 `Play.tsx` 早就用这一份）。
import { DISPLAY_BED_RADIUS, DISPLAY_COUNT_FONT, DISPLAY_WIPE_RATIO, seatDisplayMarkers, withDisplayOwnerImage, displayCodePoints, displayTextWidth } from '../shared/displayEffects';
import type { DisplayMarker } from '../shared/displayEffects';
// FB-137（真人 2026-12-14「给全局效果增加场地特效」，DEV-192）：全局效果的场地特效——整张地图的
// 常驻氛围层（天气那一族）。分工照上面两族同一条：哪几帧在场（同种合并／异种封顶三类／固定层序）、
// 粒子几何与相位全在 `shared/fieldFx.ts`，这边只画；颜色出口与 FB-121 同一条（`--field-fx-color`，
// 七档查表、席位色这里按**当前回合玩家**现取——全局没有持有者）。只有对局视图（对局与沙盒）才画。
import { GLOBAL_EFFECT_OWNER } from '../shared/types';
import { fieldFxLayers, fieldFxParticles } from '../shared/fieldFx';
import type { FieldFxLayer, FieldFxParticle, FieldFxRect } from '../shared/fieldFx';

/**
 * FB-120 第二轮（真人 2026-11-30 14:0x）：环绕与飘落那两档的**粒子就是图标本身**——
 * 「不是说在图标旁边添加粒子…而是把图标本身作为粒子特效使用」。所以这一颗小脸上仍然是三选一：
 * 有作品图就用作品图；作者写了那行短文本就用那行字（字号已由 `shared/displayEffects.ts` 缩到粒子档，
 * 仍然全画不裁）；两样都没有就用作品名第一个字。位置与尺寸全部由那边算好，这里只画。
 */
function particleFace(marker: DisplayMarker, particle: DisplayMarker['particles'][number]) {
  if (marker.image) {
    return <image className="pawn-display-particle-image" href={marker.image} x={-particle.size / 2} y={-particle.size / 2} width={particle.size} height={particle.size} preserveAspectRatio="xMidYMid slice" />;
  }
  const face = marker.text ?? marker.glyph ?? '';
  const fontSize = particle.font || particle.size * 0.8;
  return <text className="pawn-display-particle-glyph" textAnchor="middle" y={fontSize * 0.36} fontSize={fontSize}>{face}</text>;
}

/**
 * FB-137（DEV-192）：图文三件（图标飘落／图标上浮／横幅文本）的「小脸」——与上面那颗三选一同一套：
 * 有作品图（卡内全局套主作品那张图，`withDisplayOwnerImage` 现合成）就用作品图；作者写了那行短文本
 * 就用那行字（字号按粒子宽度现缩，仍然全画不裁）；两样都没有就用作品名第一个字。横幅是同一张脸、
 * 只是字号按整块显示区域的宽度比放大（`fieldFxBannerText`）。
 */
function fieldFxParticleFace(layer: FieldFxLayer, particle: FieldFxParticle) {
  const content = layer.content;
  if (!content) return null;
  if (content.image) {
    return <image className="field-fx-icon" href={content.image} x={-particle.size / 2} y={-particle.size / 2} width={particle.size} height={particle.size} preserveAspectRatio="xMidYMid slice" />;
  }
  const face = content.text ?? content.glyph ?? '';
  const units = displayCodePoints(face).reduce((total, ch) => total + (displayTextWidth(ch, 1) || 1), 0);
  const fontSize = units ? Math.max(2, Math.min(particle.size, particle.size / units)) : particle.size * 0.8;
  return <text className="field-fx-glyph" textAnchor="middle" y={fontSize * 0.36} fontSize={fontSize}>{face}</text>;
}

/** 横幅那一帧的字号与占宽：上限整块显示区域高一成六、一行最多占盘宽 82%（与 DEV-153 大字横幅同一把尺）。 */
function fieldFxBannerText(layer: FieldFxLayer, rect: FieldFxRect) {
  const content = layer.content;
  const face = content?.text ?? content?.glyph ?? '';
  const units = displayCodePoints(face).reduce((total, ch) => total + (displayTextWidth(ch, 1) || 1), 0);
  const font = units ? Math.max(6, Math.min(rect.height * 0.16, (rect.width * 0.82) / units)) : rect.height * 0.16;
  return { face, font, width: units * font };
}

/** 一帧场地特效按种类分进七条运动通道（下落／雨斜落／雪飘落／上浮／雾带漂移／星光闪烁／横幅横扫），旋转与明灭再挂内层。 */
function fieldFxMotionOf(kind: FieldFxLayer['kind']): string {
  if (kind === 'iconBanner') return 'field-fx-banner';
  if (kind === 'fog') return 'field-fx-drift';
  if (kind === 'stars') return 'field-fx-twinkle';
  if (kind === 'firefly' || kind === 'iconRise') return 'field-fx-rise';
  // 追记（真人 2026-12-14）：雨走斜落那条（终点带恒定横向斜移）、雪走飘摆那条（多停点左右摆）。
  if (kind === 'rain') return 'field-fx-rain';
  if (kind === 'snow') return 'field-fx-flake';
  return 'field-fx-drop';
}

/** 一颗粒子画成什么形状（五件矢量按种类各走各的；图文三件走上面那张脸——「落叶」按追记拍板 2026-12-14 删了）。 */
function fieldFxShape(layer: FieldFxLayer, particle: FieldFxParticle) {
  switch (layer.kind) {
    // 追记（真人 2026-12-14）：雨丝照下落方向倾斜——斜率取那一颗的横向斜移与行程之比
    // （`shared/fieldFx.ts` 的 rain 一档，sway 就是斜移量），丝身与落点同一个风。
    case 'rain': {
      const angle = Math.atan2(particle.sway, particle.travel || 1);
      return <line className="field-fx-streak" x1="0" y1="0" x2={particle.size * Math.sin(angle)} y2={particle.size * Math.cos(angle)} />;
    }
    case 'snow': return <circle className="field-fx-dot" r={particle.size} />;
    case 'fog': return <rect className="field-fx-band" x="0" y={-particle.size * 0.11} width={particle.size} height={particle.size * 0.22} rx={particle.size * 0.11} fill={`url(#field-fx-fog-${layer.definitionId})`} />;
    case 'stars': return <path className="field-fx-star" d={flashStarPath(particle.size)} />;
    case 'firefly': return <><circle className="field-fx-glow" r={particle.size * 2.4} /><circle className="field-fx-dot" r={particle.size} /></>;
    default: return fieldFxParticleFace(layer, particle);
  }
}

/**
 * 一帧场地特效的全部画法。几何与相位是 `shared/fieldFx.ts` 现给的确定性那份（LAN 两端同一份），
 * 位置钉在传入的 `rect`（整块显示区域）上——镜头缩放平移时随视口重新铺开、次序不变。
 * 颜色只有一个出口：这一组的 `--field-fx-color`（七档查表，席位色由调用处按当前回合玩家现取）。
 */
function FieldFxLayerView({ layer, rect, color }: { layer: FieldFxLayer; rect: FieldFxRect; color: string }) {
  const particles = fieldFxParticles(layer, rect);
  return <g className={`field-fx field-fx-${layer.kind}`} data-field-fx-kind={layer.kind} data-field-fx-tone={layer.tone}
    data-field-fx-definition={layer.definitionId} data-field-fx-count={layer.count} data-field-fx-seat={layer.seat ?? ''}
    style={{ '--field-fx-color': color } as React.CSSProperties}>
    {layer.kind === 'fog' && <defs><linearGradient id={`field-fx-fog-${layer.definitionId}`} x1="0" y1="0" x2="1" y2="0">
      <stop offset="0" stopColor={color} stopOpacity="0" /><stop offset=".5" stopColor={color} stopOpacity=".55" /><stop offset="1" stopColor={color} stopOpacity="0" />
    </linearGradient></defs>}
    {layer.kind === 'iconBanner' ? (() => {
      // 横幅恒一颗：那行字（或作品图）从左侧屏外横越整块显示区域、到右侧屏外淡出，一程极缓、循环。
      const particle = particles[0];
      const { face, font, width } = fieldFxBannerText(layer, rect);
      const travel = rect.width + width + 24;
      return <g className="field-fx-particle field-fx-banner" transform={`translate(${rect.x - width},${particle.y})`}
        style={{ '--field-fx-travel': `${travel}px`, '--field-fx-duration': `${particle.duration}ms`, '--field-fx-delay': `${particle.delay}s` } as React.CSSProperties}>
        <g className="field-fx-motion">
          {layer.content?.image
            ? <image className="field-fx-icon" href={layer.content.image} x="0" y={-font / 2} width={font} height={font} preserveAspectRatio="xMidYMid slice" />
            : <text className="field-fx-banner-word" textAnchor="start" y={font * 0.36} fontSize={font}>{face}</text>}
        </g>
      </g>;
    })() : particles.map((particle, index) => <g key={`${layer.kind}-${index}`} className={`field-fx-particle ${fieldFxMotionOf(layer.kind)}`}
      transform={`translate(${particle.x},${particle.y})`}
      style={{ '--field-fx-travel': `${particle.travel}px`, '--field-fx-sway': `${particle.sway}px`, '--field-fx-rotate': `${particle.rotate}deg`, '--field-fx-duration': `${particle.duration}ms`, '--field-fx-delay': `${particle.delay}s` } as React.CSSProperties}>
      {/* 旋转与明灭挂内层、下落上浮挂外层：一个元素上只许有一条动画（FB-120 载体×动作同一条口径）。 */}
      <g className={`field-fx-motion ${particle.rotate ? 'field-fx-spin' : ''} ${layer.kind === 'firefly' ? 'field-fx-flicker' : ''}`}>
        {/* 追记三（真人 2026-12-14 19:0x）：雪那层的飘摆挂在这**最内层**独立通道上（左右往复、
            周期与下落那一程解耦）——外层走直线匀速下落、中间层走下落通道、摆再套一层，三层
            各有各的 transform 才互不顶掉（一个元素只许一条动画那条老口径）。 */}
        {layer.kind === 'snow' ? <g className="field-fx-sway">{fieldFxShape(layer, particle)}</g> : fieldFxShape(layer, particle)}
      </g>
    </g>)}</g>;
}
import { findReserve } from '../engine/reserves';
// FB-138（真人 2026-12-14）：随从徽标读生命用同一份 asNumber（无穷档按它的数值读）。
import { asNumber } from '../shared/effectValues';
// FB-121（真人 2026-11-30 的 FB-121，`DEV-141`）：「展示特效」节点诱发的**一次性**特效——与上面那颗常驻徽标
// 是同一对需求的另一半（那条是持有期间一直在场，这条是由节点播一次就没了）。分工也照同一套：
// 落点、档位、时长、几何全在 `shared/effectFlashes.ts`（那边只出数据，连席位色怎么取都算好了），
// 这边只画。它们不进演出队列（那条要给弹窗停留、还会按住玩家的待选择），所以也不产生等待。
import { FLASH_CORE_RADIUS, FLASH_RAY_STROKE, FLASH_RING_RADIUS, FLASH_RING_STROKE, FLASH_RISE_LIFT, FLASH_RISE_POINT, FLASH_DOUBLE_INNER_RADIUS, FLASH_DOUBLE_INNER_STROKE, FLASH_TILE_HALF, FLASH_TILE_RX, FLASH_RAIN_POINT, FLASH_STARBURST_SIZE, FLASH_VORTEX_STROKE, FLASH_SHOCKWAVE_BASE, FLASH_STORM_POINT, FLASH_STORM_MARGIN, flashBannerFontSize, flashBannerTravel, flashBeamPath, flashColor, flashImpactLines, flashRays, flashRainPoints, flashRisePoints, flashScale, flashShockwaveScale, flashStarPath, flashStormPoints, flashSweepGeometry, flashTextSize, flashVignetteRadius, flashVortexPath, isCameraFlashKind, isFullFlashKind } from '../shared/effectFlashes';
import type { BoardFlash } from './useGamePresentation';
// DEV-153（真人 2026-12-05，结构 A2）：镜头那四件（震屏／推近特写／拉远全图／平移聚焦）不在这一层画——
// 由这个 hook 按镜头通道的事件驱动 useBoardCamera 的 shake／glide；这一层只画棋盘通道的十六件。
import { useBoardCameraFx } from './useBoardCameraFx';
// DEV-228（真人 2026-12-21）：「自定义特效」——棋盘／全屏两档画在这一层（markup 白名单清洗＋
// CSS 作用域都在 shared/customEffectRuntime.ts 一份）；镜头档由 useCustomCameraFx 驱动镜头。
import { CUSTOM_EFFECT_FULLSCREEN_DESIGN, sanitizeSvgMarkup, scopeCss } from '../shared/customEffectRuntime';
import { useCustomCameraFx } from './useCustomCameraFx';
// （图标与箭头的画法见 components/PanelGlyph.tsx）
interface Props { focusRequest?: { panel: string; serial: number }; overlay?: import('react').ReactNode; selectablePanels?: string[]; /** FB-031：候选格上写的字样（分叉口「可走」、虫洞节点「可传送」）。 */ choiceTag?: string; positions?: Record<string, string>; cue?: GameEvent; map: MapDefinition; game?: PlayerView; /** FB-030：实时快照。棋盘上的路线叠加层只认它仍然挂起的那条选择，见下方 overlayPending。 */ live?: PlayerView; small?: boolean; selected?: string; onSelect?: (id: string) => void; onMove?: (id: string, x: number, y: number) => void; showIds?: boolean; onInspect?: (panel: Panel, type: PanelType) => void;
  /** FB-071（真人 11-13 13:31）：地图编辑器的自由镜头——打开滚轮缩放与拖动平移，并在画布上给「放大 / 缩小 / 适应整盘」三颗按钮。对局那边不传，镜头仍只跟回合玩家走。 */
  cameraTools?: boolean;
  selectablePlayers?: string[];
  onSelectPlayer?: (id: string) => void;
  /** FB-071（复验加要求，真人 11-13 15:05）：开着才在空白处拖框多选；关掉时拖空白＝平移画布。开关在地图编辑器工具条那两颗按钮上，默认是平移。Shift 点格子加选与这颗无关。 */
  marquee?: boolean;
  /** FB-071：框选出来的那批格子，与 `selected`（属性面板看的那一格）分开画。 */
  multiSelected?: readonly string[];
  /** FB-071：框选完成。`additive` 为真表示 Shift 加选；看不出位移的拖动算「点空白」，传空数组即清空。 */
  onMarqueeSelect?: (ids: string[], additive: boolean) => void;
  /** FB-071：按住 Shift 再点一格＝把它加进 / 挪出多选（这一格就不搬了）。 */
  onPanelToggle?: (id: string) => void;
  /** FB-071：出生点按席位画徽标（下标＝席位，值＝格子 ID，空串表示这一席还没点）。 */
  spawnSeats?: readonly string[];
  /** 真人 2026-11-25 追加（「希望在展示区域期间，将镜头切换至全图」）：对局里正在展示效果范围
   *  （区域演出或常驻的 `areaDisplay`）时为真。棋盘就把 FB-086 那颗「全图」开关自动拨上去、
   *  范围一撤再拨回来——不另造第二套镜头模式，锁定、装下整盘、退出即回到回合玩家都是现成的那条。 */
  autoOverview?: boolean;
  /** FB-121（真人 2026-11-30 的 FB-121，`DEV-141`）：此刻正在这层棋盘上播的那几颗一次性特效。
   *  由「展示特效」节点诱发，随视图事件下发、到点自己消失（排法见 `useGamePresentation.ts`），
   *  纯装饰：`aria-hidden`、不吃指针，没有它棋盘照常。 */
  flashes?: BoardFlash[];
  /** DEV-153（真人 2026-12-05，结构 A2）：镜头通道那几颗（同屏至多一颗、替换式）。
   *  它们不画在这一层——`useBoardCameraFx` 拿它们驱动镜头（震屏／推近／拉远／平移）。 */
  cameraFlashes?: BoardFlash[];
  /** DEV-228 重设计：「自定义特效」的 cue 正在退场（演出队列的 exiting 那一档）。
   *  棋盘那层逐段画的绘制段跟着淡出；镜头段不吃这个（镜头自己到点归位）。 */
  fxExiting?: boolean;
  /** FB-138（真人 2026-12-14）：点棋盘上那颗随从徽标时打开随从明细（对局那边传；地图预览与工坊画布不传）。 */
  onInspectFollower?: (followerId: string) => void;
  /** DEV-240：横幅事件的浮字源（横幅列表＋当前 cue 去重后由 Board 逐条 `pawnFloatFor`）；不传则不画浮字。 */
  floats?: GameEvent[];
}
/**
 * DEV-228：段级兜底，注入到每段的 <style> 里（真人 2026-12-22「delayMs 不排先后」＋「第一版特效颜色纯黑」
 * ＋「每个特效体都要能控制动画：颜色/透明度/位置/大小/角度、非简单直线」）：
 * - **排期**：delayMs＞0 的段根节点挂一次 reveal——`--fx-step-delay` 之前整段藏着（backwards fill 压住第一帧
 *   opacity 0）、到点才显形；delayMs＝0 的段没有「到点之前」，根节点直接 `opacity: 1` 当场显形、**不挂 reveal**
 *   （假时钟下 CSS 动画不推进，挂了 reveal 反而会停在第一帧的 0 上）。段内动画默认从那一刻起跑
 *   （`animation-delay: var(--fx-step-delay)`）。这条与作者 scopeCss 后的同档选择器、排在后面，作者写更具体的
 *   选择器就能盖过它。
 * - **颜色**：`.fx-custom` 容器默认 `fill: var(--fx-color)`——SVG 形状不写 fill 默认是**黑**的，靠继承兜住；
 *   形状自己写 fill／stroke（含 `fill: none` 只描边）就盖过它。
 * - **变换盒**：形状默认 `transform-box: fill-box`＋`transform-origin: center`——SVG 的 transform 默认拿整个
 *   viewBox 当参照系、缩放旋转会绕棋盘某处转而不是绕形状自己；钉到形状自己的盒中心后，大小／角度／位移
 *   （含 `offset-path` 曲线）才绕形状自己走。作者写更具体的选择器（`.fx-custom .某形状`）就能改参照系与原点。
 * 减动效那三道全局闸门把 animation 关掉时退回 `opacity: 1`，静态 markup 仍读得清、只是不再排先后。
 * 退场淡出走 `.board-fx-custom.is-exiting`、不受这条影响（fill 用 backwards、不 forwards 占住 opacity）。
 */
function customStepFallbackCss(rootClass: string, delayMs: number): string {
  const reveal = delayMs > 0
    ? [
        `.${rootClass} { opacity: 1; animation: fx-custom-reveal-${rootClass} 1ms linear backwards; animation-delay: var(--fx-step-delay); }`,
        `@keyframes fx-custom-reveal-${rootClass} { from { opacity: 0; } to { opacity: 1; } }`,
      ]
    : [`.${rootClass} { opacity: 1; }`];
  return [
    ...reveal,
    `.${rootClass} .fx-custom, .${rootClass} .fx-custom * { animation-delay: var(--fx-step-delay); }`,
    `.${rootClass} .fx-custom, .${rootClass} .fx-custom * { transform-box: fill-box; transform-origin: center; }`,
    `.${rootClass} .fx-custom { fill: var(--fx-color); }`,
  ].join('\n');
}
export function Board({ focusRequest, overlay, selectablePanels = [], selectablePlayers = [], onSelectPlayer, choiceTag, cue, positions, map, game, live, small, selected, onSelect, onMove, showIds, onInspect, cameraTools, marquee, multiSelected = [], onMarqueeSelect, onPanelToggle, spawnSeats, autoOverview, flashes, cameraFlashes, fxExiting, onInspectFollower, floats }: Props) {
  const [drag, setDrag] = useState<string>();
  // FB-071：编辑器里的橡皮筋框选（棋盘坐标，画在 svg 里所以跟着镜头一起缩放）与「按住空格平移」的按键状态。
  const [marqueeBox, setMarqueeBox] = useState<{ x0: number; y0: number; x1: number; y1: number; additive: boolean }>();
  const spaceDown = useRef(false);
  // 框选抬手后浏览器还会补一次 click（落点可能正好在一格上），不吃掉它就会把刚框好的多选清空。
  const marqueeDragged = useRef(false);
  const focusedPress = useRef<{ target: Element; pointerId: number; x: number; y: number; started: number } | undefined>(undefined);
  const submittedTouch = useRef<Element | undefined>(undefined);
  const press = useInspectPress<SVGGElement>();
  const layout = mapBoardLayout(map);
  // 选择时同格棋子拉开，取景也要包含它们，避免边缘格子的候选被裁掉。
  if (selectablePlayers.length && game) for (const player of game.players) {
    const position = positions?.[player.id] ?? player.position;
    const panel = map.panels.find(panel => panel.id === position);
    if (!panel) continue;
    const occupants = game.players.filter(unit => (positions?.[unit.id] ?? unit.position) === position);
    const x = panel.x + (occupants.indexOf(player) - (occupants.length - 1) / 2) * 42;
    layout.left = Math.min(layout.left, x - 55);
    layout.right = Math.max(layout.right, x + 55);
    layout.top = Math.min(layout.top, panel.y - 70);
  }
  const maxX = layout.right - layout.left, maxY = layout.bottom - layout.top;
  const positionOf = (player: { id: string; position: string }) => positions?.[player.id] ?? player.position;
  const movement = cue?.presentation?.type === 'move' ? cue.presentation : undefined;
  const active = game?.players[game.turn];
  // FB-016：本回合轨迹常驻棋盘——正在演出时按当前移动画，被「是否停留」这类选择打断时
  // 走过的路不消失；遇到路径选择（分叉口）再把每条可行路线也画出来。
  const walkedPath = (() => {
    if (!active || !game) return null;
    const events = game.events;
    let start = -1;
    for (let i = events.length - 1; i >= 0; i--) { const presentation = events[i].presentation; if (presentation?.type === 'turn' && presentation.actor === active.id) { start = i; break; } }
    const path: string[] = [];
    for (const event of events.slice(start + 1)) {
      const presentation = event.presentation;
      if (presentation?.type === 'move' && presentation.actor === active.id && presentation.method === 'walk') for (const id of presentation.path) if (id !== path.at(-1)) path.push(id);
    }
    return path.length > 1 ? path : null;
  })();
  const liveWalk = movement?.method === 'walk' && movement.actor === active?.id ? movement.path : null;
  // FB-030：棋盘上的路线叠加层（分叉线、未来路线、走过的路常驻）只认「实时快照里仍然挂起的那条选择」。
  // 回放队列的中间步会把 pending 保留成上一条（playbackSteps 有意如此，免得实时选择挂到排队演出上），
  // 于是答完分叉选择之后，后面每一步移动仍以为那条选择还挂着——没被选中的路线就在移动过程中一直显示。
  // 只有回放视图与实时快照指的是同一条选择（即已经追上实时）时才画这些叠加层。
  const overlayPending = live ? (live.pending && game?.pending?.id === live.pending.id ? game.pending : undefined) : game?.pending;
  // 只在移动被「是否停留 / 路线选择 / 虫洞节点」这类中断性选择挡住时常驻；
  // 回合走完回到掷骰等待（standby）时轨迹照旧收起，不误伤既有时序。
  const interrupted = !!overlayPending && !!active && overlayPending.actor === active.id && ['path', 'home', 'warpNode'].includes(overlayPending.kind);
  const trailPath = liveWalk ?? (interrupted ? walkedPath : null);
  const trailPanels = trailPath ? trailPath.map(id => map.panels.find(panel => panel.id === id)).filter((panel): panel is Panel => !!panel) : [];
  const trailStart = map.panels.find(panel => panel.id === (trailPanels.at(-1)?.id ?? (active && positionOf(active))));
  const forkPanels = overlayPending && active && overlayPending.actor === active.id && overlayPending.kind === 'path'
    ? overlayPending.options.map(option => map.panels.find(panel => panel.id === option.value)).filter((panel): panel is Panel => !!panel) : [];
  // FB-016 返工：中断的不只是「走过的路」——还要按剩余步数（view.movement）枚举从落脚点出发
  // 的所有可能继续路线，把每条边的并集画成更淡的虚线，玩家在「是否停留 / 选路线」时看得见未来。
  const futureSegments = (() => {
    const steps = game?.movement ?? 0;
    if (!interrupted || overlayPending?.kind === 'warpNode' || steps < 1 || !trailStart) return [];
    const depth = Math.min(steps, 8);
    const byId = new Map(map.panels.map(panel => [panel.id, panel]));
    const edges = new Set<string>();
    const walk = (panel: Panel, left: number, visited: Set<string>) => {
      if (left <= 0) return;
      for (const exitId of panel.exits) {
        const next = byId.get(exitId);
        if (!next || visited.has(exitId)) continue;
        edges.add([panel.id, exitId].sort().join('>'));
        walk(next, left - 1, new Set([...visited, exitId]));
      }
    };
    walk(trailStart, depth, new Set([...(trailPath ?? []), trailStart.id]));
    return [...edges].flatMap(edge => {
      const [a, b] = edge.split('>').map(id => byId.get(id));
      return a && b ? [[a, b] as const] : [];
    });
  })();
  const turn = active && !cameraTools ? `${map.id}:${game?.chapter}:${active.id}` : undefined;
  // FB-086：对局「全图」模式的开关（口径与为什么这么做写在下面镜头那一段）。
  const [overview, setOverview] = useState(false);
  // 真人 2026-11-25 追加（「希望在展示区域期间，将镜头切换至全图」）：范围在展示时自动看整盘。
  // 玩家在这期间自己按「全图」把它关掉，就尊重他——`autoDismissed` 只在这一次展示里有效，
  // 下一个范围（或范围撤掉）又回到默认，不会一次点击就永久关掉这个行为。
  const [autoDismissed, setAutoDismissed] = useState(false);
  useEffect(() => { setAutoDismissed(false); }, [autoOverview]);
  const wholeBoard = !cameraTools && (overview || (!!autoOverview && !autoDismissed));
  const matchId = game?.id;
  // DEV-169（真人 2026-12-09：「切回玩家镜头后要保留之前的放大倍率」）：进「全图」那颗 effect 把
  // `playerZoom`（未锁定时一直跟着玩家镜头的倍率，见下面镜头那一段）快照进这份 ref，退出时原样还原。
  // 换局（含重开、换地图）回到默认跟随的同时把快照清掉——这一局的镜头口味不该带到下一局。
  const overviewZoom = useRef<number | undefined>(undefined);
  // 换一局（含重开、换地图）回到默认跟随：这一局的镜头口味不该带到下一局。
  useEffect(() => { setOverview(false); overviewZoom.current = undefined; }, [matchId]);
  // FB-031：虫洞节点这类「不在脚下、但要你点棋盘选」的候选——从落脚点直接画一条带箭头的指引线过去。
  // 紧邻的分叉候选已经由 forkPanels 画过，这里只补其余区域（传送节点可能在棋盘另一头）。
  const choiceRoutes = (() => {
    if (!selectablePanels.length) return [];
    const taken = new Set([...forkPanels.map(panel => panel.id), ...(game && active ? [positionOf(active)] : [])]);
    return selectablePanels.filter(id => !taken.has(id)).map(id => map.panels.find(panel => panel.id === id)).filter((panel): panel is Panel => !!panel);
  })();
  // FB-006：落脚点（含演出分步位置）变化即驱动镜头全程跟随回合玩家。
  // FB-086（真人 2026-11-20 15:03，原话「对局中地图开启“全图”选项时，镜头不再跟随玩家」＋
  // 「选择“全图”时，镜头默认装下整个地图，且不能进行移动」）：改口径之前那颗「全图」只是
  // **一次性**取景——点一下把视野复位到整盘，可 `turn` 一变，下面那段跟随就把镜头重新拉回棋子
  // 身上、还顺手放大到 1.55 档，“看整张地图”在对局里根本保持不住。现在它是一颗开关：
  // 开着就把 `locked` 交给镜头（不跟随、不能拖动平移、滚轮缩放一并停掉），
  // 退出走「再点一次全图」或「当前玩家」，那两条都会立刻回到回合玩家身上（当面确认过的口径）。
  // DEV-228（真人 2026-12-22「镜头特效时镜头重新锁定回回合玩家」＋「全图期间通过特效也能控制镜头、播完恢复全图」）：
  // 一颗镜头特效正在驱动镜头时（展示特效的镜头通道有颗、或自定义特效的 cue 带镜头段），镜头归这颗特效所有——
  // useBoardCamera 把全图锁定与两段跟随都让开（fxOwned），特效播完归位、全图照旧钉回整盘。
  const cameraFxActive = (cameraFlashes?.length ?? 0) > 0 || (cue?.presentation?.type === 'customEffect' && cue.presentation.steps.some(step => step.camera));
  const camera = useBoardCamera(maxX, maxY, turn,
    map.panels.find(panel => panel.id === (active && positionOf(active))),
    active ? `${turn}:${positionOf(active)}` : undefined,
    movement ? movementStepMs(movement) : undefined,
    { origin: { x: layout.left, y: layout.top }, locked: wholeBoard, fxOwned: cameraFxActive, ...(cameraTools ? { freeLook: true, zoomMin: 0.6 } : {}) });
  const focusedSerial = useRef<number>(undefined);
  useEffect(() => {
    if (!focusRequest || focusedSerial.current === focusRequest.serial) return;
    const panel = map.panels.find(p => p.id === focusRequest.panel);
    if (!panel) return;
    setOverview(false); setAutoDismissed(true);
    if (wholeBoard) return;
    camera.cancelFx();
    camera.setView(panel.x, panel.y, Math.max(1.55, camera.zoom));
    focusedSerial.current = focusRequest.serial;
  }, [focusRequest, wholeBoard]);
  // DEV-169：`playerZoom` 在未锁定的每一次渲染里都跟着玩家镜头的当前倍率（与 useBoardCamera 里
  // lockedRef／cameraRef 那几处同一写法）。进全图那一次提交里 zoom 已经被复位成 1（按钮处理器与下面
  // 那个 effect 都在同一批里 reset），所以只在未锁定时写——进全图那一刻这份 ref 里留着的才是
  // 玩家自己调过的那一份。
  const playerZoom = useRef(camera.zoom);
  if (!wholeBoard) playerZoom.current = camera.zoom;
  // 进入「看整盘」（玩家按的或范围展示带的）那一刻就把视野复位到整盘——与那颗按钮同一动作；
  // 同时把 `playerZoom` 快照进 `overviewZoom`（DEV-169）。撤掉时镜头自己那段 `locked` 变化会立刻回到
  // 回合玩家身上（FB-086 定的口径，它顺带把倍率取到 1.55 的下限），这一边排在它之后再把倍率还原成
  // 快照那份——玩家自己调过倍率就按他的来（低于 1.55 也保留），没调过才落到跟随那档。
  useEffect(() => {
    if (wholeBoard) { overviewZoom.current = playerZoom.current; camera.reset(); }
    else if (overviewZoom.current !== undefined) { camera.setZoom(overviewZoom.current); overviewZoom.current = undefined; }
  }, [wholeBoard]);
  const { svg } = camera;
  // FB-071（真人 11-13 13:31）：编辑器取景的包围盒＝所有格子的中心点各外扩 60（34×34 的格子连同编号文字都装得下）。
  // 「适应整盘」就是把它框进画布：8 格小图因此能放大看，48 格大图也不会切掉边。
  const fitBox = (() => {
    if (!cameraTools || !map.panels.length) return undefined;
    const xs = map.panels.map(item => item.x);
    const ys = map.panels.map(item => item.y);
    const left = Math.min(...xs) - 60, right = Math.max(...xs) + 60;
    const top = Math.min(...ys) - 60, bottom = Math.max(...ys) + 60;
    return { x: (left + right) / 2, y: (top + bottom) / 2, width: right - left, height: bottom - top };
  })();
  // FB-071：按住空格＝平移画布（拖空白已经让给框选了）。焦点在输入控件里时空格照旧是打字，不抢。
  useEffect(() => {
    if (!cameraTools) return;
    const typing = (node: EventTarget | null) => {
      const element = node as HTMLElement | null;
      return !!element && (element.tagName === 'INPUT' || element.tagName === 'TEXTAREA' || element.tagName === 'SELECT' || element.isContentEditable);
    };
    const down = (event: KeyboardEvent) => { if (event.code === 'Space' && !typing(event.target)) spaceDown.current = true; };
    const up = (event: KeyboardEvent) => { if (event.code === 'Space') spaceDown.current = false; };
    window.addEventListener('keydown', down);
    window.addEventListener('keyup', up);
    return () => { window.removeEventListener('keydown', down); window.removeEventListener('keyup', up); };
  }, [cameraTools]);
  function boardPoint(event: { clientX: number; clientY: number }) {
    const matrix = svg.current?.getScreenCTM();
    return matrix ? new DOMPoint(event.clientX, event.clientY).matrixTransform(matrix.inverse()) : undefined;
  }
  function capturePress(event: React.PointerEvent<SVGSVGElement>) {
    if (!event.isPrimary || event.button !== 0) { focusedPress.current = undefined; return; }
    // 棋子会停止冒泡，全图锁定也会让相机提前返回，故在捕获阶段清掉上次手势。
    camera.dragged.current = false; marqueeDragged.current = false;
    submittedTouch.current = undefined; focusedPress.current = undefined;
    const target = (event.target as Element).closest('.board-pawn.pawn-choice,.board-panel.choice');
    if (target && document.activeElement === target && ['touch', 'pen'].includes(event.pointerType)) {
      focusedPress.current = { target, pointerId: event.pointerId, x: event.clientX, y: event.clientY, started: performance.now() };
    }
  }
  function captureRelease(event: React.PointerEvent<SVGSVGElement>) {
    const press = focusedPress.current;
    focusedPress.current = undefined;
    if (!press || press.pointerId !== event.pointerId || camera.dragged.current || marqueeDragged.current
      || performance.now() - press.started >= 500 || Math.hypot(event.clientX - press.x, event.clientY - press.y) > 8
      || !press.target.contains(event.target as Node)) return;
    const player = press.target.getAttribute('data-player'), panel = press.target.getAttribute('data-panel');
    if (player && selectablePlayers.includes(player)) onSelectPlayer?.(player);
    else if (panel && selectablePanels.includes(panel)) onSelect?.(panel);
    else return;
    // 部分触屏只产生 pointerup、不补 click；已聚焦目标的再次轻点在这里提交。
    // 若浏览器随后补 click，捕获阶段吃掉同一手势的那次，避免重复发送。
    submittedTouch.current = press.target;
    event.preventDefault();
  }
  /** FB-071：画布上的按下分三种——按住空格或按着中键＝平移；鼠标在空白处拖＝橡皮筋框选；手机拖空白仍是平移。 */
  function canvasDown(event: React.PointerEvent<SVGSVGElement>) {
    if (!cameraTools) { camera.pointerDown(event); return; }
    if (event.button === 1 || spaceDown.current) { event.preventDefault(); camera.pointerDown(event); return; }
    if (event.button !== 0 || !marquee || event.pointerType !== 'mouse') { camera.pointerDown(event); return; }
    // 只有落在空白处的按下才开始框选——按在格子上时（出生点模式、连接模式下格子的按下不会自己截走事件）
    // 仍归格子自己管，否则框选会把这一下的 click 吞掉，点选出生点与连线都点不动。
    if ((event.target as Element | null)?.closest('[data-panel]')) return;
    const point = boardPoint(event);
    if (!point) return;
    event.currentTarget.setPointerCapture(event.pointerId);
    marqueeDragged.current = false;
    setMarqueeBox({ x0: point.x, y0: point.y, x1: point.x, y1: point.y, additive: event.shiftKey });
  }
  function canvasMove(event: React.PointerEvent<SVGSVGElement>) {
    if (marqueeBox) {
      const point = boardPoint(event);
      if (point) setMarqueeBox(box => box ? { ...box, x1: point.x, y1: point.y } : box);
      return;
    }
    camera.pointerMove(event);
    if (!game) move(event);
  }
  /** 框选命中＝格子中心落在矩形里（格子只有 34×34，按中心最不容易误伤邻格）；看不出位移的算「点空白」。 */
  function canvasUp(event: React.PointerEvent<SVGSVGElement>) {
    camera.pointerEnd(event);
    setDrag(undefined);
    const box = marqueeBox;
    if (!box) return;
    setMarqueeBox(undefined);
    marqueeDragged.current = true;
    const left = Math.min(box.x0, box.x1), right = Math.max(box.x0, box.x1);
    const top = Math.min(box.y0, box.y1), bottom = Math.max(box.y0, box.y1);
    if (right - left < 6 && bottom - top < 6) {
      if (!box.additive) onMarqueeSelect?.([], false);
      return;
    }
    onMarqueeSelect?.(map.panels.filter(item => item.x >= left && item.x <= right && item.y >= top && item.y <= bottom).map(item => item.id), box.additive);
  }
  // 框选出来的那一批：与属性面板看的那一格（selected）分开放，删的时候一起删。
  const picked = new Set(multiSelected);
  function move(event: React.PointerEvent) {
    if (!drag || !onMove || !svg.current) return;
    const matrix = svg.current.getScreenCTM(); if (!matrix) return;
    const point = new DOMPoint(event.clientX, event.clientY).matrixTransform(matrix.inverse());
    onMove(drag, Math.max(25, Math.min(1950, Math.round(point.x))), Math.max(25, Math.min(1550, Math.round(point.y))));
  }
  function type(p: Panel) {
    if (game?.players.some(player => player.home === p.id)) return 'home';
    const base = game?.chapterOverrides[p.id] ?? game?.panelOverrides[p.id] ?? p.type;
    return game?.bossActive && base === 'encounter' ? 'boss' : base;
  }
  // FB-100 第二轮（dev 2026-11-23 23:33：「显示的事件并非房间设置启用的事件，而是地图原本的事件
  // （之前选用的地图正好是 4 个事件而已）。需要显示的是实际房间设置采用的事件」）。
  // 根因不在排版：房主在等待室覆盖过的那份清单只在**开局那一刻**写进引擎自己那份克隆目录
  // （`engine/game.ts` 里 `s.catalog.maps[mapId].events = settings.fieldEvents`），而联机时浏览器上那份
  // `catalog` 是按内容哈希从**房间作品**重建成形的（`src/client/useRoom.ts`：`game.catalog` 换成那份重建结果），
  // 那份克隆根本不下发，所以这块圆盘读回来的是地图自带的项——项数也就正好是地图那几项。
  // 这里不再依赖目录里那份副本，直接按等待室那一份判据现算（`shared/matchSettings.ts` 的
  // `matchSettingsFieldEvents`）：房主覆盖过就用那份，没覆盖（null）才照地图。没有第二套规矩。
  const listedEvents = matchSettingsFieldEvents(game?.settings, map.events);
  /**
   * FB-121（真人 2026-11-30 的 FB-121，`DEV-141`）：「展示特效」节点那一颗落在哪儿。
   * **落点与退让引擎已经算完了**（挂在谁／哪一格／读不到就退到画面中央，见 `shared/effectFlashes.ts` 的
   * `resolveFlash`），这边只把它换成坐标：
   * ① 挂在单位——跟着那颗棋子的**演出位置**走（`positions` 是逐帧位置），所以棋子还在半路时特效不会
   *    提前落在终点；纵向抬 26 与棋子中心对齐（画法和上面 `board-pawn` 那一组同一个数）；
   * ② 落在格子——就是格子中心；
   * ③ 画面中央——当前视野正中（镜头跟着棋子时那也就是棋子正中，与中央弹窗同一个位置）。
   * 视图里读不到那个落点（人离场了、换图了）就同样退到画面中央，与引擎那条同一形状。
   * 画面中央那一档的尺寸按镜头缩放反算回去（viewBox 每放大一档、1 用户单位就少占一屏像素），
   * 免得作者把镜头放大四倍时一颗闪光也跟着涨成四倍大；挂在棋子与格子上的两档则跟着棋盘一起缩放，
   * 因为它就该是棋盘上那么大一块。
   */
  function flashSeatColor(flash: EffectFlash): string | undefined {
    const holder = flash.unit ? game?.players.find(player => player.id === flash.unit) : undefined;
    const actor = flash.actor ? game?.players.find(player => player.id === flash.actor) : undefined;
    const seat = holder?.seat ?? actor?.seat;
    return seat === undefined ? undefined : SEAT_COLORS[seat];
  }
  function flashPlacement(flash: EffectFlash): { x: number; y: number; scale: number; color: string } {
    const power = flashScale(flash.power), color = flashColor(flash.tone, flashSeatColor(flash));
    const center = () => ({ x: camera.viewCenter.x, y: camera.viewCenter.y, scale: power / camera.zoom, color });
    if (flash.anchor === 'unit' && flash.unit && game) {
      const player = game.players.find(unit => unit.id === flash.unit);
      const panel = player && map.panels.find(item => item.id === positionOf(player));
      if (player && panel) {
        // 与上面那段棋子同一套同格错位（17 一档），两颗特效才不会挤成一朵。
        const occupants = game.players.filter(unit => positionOf(unit) === panel.id);
        const offset = (occupants.indexOf(player) - (occupants.length - 1) / 2) * 17;
        return { x: panel.x + offset, y: panel.y - 26, scale: power, color };
      }
      return center();
    }
    if (flash.anchor === 'panel' && flash.panel) {
      const panel = map.panels.find(item => item.id === flash.panel);
      if (panel) return { x: panel.x, y: panel.y, scale: power, color };
      return center();
    }
    return center();
  }
  /**
   * DEV-153：全屏八件的**显示区域矩形**与镜头四件的驱动。
   * 真人 2026-12-05 16:1x 第二轮：「现在的全屏特效是在『整个棋盘』而非整个『棋盘显示区域』的，
   * 应当是后者」——所以那块矩形不再是 `mapBoardLayout` 的棋盘矩形（宽屏下棋盘边界之外那圈
   * 留白区会露出来），而是**棋盘实际显示的那块视口**：把 svg 的四个屏幕角经
   * `getScreenCTM().inverse()` 换回用户坐标，镜头缩放／平移／震屏／窗口大小变化都跟着走。
   * 量法：`useLayoutEffect` 里量（提交之后、绘制之前——相机每动一步重排一遍，量完那一笔
   * 赶在同帧绘制前落进 DOM，屏幕上不留缝），加一只 `ResizeObserver` 兜窗口变化
   * （viewBox 不变而视口变的那一档）。棋盘矩形（`boardRect`）只当第一帧的兜底（svg 还没挂上）。
   * 冲击波与放射线那两件的「原点」另读当前视野正中（`camera.viewCenter`），跟着镜头走。
   * 镜头四件走 `useBoardCameraFx`：pointOf 复用上面 `flashPlacement` 的 x／y（与棋盘十六件同一条
   * 退让梯子），整盘中心现递给「拉远全图」（那一件取景的是**棋盘**，不是显示区域）；
   * 「全图」锁定期间一律不播（`wholeBoard` 那一档）。
   */
  const boardRect = { x: layout.left, y: layout.top, width: maxX, height: maxY };
  const [viewRect, setViewRect] = useState(boardRect);
  const measureViewRect = useCallback(() => {
    const node = svg.current;
    const matrix = node?.getScreenCTM();
    const box = node?.getBoundingClientRect();
    if (!node || !matrix || !box || box.width < 1 || box.height < 1) return;
    const topLeft = new DOMPoint(box.left, box.top).matrixTransform(matrix.inverse());
    const bottomRight = new DOMPoint(box.right, box.bottom).matrixTransform(matrix.inverse());
    const next = { x: topLeft.x, y: topLeft.y, width: bottomRight.x - topLeft.x, height: bottomRight.y - topLeft.y };
    // 同一帧里量出同样的值就原地不动（React 按引用相等跳过重渲），量出真变化才落状态。
    setViewRect(previous => (Math.abs(previous.x - next.x) < 0.01 && Math.abs(previous.y - next.y) < 0.01
      && Math.abs(previous.width - next.width) < 0.01 && Math.abs(previous.height - next.height) < 0.01 ? previous : next));
  }, [svg]);
  useLayoutEffect(() => { measureViewRect(); }, [camera.viewBox, measureViewRect]);
  useEffect(() => {
    const node = svg.current;
    if (!node || typeof ResizeObserver === 'undefined') return undefined;
    const observer = new ResizeObserver(() => measureViewRect());
    observer.observe(node);
    return () => observer.disconnect();
  }, [svg, measureViewRect]);
  const drawnFlashes = (flashes ?? []).filter(item => !isCameraFlashKind(item.flash.kind));
  // FB-137（DEV-192）：此刻地图上正在场的场地特效——全局实例里配了 fieldFx 的那几帧。
  // FB-143：场地卡展开后也进同一份合并/封顶/层序（场地算最新一份来源）。
  // 持有者过滤在这里做（`owner === '__global'`），合并／封顶三类／固定层序全在 `fieldFxLayers`；
  // 全局层席位色按**当前回合玩家**现取；场地层席位色按展开这张场地卡的使用者席位（随从展开取主人席位）。
  const fieldFxSeatColor = active ? SEAT_COLORS[active.seat] : undefined;
  const fieldOwner = game?.field ? (game.players.find(p => p.id === game.field!.owner) ?? game.players.find(p => p.follower?.id === game.field!.owner)) : undefined;
  const fieldFxActive = game ? fieldFxLayers({
    reserves: game.reserves?.filter(effect => effect.owner === GLOBAL_EFFECT_OWNER),
    field: game.field ? { definitionId: game.field.card.definitionId, seat: fieldOwner?.seat } : undefined,
    lookup: withDisplayOwnerImage(id => findReserve(game.catalog, id) ?? game.catalog.cards[id], game.catalog),
  }) : [];
  // 追记拍板 2026-12-14：横幅文本那一帧单独画在低层（格子下方、地图背景图片上方，见 svg 里那组
  // `field-fx-banner-layer`）；其余几种照旧压棋子上方（下面那组 `field-fx-layer`）。
  // 封顶三类／合并／密度不变，仍全在 `fieldFxLayers` 里定。
  const fieldFxTopLayers = fieldFxActive.filter(layer => layer.kind !== 'iconBanner');
  const fieldFxBannerLayers = fieldFxActive.filter(layer => layer.kind === 'iconBanner');
  const fieldFxLayerColor = (layer: FieldFxLayer) => flashColor(layer.tone, layer.seat !== undefined ? SEAT_COLORS[layer.seat] : fieldFxSeatColor);
  useBoardCameraFx(camera, cameraFlashes ?? [], !!game && !cameraTools, flash => { const placed = flashPlacement(flash); return { x: placed.x, y: placed.y }; }, { x: layout.left + maxX / 2, y: layout.top + maxY / 2 });
  // DEV-228 重设计：「自定义特效」的 cue——绘制段（steps 里带 scope 的）画在下面那一层
  // （棋盘之上那层特效叠层里）；镜头段（steps 里带 camera 的）交给 useCustomCameraFx 按各自
  // delayMs 排成时间线驱动镜头。glide 的缺省落点＝触发者所在格，读不到退整盘正中。
  const customCue = cue?.presentation?.type === 'customEffect' ? cue.presentation : undefined;
  // DEV-228（真人 2026-12-22「该节点能控制镜头退出全图模式吗」）：某一段带 exitOverview 时，这颗特效要求镜头
  // **永久退出「全图」**（解锁回玩家镜头、之后不再钉回整盘）——与「当前玩家」按钮同一对动作。默认的镜头段在全图
  // 期间也播、播完自动归位全图（fxOwned 那条）；标了 exitOverview 就是要把全图退掉不回来。
  const customExitOverview = customCue?.steps.some(step => step.exitOverview) ?? false;
  useEffect(() => {
    if (customExitOverview) { setOverview(false); setAutoDismissed(true); }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [customExitOverview, cue?.seq]);
  const cameraSegments = customCue?.steps.filter(step => step.camera).map(step => ({ delayMs: step.delayMs, durationMs: step.durationMs, camera: step.camera!, ...(step.x !== undefined && { x: step.x }), ...(step.y !== undefined && { y: step.y }) })) ?? [];
  useCustomCameraFx(camera, customCue ? { seq: cue!.seq, segments: cameraSegments } : undefined, !!game && !cameraTools, () => {
    const actor = customCue?.actor;
    const panel = actor ? map.panels.find(item => item.id === game?.players.find(player => player.id === actor)?.position) : undefined;
    return panel ? { x: panel.x, y: panel.y } : { x: layout.left + maxX / 2, y: layout.top + maxY / 2 };
  });
  return <>{game && !cameraTools && <div className="board-camera" aria-label={t('room.ui.s217')}>
    {/* DEV-169（真人 2026-12-09：对局内地图的缩放从放大／缩小两颗按钮改为滑条）：1 倍＝看得见整盘、
        MAX_ZOOM 封顶，读数复用工坊那根 `.map-zoom-readout`。「全图」期间镜头钉在整盘上，
        滑条变灰不可调（`disabled={wholeBoard}`，样式在 game-stage.css），退出全图回到玩家镜头时
        恢复进全图前的倍率（上面 overviewZoom 那份记忆）。步进 0.01（真人第三轮：滚轮或跟随档的
        倍率常落在 0.1 网格外，一碰滑条就被吸附弹一小档）；`--zoom-fill` 给自绘轨道画填色那截。 */}
    <span className="zoom-slider" title={wholeBoard ? t('room.ui.overview_zoom_off') : t('room.ui.zoom_hint')}>
      <input type="range" min={1} max={MAX_ZOOM} step={0.01} value={camera.zoom} disabled={wholeBoard}
        aria-label={t('room.ui.zoom_slider')}
        style={{ '--zoom-fill': `${((camera.zoom - 1) / (MAX_ZOOM - 1)) * 100}%` } as React.CSSProperties}
        onChange={event => camera.setZoom(Number(event.target.value))} />
      <output className="map-zoom-readout">{Math.round(camera.zoom * 100)}%</output>
    </span>
    <button className="button secondary" aria-pressed={wholeBoard} title={wholeBoard ? t('room.ui.overview_off') : t('room.ui.overview_on')} onClick={() => { const next = !wholeBoard; setOverview(next); if (next) camera.reset(); else setAutoDismissed(true); }}>{t('room.ui.jsx.3')}</button>
    <button className="button secondary" onClick={() => { setOverview(false); setAutoDismissed(true); camera.recenter(); }}>{t('room.ui.jsx.4')}</button>
  </div>}{cameraTools && <div className="board-camera map-camera" aria-label={t('workshop.map.camera_group')}>
    <button className="button secondary" onClick={() => camera.scale(1.4)}>{t('workshop.map.zoom_in')}</button>
    <button className="button secondary" onClick={() => camera.scale(1 / 1.4)}>{t('workshop.map.zoom_out')}</button>
    <button className="button secondary" onClick={() => { if (fitBox) camera.fitTo(fitBox); }}>{t('workshop.map.zoom_fit')}</button>
    <span className="map-zoom-readout" title={t('workshop.map.zoom_hint')}>{Math.round(camera.zoom * 100)}%</span>
  </div>}<svg ref={svg} className={`board-svg ${game ? 'game-board' : ''} ${small ? 'small' : ''} ${onMove ? 'editable' : ''}`} viewBox={camera.viewBox} onPointerDownCapture={capturePress}
    onPointerMoveCapture={event => { const press = focusedPress.current; if (press && Math.hypot(event.clientX - press.x, event.clientY - press.y) > 8) focusedPress.current = undefined; }}
    onPointerUpCapture={captureRelease}
    onPointerCancelCapture={() => { focusedPress.current = undefined; }}
    onPointerDown={canvasDown}
    onPointerMove={canvasMove}
    onPointerUp={canvasUp}
    onPointerLeave={camera.pointerEnd}
    onPointerCancel={canvasUp}
    onClickCapture={event => { if (event.detail && submittedTouch.current?.contains(event.target as Node)) { submittedTouch.current = undefined; event.stopPropagation(); event.preventDefault(); return; } if (marqueeDragged.current) { marqueeDragged.current = false; event.stopPropagation(); event.preventDefault(); return; } if ((game || marqueeBox || cameraTools) && camera.dragged.current && event.detail) event.stopPropagation(); }}
    aria-label={t('roomx.5259', { p0: map.name })}>
    {/* DEV-176 追记（真人：「箭头的部分不是很好看，头儿可以更大一点」）：箭头三角加宽加长（底边占满
        viewBox 高度、尖头顶到底），整枚 marker 放大（5→7）；refX 按「尖头离顶点的距离不变」换算
        （21×0.5＝10.5px → 15×0.7＝10.5px），所以头儿变大只朝来路伸、不挪位。 */}
    {/* DEV-176 追记二：箭头与线同一套结构——白晕圈三角垫底＋深色三角在上面（不再描边勾白圈）；
        markerUnits 改 userSpaceOnUse，箭头尺寸不再跟着线身 stroke-width 走。viewBox 留两圈边给晕圈。
        追记三（真人：「头又有些太大了，稍微再小一点」）：整枚 ×0.8（19.6→15.75，scale 1.4→1.125），
        refX 照「尖头离顶点 21 世界单位」重算（28.17−9.5＝18.67 viewBox × 1.125＝21）——头朝来路缩、尖头落点不动。 */}
    <defs><marker id={`arrow-${small ? 'small' : 'big'}`} viewBox="-2 -2 14 14" refX="28.17" refY="5" markerWidth="15.75" markerHeight="15.75" markerUnits="userSpaceOnUse" orient="auto"><path className="board-route-arrow-halo" d="M -1 -0.5 L 10.5 5 L -1 10.5 Z" /><path className="board-route-arrow" d="M 0 0.5 L 9.5 5 L 0 9.5 Z" /></marker><marker id={`arrow-choice-${small ? 'small' : 'big'}`} viewBox="0 0 10 10" refX="25" refY="5" markerWidth="6" markerHeight="6" orient="auto"><path d="M 0 1 L 8 5 L 0 9" fill="none" stroke="#c2734b" strokeWidth="2" /></marker><pattern id="board-dots" width="22" height="22" patternUnits="userSpaceOnUse"><circle cx="1" cy="1" r="1" fill="#dedfd4" /></pattern>
        {/* 「擦除高光」动作那条扫光的带子用的渐变：中间亮、两头透明，斜着扫过本体（仍是代码内素材，不引文件）。 */}
        <linearGradient id="pawn-display-shine" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stopColor="#ffffff" stopOpacity="0" /><stop offset="0.45" stopColor="#ffffff" stopOpacity=".72" /><stop offset="1" stopColor="#ffffff" stopOpacity="0" /></linearGradient></defs>
    {/* DEV-173：背景图片画在点阵与格子之下（没配／没加载出来时整层为空）。棋盘矩形与编辑器同一份
        （mapBoardLayout），平铺／单张的几何都在 shared/mapBackground.ts 一处算。 */}
    <MapBackgroundLayer background={map.background} layout={layout} />
    {/* FB-143：场地卡的背景图片层级高于地图背景、低于棋盘内容；按显示区域等比铺满、不随地图拖动。 */}
    <FieldBackgroundLayer background={game?.field ? game.catalog.cards[game.field.card.definitionId]?.background : undefined} rect={viewRect} />
    <rect x={layout.left} y={layout.top} width={maxX} height={maxY} fill="url(#board-dots)" opacity=".6" />
    {/* FB-137 追记（真人 2026-12-14「横幅文字的显示层级调低」）：横幅文本那一帧例外——**格子下方、
        地图背景图片上方**，单独一组：连线、格子、棋子都压得住它，沉进氛围层；其余几种照旧压
        棋子上方（见下面那组 `field-fx-layer`）。画法与豁免闸门与顶层共用同一套。 */}
    {!!fieldFxBannerLayers.length && <g className="field-fx-layer field-fx-banner-layer" aria-hidden="true">
      {fieldFxBannerLayers.map(layer => <FieldFxLayerView key={layer.kind} layer={layer} rect={viewRect} color={fieldFxLayerColor(layer)} />)}
    </g>}
    {/* DEV-176：连线压得住背景图——每条路线先垫一圈白色晕圈（board-route-halo，只比线身宽一圈多一点），
        线身走深色（board-route-line），箭头黑实心＋白描边（board-route-arrow）。样式在 styles.css 一处，
        深色档与编辑器画布（workshop/MapCanvas.tsx）共用。 */}
    {map.panels.flatMap(p => p.exits.map(exit => { const to = map.panels.find(n => n.id === exit); return to ? <g key={`${p.id}-${exit}`} className="board-route">
      <line className="board-route-halo" x1={p.x} y1={p.y} x2={to.x} y2={to.y} />
      <line className="board-route-line" x1={p.x} y1={p.y} x2={to.x} y2={to.y} markerEnd={`url(#arrow-${small ? 'small' : 'big'})`} />
    </g> : null; }))}
    {!onMove && <BoardTitle name={map.name} position={layout.title} chapter={game?.chapter} deckCount={game?.deckCount}
      /* FB-075（真人 2026-11-13 22:10）：圆盘下面写明这张地图带了哪些场地事件，正在生效的那几个标出来。
         工坊画布、概览页与地图预览没有对局状态，那边一律按「未生效」画。
         FB-100（dev 2026-11-23 18:33：「…并提供更多方式确认目前的所有场景事件」）：清单最多两行八项，
         再多在这里收成「等 N 项」，同时把**全量**名单挂进原生 `<title>`——鼠标停在圆盘那几行上就能看全，
         不必因为收起来就查不到。右边那块「场地事件」清单本来就把这一局带的每一项都列着（Play.tsx），
         两边读的都是上面那份 `listedEvents`（房主覆盖过就用那份，没覆盖才照地图）。 */
      events={listedEvents.map(event => ({ label: FIELD_LABELS[event], active: !!game?.activeFieldEvents.includes(event) }))}
      eventsFullLabel={listedEvents.map(event => `${FIELD_LABELS[event]}${game?.activeFieldEvents.includes(event) ? t('room.ui.field_event_active_now') : ''}`).join(t('validate.list_separator'))} />}
    {map.panels.map(p => {
      const panel = type(p); const home = game?.players.find(player => player.home === p.id);
      const highlight = selectablePanels.includes(p.id);
      const inspect = press(onInspect ? () => onInspect(p, panel) : undefined);
      // FB-069（真人 11-13 10:30）：这一格上插着的旗帜（banner 卡）。颜色与张数都从 `shared/bannerStatus.ts` 那一份读，
      // 与格子明细里「插在这格上的旗帜」那份清单同源（同一格多面时外圈只有一种颜色＝第一面旗那个人）。
      const bannersHere = bannersOnPanel(game, p.id);
      const bannerColor = bannersHere.color;
      // 这一格现在是不是「双倍」。FB-051 那颗 ×2 原本钉在右下角 x=10 / y=12，FB-080（真人 2026-11-14 00:44）
      // 明确它不算进新的标记 grid、但为了不给 grid 让位置，改画左上角（样式、黑色写死都照 FB-051 不变）。
      const doubled = p.multiplier === 2 || (game?.activeFieldEvents.includes('miracle') && ['bonus', 'drop', 'draw', 'move', 'warpMove', 'encounter', 'heal', 'damage'].includes(panel));
      // FB-072：这格的填充色与那圈同系深色衬环。家园格照旧填那位玩家的席位色（认席位比认「家园」这个
      // 类型有用，FB-006 起就这样），衬环按席位色现推，与类型色走同一条推导口径。
      const tileFill = home ? SEAT_COLORS[home.seat] : PANEL_COLORS[panel];
      const tileRing = home ? panelStroke(SEAT_COLORS[home.seat]) : PANEL_STROKES[panel];
      // FB-080（真人 2026-11-14 00:44，严重）：这一格上的卡片类标记（旗帜 / 陷阱 / 地雷 / 拾取）不再各占各的
      // 位置（原先旗子在右下一带、陷阱 ▲ 在左边 x=-25、地雷 ● 在左上外面、拾取 ◆ 在右上外面，四类四套坐标），
      // 统一收进右下角那张 grid。数据、槽位与上限都在 `shared/tileMarkers.ts`，这里只画。
      const markers = tileMarkers({
        banner: bannerColor ? { color: bannerColor, count: bannersHere.count } : undefined,
        trap: game?.traps.some(b => b.panel === p.id),
        bomb: game?.bombs.some(b => b.panel === p.id),
        pickups: game?.pickups.filter(b => b.panel === p.id),
      });
      const slots = tileMarkerSlots(markers);
      // 悬停与读屏用的那一句汇总（「这格上还有：陷阱、孢子」）；旗帜那句沿用 FB-069 已有的那条词条，
      // 不在这里重复一遍。明细弹窗里那份逐条清单（`ContentDetails.tsx`）也不受影响。
      const markerSummary = tileMarkerSummary(markers.filter(marker => marker.kind !== 'banner'), t);
      return <g key={p.id} data-panel={p.id} {...inspect} tabIndex={onInspect || highlight ? 0 : undefined} role={highlight ? 'button' : undefined} aria-label={`${p.id} · ${PANEL_LABELS[panel]}${highlight ? ` · ${choiceTag ?? t('room.ui.s218')}，点击棋盘即可选择` : ''}${picked.has(p.id) ? ` · ${t('workshop.map.picked_flag')}` : ''}`} className={`board-panel ${selected === p.id || highlight ? 'selected' : ''} ${highlight ? 'choice' : ''} ${picked.has(p.id) ? 'multi-picked' : ''}`} transform={`translate(${p.x},${p.y})`} onClick={event => { if (onPanelToggle && event.shiftKey) return; onSelect?.(p.id); }} onKeyDown={event => {
        inspect.onKeyDown?.(event);
        if (highlight && (event.key === 'Enter' || event.key === ' ')) {
          event.preventDefault();
          if (!event.repeat) onSelect?.(p.id);
        }
      }} onPointerDown={event => {
        inspect.onPointerDown?.(event);
        // FB-071：Shift + 点格子＝加进 / 挪出多选；这种场合不搬格子，免得一边改选一边把位置挪走。
        if (onPanelToggle && event.shiftKey && event.button === 0) { event.stopPropagation(); onPanelToggle(p.id); return; }
        if (onMove && event.button === 0) { event.stopPropagation(); event.currentTarget.setPointerCapture(event.pointerId); setDrag(p.id); onSelect?.(p.id); }
      }}>
        <title>{p.id} · {PANEL_LABELS[panel]}{home ? t('roomx.5262', { p0: home.name }) : ''}{bannerColor ? t('room.ui.detail_banner_hint', { n: bannersHere.count }) : ''}{markerSummary ? ` · ${markerSummary}` : ''}{highlight ? ` · ${choiceTag ?? t('room.ui.s218')}` : ''}</title>
        {/* FB-031：分叉口 / 虫洞的候选格——透明大命中区（格子本体只有 34×34，手机上很难点准）、
            呼吸描边与角标写明这里能点，配合下面的路线箭头让人一眼看出「点这块就是往这边走」。 */}
        {highlight && <circle className="board-choice-hit" r="27" fill="transparent" />}
        {/* FB-071：框选中的格子套一圈虚线环（34×34 的格子外扩 4 像素）。FB-031 的橙色候选环、FB-069 的席位色旗圈、FB-051 的 ×2 各占各的位置。 */}
        {picked.has(p.id) && <rect className="board-pick-ring" x="-21" y="-22" width="42" height="42" rx="13" fill="none" />}
        <rect x="-17" y="-15" width="34" height="34" rx="10" fill="#000" opacity=".06" />
        <rect className="panel-body" x="-17" y="-18" width="34" height="34" rx="10" fill={tileFill} stroke={selected === p.id || highlight ? '#385b42' : '#ffffff'} strokeWidth={selected === p.id || highlight ? 3 : 2} />
        {/* FB-072：往里 4.5 像素的一圈同系深色衬环——真人要的是「颜色区分更明显」，光换填充在浅纸面上
            边界还是软的，加一圈同色系的深色边之后每格自己的色相更立得住。外圈那圈白边照旧（选中 / 候选
            仍是绿边），FB-031 的橙色候选环、FB-069 的席位色旗圈、FB-051 的 ×2、FB-071 的虚线多选环都
            在更外或右下角，各自位置不动。 */}
        <rect className="panel-tint-ring" x="-12.5" y="-13.5" width="25" height="25" rx="6" fill="none" stroke={tileRing} strokeWidth="2" />
        {highlight && <circle className="board-choice-ring" r="23" fill="none" />}
        <PanelGlyph type={panel} y={5} fontSize={22} fill="#49594a" />
        {/* FB-051：×2 原本画在格子右上角偏外（x=12 / y=-12，字从锚点往右伸出格边），真人说辨识度很低——
            搬到格子内部的右下角（格子是 -17…17 / -18…16，故 x=10 居中、y=12 基线）。
            2026-11-12 16:41 返工：颜色不再分主题（原先浅色 #5c5330、纯深灰 #e4d79a），按真人「直接显示为黑色即可（与深色模式无关）」写成 fill=#000。
            （FB-069 之后这一格可能同时挂着旗帜，旗子会按 `bannerCompact` 往上让一行，不与这颗 ×2 叠在一起。） */}
        {/* FB-051 + FB-080：×2 那颗仍是写死黑色、整个在格子内；FB-080 把它挪到左上角给右下角的 grid 让位，
            01:2x 复验加要求再给它垫一颗**白色胶囊**（格子面这时已经是这类格子的底色，黑字直接压在
            奖励黄 / 家园橙 / 双倍那类面上对比不够）。 */}
        {doubled && <>
          <rect className="board-double-bed" x={DOUBLE_MARK_PILL.x} y={DOUBLE_MARK_PILL.y} width={DOUBLE_MARK_PILL.width} height={DOUBLE_MARK_PILL.height} rx={DOUBLE_MARK_PILL.rx} />
          <text x={DOUBLE_MARK_POSITION.x} y={DOUBLE_MARK_POSITION.y} fontSize="9" textAnchor="middle" className="board-double-mark" fill="#000" fontWeight="700">×2</text>
        </>}
        {panel==='warpNode'&&<text x="12" y="-12" fontSize="9" fill="#665d79">{(p.warpGroup??0)+1}</text>}
        {/* FB-069（真人 11-13 10:30）：与格子同心、往外 2 像素的席位色外圈——这一圈是「是谁插的」唯一的
            颜色出口（同一格多面旗也只画一种颜色＝第一面旗那个人），名单在明细里逐条列。
            FB-080 复验时他选了「外环保留」，旗子本体则进下面那张 grid（染成同一个席位色）。 */}
        {bannerColor && <rect className="board-banner-ring" x="-19" y="-20" width="38" height="38" rx="12" fill="none" stroke={bannerColor} strokeWidth="2.5" />}
        {/* FB-080（真人 2026-11-14 00:44：「将对应标记统一收进右下角的一个grid进行管理。不管有多少个标记都对齐
            右下角并自动排布。标记的样式参考目前的banner以增加可视性」）：一格最多两行、一行三颗，第七颗起
            最后一格收成「+N」；样式＝白圆垫底 + 图标带深描边（就是 FB-069 那面旗的画法）。
            不动的几样：FB-031 橙色候选环、选中描边、warpNode 编号、FB-071 出生点席位徽标（工坊侧）、
            棋子（画在格子上方 y-26）、FB-051 那颗 ×2（按他这条挪到左上角，仍是写死黑色）。 */}
        {slots.map((marker, index) => <g key={`tile-marker-${p.id}-${marker.kind}`} className="tile-marker" transform={`translate(${MARKER_GRID[index].x},${MARKER_GRID[index].y})`}>
          <circle className="tile-marker-bed" r={MARKER_BED_RADIUS} />
          <text className={marker.kind === 'banner' ? 'board-banner-flag tile-marker-glyph' : 'tile-marker-glyph'} textAnchor="middle"
            y={marker.kind === 'more' ? 2.4 : 3.1} fontSize={marker.kind === 'more' ? 6.6 : MARKER_FONT_SIZE} fill={marker.color}>{marker.symbol}</text>
          {marker.kind !== 'more' && !!marker.count && marker.count > 1 && <text className="board-banner-count tile-marker-count" x="4" y="-2.4" fontSize="6.4" textAnchor="middle">{marker.count}</text>}
        </g>)}
        {/* FB-069（真人 11-13 10:30）：banner 卡原来只是格子**右下角外面**一颗绿 ⚑（x=18，而格子本体只到 x=17，
            半颗字压在格边外、也不分是谁插的），真人说「辨识度比较低且不能确认」。按他选定的「甲」改成两样：
            ① 与格子同心、往外 2 像素的席位色外圈（34×34 的格子 → 38×38、rx=12，宽 2.5，颜色＝插旗人的席位色，
               这一圈就是「谁插的」唯一的颜色出口，同一格多面旗也只画一种颜色，名单在明细里逐条列）；
            ② 一面席位色小旗画进格子**内部**右下角一带，先垫一颗半透明白圆再画旗（插旗人站在自己家园那格时
               格子本体填的就是他自己的席位色，实测橙压橙读不出旗），旗面带深描边保证压在格子符号上也读得清。
            两种排法：这一格同时挂着 ×2（FB-051 定死的右下角 x=10 / y=12）或有第二面旗要标数字时用「小、往上让位」那档，
            否则用「大、贴着右下角」那档。都不动 FB-031 的橙色候选环、选中描边、warpNode 编号、陷阱 ▲、炸弹 ●、
            拾取 ◆ 与棋子（棋子画在格子上方 y-26，正好不挡这一带）。
            到底是哪几张卡由「长按格子 → 格子明细 → 插在这格上的旗帜」确认，见 `ContentDetails.tsx`。 */}
        {/* FB-080：上面那张 grid 之后，这里不再有独立的标记坐标。FB-069 当年的两类排法（旗子大小两档、
            与 ×2 错峰）自然消失——×2 已挪到左上角，旗子进 grid 并仍染插旗人的席位色；三类各占一处的
            旧坐标（陷阱 ▲ x=-25、地雷 ● 左上外面、拾取 ◆ 右上外面）也一并收进 grid，
            拾取按种类拆成 ★ / ◈ / ❋。到底是哪几张卡仍由「长按格子 → 格子明细」确认，见 `ContentDetails.tsx`。 */}
        {/* FB-031：候选格下方直接写明能点什么（格子的 ID 在对局里没用，就让位给这行提示）。 */}
        {highlight ? <text className="board-choice-tag" textAnchor="middle" y="37">{choiceTag ?? t('room.ui.s218')}</text>
          : (showIds || selected === p.id) && <text textAnchor="middle" y="32" fontSize="12" fill="#6a7466">{p.id}</text>}
      </g>;
    })}
    {marqueeBox && <rect className="map-marquee" x={Math.min(marqueeBox.x0, marqueeBox.x1)} y={Math.min(marqueeBox.y0, marqueeBox.y1)} width={Math.abs(marqueeBox.x1 - marqueeBox.x0)} height={Math.abs(marqueeBox.y1 - marqueeBox.y0)} />}
    {/* FB-071：出生点按席位画徽标（席位色圆 + 席位编号，画在格子左上方；对局那边不传这份，所以场上看不到）。 */}
    {spawnSeats?.map((id, seat) => {
      if (!id) return null;
      const target = map.panels.find(item => item.id === id);
      if (!target) return null;
      return <g key={`spawn-seat-${seat}`} className="map-spawn-seat" transform={`translate(${target.x - 24},${target.y - 24})`}>
        <title>{t('workshop.map.spawn_row', { n: String(seat + 1) })} · {id}</title>
        <circle r="9" fill={SEAT_COLORS[seat]} stroke="#fff" strokeWidth="1.5" />
        <text textAnchor="middle" y="3.5" fontSize="10" fill="#fff" fontWeight="700">{seat + 1}</text>
      </g>;
    })}
    {trailPanels.length > 1 && <polyline className={`movement-trail ${liveWalk ? '' : 'movement-trail-held'}`} points={trailPanels.map(panel => `${panel.x},${panel.y}`).join(' ')} />}
    {trailStart && forkPanels.map(panel => <polyline key={`fork-${panel.id}`} className="movement-trail movement-trail-fork board-choice-route" points={`${trailStart.x},${trailStart.y} ${panel.x},${panel.y}`} markerEnd={`url(#arrow-choice-${small ? 'small' : 'big'})`} />)}
    {futureSegments.map(([from, to]) => <line key={`future-${from.id}-${to.id}`} className="movement-trail movement-trail-future" x1={from.x} y1={from.y} x2={to.x} y2={to.y} />)}
    {trailStart && choiceRoutes.map(panel => <line key={`choice-${panel.id}`} className="board-choice-line" x1={trailStart.x} y1={trailStart.y} x2={panel.x} y2={panel.y} markerEnd={`url(#arrow-choice-${small ? 'small' : 'big'})`} />)}
    {game?.players.map(player => {
      const position = positionOf(player);
      const panel = map.panels.find(p => p.id === position);
      if (!panel) return null;
      const occupants = game.players.filter(unit => positionOf(unit) === position);
      const offset = (occupants.indexOf(player) - (occupants.length - 1) / 2) * (selectablePlayers.length ? 42 : 17);
      const pickable = selectablePlayers.includes(player.id);
      const image = game.catalog.characters[player.characterId]?.image;
      // FB-120：这位玩家「持有中」的储备与 GIFT 该在棋子旁画哪几颗常驻徽标（作品没配展示就一颗都不画）。
      const displays = seatDisplayMarkers({
        reserves: game.reserves?.filter(effect => effect.owner === player.id),
        gifts: player.gifts,
        // 卡内储备自己没有图 → 按视角套主作品那张图（真人 2026-11-30 16:2x；只合成不改数据）。
        lookup: withDisplayOwnerImage(id => findReserve(game.catalog, id) ?? game.catalog.cards[id], game.catalog),
        // 席位号只用来把两人同格时的两圈环绕错开（`DISPLAY_SEAT_ANGLE_OFFSET`），不参与任何判定。
        seat: player.seat,
      });
      return <g role={pickable ? 'button' : undefined} tabIndex={pickable ? 0 : undefined} aria-label={pickable ? `${player.name} · ${t('room.ui.pick_target')}` : undefined} onPointerDown={pickable ? event => event.stopPropagation() : undefined} onClick={pickable ? event => { event.stopPropagation(); onSelectPlayer?.(player.id); } : undefined} onKeyDown={pickable ? event => { if (event.key === 'Enter' || event.key === ' ') { event.preventDefault(); if (!event.repeat) onSelectPlayer?.(player.id); } } : undefined} key={player.id} data-player={player.id} data-position={position} data-motion={movement?.actor === player.id ? movement.method : undefined} data-warp-phase={movement?.method === 'warp' && movement.actor === player.id ? position === movement.path[0] ? 'out' : 'in' : undefined} className={`board-pawn ${pickable ? 'pawn-choice' : ''} ${player.id === active?.id ? 'active-pawn' : ''} ${cue?.presentation?.actor === player.id ? `pawn-cue-${cue.presentation.type}` : ''} ${cue?.presentation?.type === 'resource' && cue.presentation.actor === player.id ? cue.presentation.delta <= 0 ? 'pawn-loss' : 'pawn-gain' : ''}`} style={{ '--pawn-step': `${movement ? movementStepMs(movement) : 420}ms`, transform: `translate(${panel.x + offset}px, ${panel.y - 26}px)`, opacity: player.ko ? .45 : 1 } as React.CSSProperties}>
        {pickable && <><circle className="pawn-choice-ring" r="19" /><text className="pawn-choice-label" textAnchor="middle" y="-25">{player.name}</text></>}<circle className="pawn-halo" r="18" fill="none" stroke={SEAT_COLORS[player.seat]} strokeWidth="2" />
        <circle key={position} className="pawn-landing" cy="18" r="18" fill="none" stroke={SEAT_COLORS[player.seat]} strokeWidth="2" />
        <g key={`body:${position}`} className="pawn-body">
        <circle r="12" fill={SEAT_COLORS[player.seat]} stroke="#fff" strokeWidth="2.5" />
        {image ? <image className="pawn-portrait" href={image} x="-10" y="-10" width="20" height="20" preserveAspectRatio="xMidYMid slice" />
          : <text textAnchor="middle" y="4" fill="#fff" fontSize="10" fontWeight="700">{player.seat + 1}</text>}
        </g>
        {/* FB-120（真人 2026-11-30，DEV-136）：持有期间的常驻展示。几颗、怎么合并、每颗多宽、字号与排位
            都在 `shared/displayEffects.ts` 里算（那边只出数据与几何，连颜色都不写），这边只管画：
            本体＝白底垫底＋作品图或作者那行文本（照 FB-080 那套「白圆垫底＋图标带深描边」的画法），
            光环那一档在本体外再套一圈席位色描边，星点那一档在外围点三颗小点，数量并在本体右侧让出的那一截。
            四档都是**动画停掉也读得清**的画法；按真人那句「该功能不影响游戏节奏」，那三条循环动画在 CSS 里
            点名豁免了全局减动效那道闸（不是漏挂）。
            整组画在 `pawn-float` 那行浮动数字**之前**，所以演出里飘起的「+3 / -2 HP」永远压得住徽标。 */}
        {displays.map(marker => <g key={`pawn-display-${player.id}-${marker.definitionId}`} data-display-style={marker.carrier} data-display-motion={marker.action ?? 'none'} data-display-loop={marker.loop ? 'loop' : 'still'} data-display-source={marker.text ? 'text' : 'image'} data-display-definition={marker.definitionId} data-display-count={marker.count} className={`pawn-display pawn-display-${marker.carrier}`} transform={`translate(${marker.x},${marker.y})`}>
          {/* 环绕（`orbit`）：三颗**图标粒子**沿棋子正圆外沿等分、整圈极缓自转，**这一档中央不放本体**——
              真人 14:0x 澄清「把图标本身作为粒子特效使用（在角色图标旁边当作光环一样）」。
              那一圈不可见的 `pawn-display-orbit-guide` 只为把这一组的包围盒撑成以棋子中心对称的正圆：
              三颗等分点的包围盒中心并不在圆心（y 偏 1/4 半径），CSS 的 `transform-box: fill-box` 会绕着
              包围盒中心转，就会抖；补一个同心圆之后 `transform-origin: center` 才是棋子中心。 */}
          {marker.carrier === 'orbit' && <g className="pawn-display-orbit">
            {/* 动作套在**里面那一层**：外层整圈自转、内层按作者选的动作摆／闪／缩放，两层各有各的 transform，
                才不会互相顶掉（同一个元素上两条 animation 只会留下一条）。那一圈不可见的 guide 也放在内层，
                内层的包围盒才是以棋子中心对称的正圆。 */}
            <g className={marker.action ? `pawn-display-orbit-particles pawn-display-act-${marker.action}` : 'pawn-display-orbit-particles'}>
              <circle className="pawn-display-orbit-guide" r={marker.orbitRadius} fill="none" stroke="none" />
              {marker.particles.map((particle, index) => <g key={`pawn-display-orbit-particle-${index}`} className="pawn-display-particle" transform={`translate(${particle.x},${particle.y})`}>
                {particleFace(marker, particle)}
              </g>)}
            </g>
          </g>}
          {marker.ring > 0 && (marker.shape === 'circle'
            ? <circle className="pawn-display-ring" r={marker.height / 2 + marker.ring} fill="none" stroke={SEAT_COLORS[player.seat]} />
            : <rect className="pawn-display-ring" x={-(marker.width / 2 + marker.ring)} y={-(marker.height / 2 + marker.ring)} width={marker.width + marker.ring * 2} height={marker.height + marker.ring * 2} rx={(marker.height + marker.ring * 2) / 2} fill="none" stroke={SEAT_COLORS[player.seat]} />)}
          {/* 本体：动作类挂在它身上（漂浮／摇摆／呼吸／明暗／颤动／自转），所以载体与动作两层互不干涉——
              加一个新动作只需要多一条 keyframes 与一条减动效豁免，不必再往形态枚举里塞值。 */}
          {marker.anchored && <g className={marker.action ? `pawn-display-body pawn-display-act-${marker.action}` : 'pawn-display-body'}>
            {/* 图像档**不再垫那层圆底板**（真人 2026-11-30 13:4x：「目前图标显示会固定加上一个圆，把它去掉」）：
                作品图本身就是那颗图标，画满徽标自己的方框（10.4 见方＝原来那个圆的直径，占位与排布都不变，
                光环与星点那两档仍按同一对外沿让位）；只有「没有作品图、用作品名第一个字顶上」那种才留底板——
                一个字直接摆在棋盘上读不出来。文本档本来就是胶囊，不是圆。 */}
            {marker.plate && (marker.shape === 'circle'
              ? <circle className="pawn-display-bed" r={marker.height / 2} />
              : <rect className="pawn-display-bed" x={-marker.width / 2} y={-marker.height / 2} width={marker.width} height={marker.height} rx={marker.rx} />)}
            {marker.image && <image className="pawn-display-image" href={marker.image} x={marker.contentX - marker.height / 2} y={-marker.height / 2} width={marker.height} height={marker.height} preserveAspectRatio="xMidYMid slice" />}
            {!marker.image && !!marker.text && <text className="pawn-display-glyph" textAnchor="middle" x={marker.contentX} y={marker.fontSize * 0.36} fontSize={marker.fontSize}>{marker.text}</text>}
            {!marker.image && !marker.text && !!marker.glyph && <text className="pawn-display-glyph" textAnchor="middle" x={marker.contentX} y={DISPLAY_BED_RADIUS * 0.55} fontSize={DISPLAY_BED_RADIUS * 1.4}>{marker.glyph}</text>}
            {marker.count !== undefined && <text className="pawn-display-count" textAnchor="middle" x={marker.countX} y={marker.fontSize * 0.34} fontSize={DISPLAY_COUNT_FONT}>×{marker.count}</text>}
            {/* 擦除高光：一条比本体窄的斜向光带扫过去（真人 14:1x 选的第二批动作之一）；带子跟着本体走，
                所以本体在摇摆时扫光也不会脱开。 */}
            {marker.action === 'wipe' && <rect className="pawn-display-wipe" x={marker.contentX - marker.width / 2} y={-marker.height / 2} width={marker.width * DISPLAY_WIPE_RATIO} height={marker.height} rx={marker.rx} fill="url(#pawn-display-shine)" />}
          </g>}
          {/* 飘落（`drift`）：**这一档同样不放本体**（真人 2026-11-30 14:5x：「改为在玩家图标周围飘落，而不是再产生一个角标」），三颗图标粒子分布在角色图标上方与两侧、各自落下并淡出（延迟由 `particle.delay` 给）。
              位置写在**外层**那一组的 transform 属性上，下坠的动画挂在内层——CSS 的 transform 会顶掉同名 SVG
              属性，两层分开才不会三颗都从 x=0 那条线上掉。
               这一档没有本体，所以**作者选的附加动作挂在最外那一组（整团粒子）**——摇摆／呼吸／明暗都是整团一起动，
               每颗粒子自己的下坠动画仍挂在内层；还是那条口径：载体与动作必须分在两层元素上，
               同一个元素写两条 animation 只会留下一条。 */}
          {marker.carrier === 'drift' && <g className={marker.action ? `pawn-display-falling pawn-display-act-${marker.action}` : 'pawn-display-falling'}>{marker.particles.map((particle, index) => <g key={`pawn-display-drift-particle-${index}`} className="pawn-display-drop" transform={`translate(${particle.x},${particle.y})`}>
            {/* 相位写成自定义属性 `--display-fall-delay` 而不是直接写 `animation-delay`：本地验证夹具注入的是
                `*{animation:none!important}`，那是 shorthand，会把内联那份没带 !important 的 delay 压回 0
                （实测三颗一起掉）。自定义属性夹具动不着，CSS 里再 `animation-delay: var(...) !important` 接上。 */}
            <g className="pawn-display-particle" style={{ '--display-fall-delay': `${particle.delay}s` } as React.CSSProperties}>{particleFace(marker, particle)}</g>
          </g>)}</g>}
        </g>)}
        {/* FB-138（真人 2026-12-14「引入随从功能」）：随从徽标——挂在主人棋子的右上方，
            照 FB-120 那颗常驻徽标同一族画法（白圆垫底＋作品图或作品名首字），跟随棋子移动、
            不单独占格；点它打开随从明细（对局那边 `Play.tsx` 的弹窗）。被移除的随从视图不下发；
            倒下还没移除的按 45% 透明度画（与倒下棋子同一档）。 */}
        {player.follower && !player.follower.removed && (() => {
          const follower = player.follower;
          const character = game.catalog.characters[follower.characterId];
          const image = character?.image;
          const maxHp = follower.combat?.maxHp ?? character?.hp ?? 1;
          return <g className="board-follower" data-follower={follower.id} transform="translate(15,-15)"
            role="button" tabIndex={0} aria-label={t('room.ui.follower_inspect', { name: character?.name ?? follower.characterId })}
            style={{ opacity: follower.ko ? .45 : 1 }}
            onPointerDown={event => event.stopPropagation()}
            onClick={event => { event.stopPropagation(); onInspectFollower?.(follower.id); }}
            onKeyDown={event => { if (event.key === 'Enter' || event.key === ' ') { event.preventDefault(); if (!event.repeat) onInspectFollower?.(follower.id); } }}>
            <title>{character?.name ?? follower.characterId} · HP {asNumber(follower.hp)}/{maxHp}</title>
            <circle className="board-follower-bed" r="8" />
            {image ? <image className="board-follower-image" href={image} x="-6" y="-6" width="12" height="12" preserveAspectRatio="xMidYMid slice" />
              : <text className="board-follower-glyph" textAnchor="middle" y="3" fontSize="8.5">{character?.name?.[0] ?? '?'}</text>}
          </g>;
        })()}
        {(() => { const floatsHere: ReturnType<typeof pawnFloatFor>[] = []; const seen = new Set<number>(); for (const event of floats ?? []) { const f = pawnFloatFor(event); if (!f || seen.has(f.seq) || (f.actorId !== player.id && player.follower?.id !== f.actorId)) continue; seen.add(f.seq); floatsHere.push(f); } return floatsHere.map((f, index) => <text key={`float-${f!.seq}`} className={`pawn-float pawn-float--${f!.kind} ${f!.direction}`} textAnchor="middle" y={-30 - index * 18}>{f!.text}</text>); })()}
      </g>;
    })}
    {/* FB-137（真人 2026-12-14「给全局效果增加场地特效」，DEV-192）：场地特效——整张地图的常驻
        氛围层（天气那一族）。画在**棋子上方、overlay 之下**：棋子压得住（半透明），弹窗与行动面板
        在 svg 之外、照旧压在这一层上面（FB-121 那条层级口径）。横幅文本例外（同日追记拍板）：
        它沉到 svg 里那组 `field-fx-banner-layer`（格子下方、地图背景图片上方），这一组只画其余几种。
        只有对局视图（对局与沙盒）才走到这里，工坊画布、地图预览与首页小盘没有 game、一颗不画。
        循环动画在 game-presentation.css 里点名豁免三道闸门（节奏「无」／系统减动效／
        验证夹具都压不住）——照画且照转。 */}
    {!!fieldFxTopLayers.length && <g className="field-fx-layer" aria-hidden="true">
      {fieldFxTopLayers.map(layer => <FieldFxLayerView key={layer.kind} layer={layer} rect={viewRect} color={fieldFxLayerColor(layer)} />)}
    </g>}
    {overlay}
  </svg>
    {/* FB-121（真人 2026-11-30 的 FB-121，`DEV-141`）：「展示特效」节点诱发的**一次性**特效层，画在**棋盘之上单独一层**（见下面那段层级），全是这里几行 SVG ＋ CSS keyframes，
        没有外部资源；档位多大、多久、几颗、字号缩到多少都由 `shared/effectFlashes.ts` 算好，这边只画。
        DEV-153（真人 2026-12-05，结构 A2）扩到**二十二件**：这一层照旧只画棋盘通道的**十六件**——
        棋盘十件之外再画全屏八件（全屏色闪／整盘冲击波／斜向扫光／全屏星雨／边缘流光／暗角聚焦／
        放射冲击线／大字横幅，画在棋盘坐标里罩住整块**显示区域** `viewRect`（svg 视口，量法见上面那段），外层那一组**不带锚点 transform**）；
        镜头那四件（震屏／推近特写／拉远全图／平移聚焦）不画在这一层——`useBoardCameraFx` 拿它们
        驱动镜头，这一层里它们一颗元素都没有。
        颜色只有一个出口：`--fx-color`（席位色由 `flashSeatColor` 现取，其余六个是 `FLASH_TONE_COLORS` 的定值），
        与 FB-120 那颗常驻徽标、FB-069 那面旗同一口径。动画本身在 `game-presentation.css` 里点名豁免了
        三道全局闸门（`.motion-reduced *`／系统减少动效／本机验证夹具），因为这一族在「节奏＝无」下
        整条都不播（闸门在 `useGamePresentation`），不需要在这里停成静止画面。
        层级（真人 2026-12-01 00:29：「特效的层级感觉不够高。希望仅在弹窗之下」）：这一层**不再画在
        `.board-svg` 里面**——一张 svg 是一个整体绘制层，里面画得再靠后也压不过 svg 外面那些界面块
        （镜头工具条 z2、中央弹窗 z3、「你的选择」那块行动面板与手牌 z4），特效会被它们盖住。于是改成与棋盘
        **同一格、同一个 `camera.viewBox`** 的独立一层 `.board-fx-overlay`（`pointer-events:none`，所以
        不吃点击，棋盘该拖该点的照旧），压在棋盘区一切之上，只留中央弹窗（`.game-presentation`）与
        倒地遮罩（`.ko-overlay`）在它上面。这一层只在有特效时渲染，而只有 `Play`（对局、工坊对局沙盒、
        手机访客端读的是同一份）会递 `flashes`，所以工坊画布、地图预览与首页那张小盘都不会多出这个元素。 */}
    {(drawnFlashes.length > 0 || customCue?.steps.some(step => step.scope)) && <svg className="board-fx-overlay" viewBox={camera.viewBox} preserveAspectRatio="xMidYMid meet" aria-hidden="true"><g className="board-fx-layer">{drawnFlashes.map(item => {
      const full = isFullFlashKind(item.flash.kind);
      const { x, y, scale, color } = flashPlacement(item.flash);
      const text = item.flash.kind === 'text' || item.flash.kind === 'banner' ? item.flash.text ?? '' : '';
      const font = item.flash.kind === 'text' && text ? flashTextSize(text, item.flash.anchor) : 0;
      const viewCenter = camera.viewCenter;
      return <g key={`board-fx-${item.seq}`} data-fx-kind={item.flash.kind} data-fx-power={item.flash.power}
        data-fx-tone={item.flash.tone} data-fx-anchor={item.flash.anchor}
        className={`board-fx board-fx-${item.flash.kind}`} transform={full ? undefined : `translate(${x},${y}) scale(${scale})`}
        style={{ '--fx-color': color, '--fx-duration': `${item.duration}ms`, '--fx-lift': `-${FLASH_RISE_LIFT}px` } as React.CSSProperties}>
        {item.flash.kind === 'burst' && <>
          <g className="board-fx-core"><circle r={FLASH_CORE_RADIUS} /></g>
          <g className="board-fx-rays">{flashRays().map((ray, index) => <line key={`board-fx-ray-${index}`} x1={ray.x1} y1={ray.y1} x2={ray.x2} y2={ray.y2} strokeWidth={FLASH_RAY_STROKE} strokeLinecap="round" />)}</g>
        </>}
        {item.flash.kind === 'ring' && <g className="board-fx-ring"><circle r={FLASH_RING_RADIUS} fill="none" strokeWidth={FLASH_RING_STROKE} /></g>}
        {/* DEV-152：双环反转＝外圈照扩散环往外扩、内圈反着往内收，两道方向相反。 */}
        {item.flash.kind === 'doubleRing' && <>
          <g className="board-fx-ring"><circle r={FLASH_RING_RADIUS} fill="none" strokeWidth={FLASH_RING_STROKE} /></g>
          <g className="board-fx-ring-in"><circle r={FLASH_DOUBLE_INNER_RADIUS} fill="none" strokeWidth={FLASH_DOUBLE_INNER_STROKE} /></g>
        </>}
        {/* DEV-152：格子亮起＝落点那一块的圆角矩形亮起再暗下（半边长 15＝一格面 34 留出一圈边距）。 */}
        {item.flash.kind === 'tileGlow' && <rect className="board-fx-tile" x={-FLASH_TILE_HALF} y={-FLASH_TILE_HALF} width={FLASH_TILE_HALF * 2} height={FLASH_TILE_HALF * 2} rx={FLASH_TILE_RX} />}
        {item.flash.kind === 'rise' && <g className="board-fx-points">{flashRisePoints(item.flash.power).map((point, index) => <g key={`board-fx-point-${index}`} transform={`translate(${point.x},0)`}
          /* 时长与相位都写成自定义属性：本地验证夹具注入的是 `*{animation:none!important}`，
             那是 shorthand，会把直接内联的 delay 抹平（FB-120 那条实测），而自定义属性它动不着。 */
          style={{ '--fx-point-delay': `${point.delay}ms`, '--fx-point-duration': `${point.duration}ms` } as React.CSSProperties}>
          <circle className="board-fx-point" r={FLASH_RISE_POINT} />
        </g>)}</g>}
        {/* DEV-152：落星雨＝四颗四角星芒从上往下落，错相位与光点上浮同一组自定义属性（方向相反）。 */}
        {item.flash.kind === 'starRain' && <g className="board-fx-stars">{flashRainPoints(item.flash.power).map((point, index) => <g key={`board-fx-rain-${index}`} transform={`translate(${point.x},0)`}
          style={{ '--fx-point-delay': `${point.delay}ms`, '--fx-point-duration': `${point.duration}ms` } as React.CSSProperties}>
          <path className="board-fx-rain-star" d={flashStarPath(FLASH_RAIN_POINT)} />
        </g>)}</g>}
        {/* DEV-152：星芒爆闪＝一颗四角星芒旋转着放大炸开；漩涡＝阿基米德螺线收拢着转淡出；光柱＝收腰柱体从落点纵向展开。 */}
        {item.flash.kind === 'starBurst' && <path className="board-fx-starburst" d={flashStarPath(FLASH_STARBURST_SIZE)} />}
        {item.flash.kind === 'vortex' && <path className="board-fx-vortex" d={flashVortexPath()} fill="none" strokeWidth={FLASH_VORTEX_STROKE} strokeLinecap="round" />}
        {item.flash.kind === 'beam' && <path className="board-fx-beam" d={flashBeamPath()} />}
        {item.flash.kind === 'text' && <g className="board-fx-word"><text textAnchor="middle" y={font * 0.36} fontSize={font}>{text}</text></g>}
        {/* DEV-153 全屏八件——全部画在**棋盘坐标**里（viewRect 罩住整块**显示区域**：svg 视口，
            含宽屏下棋盘边界之外的留白区，量法见上面那段），外层那一组不带锚点 transform。
            两条渐变（扫光亮带／暗角）挂在各自那颗的 <defs> 里、id 带上 seq：渐变的 stop 要读这一颗的
            `--fx-color`，而自定义属性是**沿 DOM 树**继承的——渐变摆在层根就读不到各颗自己的颜色。
            扫光的旋转是静态属性（外层 g）、平移是 CSS 动画（内层矩形）：一个元素上只许有一条动画，
            与 FB-120 那条「载体与动作必须分在两层」同一口径。 */}
        {item.flash.kind === 'screenFlash' && <rect className="board-fx-screen" x={viewRect.x} y={viewRect.y} width={viewRect.width} height={viewRect.height} rx={10}/>}
        {item.flash.kind === 'shockwave' && <circle className="board-fx-shockwave" cx={viewCenter.x} cy={viewCenter.y} r={FLASH_SHOCKWAVE_BASE} fill="none" strokeWidth={2.6} vectorEffect="non-scaling-stroke" style={{ '--fx-shock-scale': flashShockwaveScale(viewCenter, viewRect) } as React.CSSProperties}/>}
        {item.flash.kind === 'sweep' && (() => {
          const sweep = flashSweepGeometry(viewRect);
          return <>
            <defs><linearGradient className="board-fx-sweep-grad" id={`board-fx-sweep-${item.seq}`} x1="0" y1="0" x2="1" y2="0">
              <stop offset="0" stopOpacity="0"/><stop offset=".5" stopOpacity=".9"/><stop offset="1" stopOpacity="0"/>
            </linearGradient></defs>
            <g transform={`rotate(${sweep.rotate} ${sweep.cx} ${sweep.cy})`}>
              <rect className="board-fx-sweep" x={sweep.from} y={sweep.cy - sweep.bandHeight / 2} width={sweep.bandWidth} height={sweep.bandHeight} fill={`url(#board-fx-sweep-${item.seq})`} style={{ '--fx-sweep-travel': `${sweep.travel}px` } as React.CSSProperties}/>
            </g>
          </>;
        })()}
        {item.flash.kind === 'starStorm' && <g className="board-fx-storms" style={{ '--fx-storm-drop': `${viewRect.height + FLASH_STORM_MARGIN * 2}px` } as React.CSSProperties}>
          {flashStormPoints(viewRect, item.flash.power).map((point, index) => <g key={`board-fx-storm-${index}`} transform={`translate(${point.x},${point.y})`}
            /* 相位与时长照落星雨那把尺写进自定义属性：验证夹具的 shorthand 抹不平它。 */
            style={{ '--fx-point-delay': `${point.delay}ms`, '--fx-point-duration': `${point.duration}ms` } as React.CSSProperties}>
            <g className="board-fx-storm-fall"><path className="board-fx-storm-star" d={flashStarPath(FLASH_STORM_POINT)}/></g>
          </g>)}
        </g>}
        {item.flash.kind === 'edgeGlow' && <rect className="board-fx-edge" x={viewRect.x + 3} y={viewRect.y + 3} width={Math.max(1, viewRect.width - 6)} height={Math.max(1, viewRect.height - 6)} rx={12} pathLength={100} fill="none" strokeWidth={3.2} strokeLinecap="round"/>}
        {item.flash.kind === 'vignette' && (() => {
          const cx = viewRect.x + viewRect.width / 2, cy = viewRect.y + viewRect.height / 2;
          return <>
            <defs><radialGradient className="board-fx-vignette-grad" id={`board-fx-vignette-${item.seq}`} gradientUnits="userSpaceOnUse" cx={cx} cy={cy} r={flashVignetteRadius(viewRect)}>
              <stop offset="0" stopOpacity="0"/><stop offset=".62" stopOpacity=".14"/><stop offset="1" stopOpacity=".62"/>
            </radialGradient></defs>
            <rect className="board-fx-vignette-rect" x={viewRect.x} y={viewRect.y} width={viewRect.width} height={viewRect.height} fill={`url(#board-fx-vignette-${item.seq})`}/>
          </>;
        })()}
        {item.flash.kind === 'impactLines' && <g className="board-fx-impacts">{flashImpactLines(viewCenter, viewRect).map((line, index) => <line key={`board-fx-impact-${index}`} className="board-fx-impact-line" x1={line.x1} y1={line.y1} x2={line.x2} y2={line.y2} strokeWidth={2.2} strokeLinecap="round" pathLength={100}/>)}</g>}
        {item.flash.kind === 'banner' && (() => {
          const bannerFont = flashBannerFontSize(viewRect, text);
          const travel = flashBannerTravel(viewRect, text, bannerFont);
          return <text className="board-fx-banner-word" textAnchor="middle" x={0} y={viewCenter.y + bannerFont * 0.36} fontSize={bannerFont} style={{ '--fx-banner-from': `${travel.from}px`, '--fx-banner-to': `${travel.to}px` } as React.CSSProperties}>{text}</text>;
        })()}
      </g>;
    })}
    {/* DEV-228 重设计：「自定义特效」的 cue 按 steps 逐段画——绘制段（board／fullscreen）各成一个 <g>：
        棋盘段 translate 到落点（x／y 缺省落 viewRect 中心）、全屏段罩住显示区域不出 transform；每段一个
        根类（fx-custom-{seq}-{i}）各自 scopeCss＋sanitizeSvgMarkup，--fx-color 按段现挂，根上挂
        --fx-step-delay／--fx-step-duration 排先后与重叠（作者 CSS 用 animation-delay／duration 读它们）。
        镜头段不画（useCustomCameraFx 按偏移驱动）。退场（fxExiting）跟段走。
        DEV-229（真人 2026-12-22「全屏特效的显示范围不太对——偏离实际显示区域、没有达到实际边界就被截断」）：
        全屏段的内容罩一层**视口＝显示区域**的嵌套 svg（x／y／width／height＝viewRect）：里面的百分比按
        **这层视口**解析（`100%` 正好罩满显示区域、宽屏下连棋盘边界外的留白一起罩住），出界内容由这层视口
        裁在**实际边界**上。旧口径指望作者写 `width="100%"` 裸铺满——百分比按整张棋盘的 viewBox 解析
        （缩在中央、四边留缝），又钉在用户 (0,0)（与显示区域左上错开），两条症状都是它。
        DEV-235（真人「全屏特效内容随显示区域比例拉伸」）：嵌套 svg 加 viewBox（宽随比例、高恒 1000）
        `preserveAspectRatio="xMidYMid meet"`——设计空间**高恒 1000**、宽＝1000×（显示区域宽／高），
        viewBox 精确填满视口、两轴同一缩放（＝显示区域高／1000）：圆恒是圆、字号与线宽恒等比，
        **绝不随显示区域比例拉伸**，`100%` 仍按视口填满。`--fx-view-*` 随之统一成「显示区域在
        **本段局部坐标**里的矩形」：全屏段局部坐标就是这块设计空间（x／y 为 0、h 为 1000、w 随比例），
        棋盘段局部原点＝落点（显示区域＝viewRect 相对落点的偏移）——两档同一把尺，作者不必再自己换算镜头。 */}
    {customCue && customCue.steps.filter(step => step.scope).map((step, index) => {
      const rootClass = `fx-custom-${cue!.seq}-${index}`;
      const full = step.scope === 'fullscreen';
      const x = step.x ?? viewRect.x + viewRect.width / 2, y = step.y ?? viewRect.y + viewRect.height / 2;
      // --fx-view-* ＝显示区域在**本段局部坐标**里的矩形：全屏段是设计空间（高恒 1000、宽随比例），
      // 棋盘段局部原点＝落点（显示区域＝viewRect 相对落点的偏移）。
      const viewX = full ? 0 : viewRect.x - x, viewY = full ? 0 : viewRect.y - y;
      // DEV-235：全屏设计空间**高恒 1000**、宽＝1000×（显示区域宽／高）——viewBox 精确填满视口（meet
      // 两轴同一缩放＝显示区域高／1000），百分比仍按视口填满、绝对单位恒等比，绝不随比例拉伸。
      const viewW = full ? CUSTOM_EFFECT_FULLSCREEN_DESIGN * viewRect.width / viewRect.height : viewRect.width, viewH = full ? CUSTOM_EFFECT_FULLSCREEN_DESIGN : viewRect.height;
      return <g key={`board-fx-custom-${cue!.seq}-${index}`} className={`board-fx-custom ${rootClass} ${fxExiting ? 'is-exiting' : ''}`} data-fx-custom={step.scope}
        transform={full ? undefined : `translate(${x},${y})`}
        style={{ '--fx-color': step.color, '--fx-duration': `${customCue.durationMs}ms`, '--fx-step-delay': `${step.delayMs}ms`, '--fx-step-duration': `${step.durationMs}ms`, '--fx-view-x': `${viewX}`, '--fx-view-y': `${viewY}`, '--fx-view-w': `${viewW}`, '--fx-view-h': `${viewH}`, '--fx-view-cx': `${viewX + viewW / 2}`, '--fx-view-cy': `${viewY + viewH / 2}` } as React.CSSProperties}>
        <style>{scopeCss(step.css, rootClass)}{'\n'}{customStepFallbackCss(rootClass, step.delayMs)}</style>
        {/* 全屏段：内容罩进「视口＝显示区域、设计空间高恒 1000、meet 等比」的嵌套 svg
            （百分比按视口解析、绝对单位两轴等比）；棋盘段照旧是落点坐标系里的 <g>。
            两档共用 `.fx-custom` 类名——段级兜底（排期／变换盒／颜色）同一份。 */}
        {full
          ? <svg className="fx-custom" x={viewRect.x} y={viewRect.y} width={viewRect.width} height={viewRect.height} viewBox={`0 0 ${viewW} ${CUSTOM_EFFECT_FULLSCREEN_DESIGN}`} preserveAspectRatio="xMidYMid meet" dangerouslySetInnerHTML={{ __html: sanitizeSvgMarkup(step.markup) }} />
          : <g className="fx-custom" dangerouslySetInnerHTML={{ __html: sanitizeSvgMarkup(step.markup) }} />}
      </g>;
    })}</g></svg>}
</>;
}
