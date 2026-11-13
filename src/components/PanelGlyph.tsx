// FB-072（真人 2026-11-13 21:28 提「优化地图显示」）：格子上那颗图标的画法。
// 18 类各自一个主图标；只有真人点名的那三对「带移动」的格子（奖励移动 / 损失移动 / 传送移动）
// 在主图标右侧多挂一枚箭头——他选的是「主图标自带箭头」，不占格子边角，因为右下角已经被 FB-051
// 那颗 ×2 与 FB-069 那面旗占了、左上是 FB-071 的出生点席位徽标、左下是陷阱 ▲。
// 对局棋盘（`Board.tsx`，字号 22）与工坊地图工作区（`workshop/MapCanvas.tsx`，字号 19）都用这一棵，
// 尺寸按传进来的 fontSize 缩放，所以两边不会出现「一处改了另一处忘了」。
// 箭头的颜色走 CSS（`.panel-move-arrow`，见 styles.css 与 mapWorkspace.css），因为工坊那一侧的图标
// 墨色本来就是 mapWorkspace.css 给的，不在这里写死。
import type { PanelType } from '../shared/types';
import { PANEL_MOVE_ARROW, PANEL_SYMBOLS } from '../shared/panelVisuals';

interface Props { type: PanelType; /** 主图标的基线 y（格子自己的坐标）。 */ y: number; fontSize: number; /** 主图标墨色；工坊那一侧不传，跟着 CSS 走。 */ fill?: string; className?: string; }

export function PanelGlyph({ type, y, fontSize, fill, className }: Props) {
  const symbol = PANEL_SYMBOLS[type];
  if (!PANEL_MOVE_ARROW[type]) {
    return <text textAnchor="middle" y={y} fontSize={fontSize} fill={fill} fontWeight="600" className={className}>{symbol}</text>;
  }
  // 主图标往左让一点，右边空出两道箭头。这些系数都以字号为单位：最右到 0.49 × 字号
  // ＝对局棋盘 10.8（格子半边宽 17、衬环内沿 11.5）、工坊工作区 9.3（格子半边宽 20、衬环内沿 13），
  // 既不出格，也不压到 FB-051 那颗右下角 ×2 或那圈衬环。
  const shift = -fontSize * 0.1;
  const cy = y - fontSize * 0.35;                 // 主图标的视觉中心：基线往上约 0.35 em
  const rise = fontSize * 0.2, run = fontSize * 0.13;
  const chevron = (index: number) => {
    const base = fontSize * (0.18 + 0.18 * index);
    return `M ${base} ${cy - rise} L ${base + run} ${cy} L ${base} ${cy + rise}`;
  };
  return <>
    <text textAnchor="middle" x={shift} y={y} fontSize={fontSize} fill={fill} fontWeight="600" className={className}>{symbol}</text>
    <path className="panel-move-arrow" d={`${chevron(0)} ${chevron(1)}`} fill="none"
      strokeWidth={Math.max(1.2, fontSize * 0.09)} strokeLinecap="round" strokeLinejoin="round" />
  </>;
}
