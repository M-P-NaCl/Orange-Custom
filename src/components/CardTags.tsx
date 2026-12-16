import { t } from '../shared/text';
// FB-104（真人 2026-11-25 01:09）：每颗胶囊的色相由标签文字决定，算法在 shared/tagPalette.ts，
// 深浅配方只在 styles.css 的 `.tag-chips em` 那一条里给；这里只挂 `--tag-h`。
import { tagChipStyle } from '../shared/tagPalette';

/**
 * 卡面上排在**卡图正下方**的那一列标签（真人 2026-11-19 01:46：「在卡面里显示卡片持有的标签，位置放在卡图下方」）。
 *
 * 标签本身是作者内容（`ContentBase.tags`，FB-019），这条只是把它显示出来：
 * 不改判定、不改规则、四个版本号与内容格式一字未动，也没有新增字段。
 * 卡面落点（一颗一行、长了截断、前四颗其余收成「+N」）：工坊「作品属性」右侧的实时卡面预览（卡片与角色
 * 两份都对）、对局手牌「展开」档那张、首页「随机作品」、卡片选择弹窗里的卡面（DEV-211，真人 2026-12-16：
 * 「玩家选择」「公开列表」那颗弹窗的卡面也显示标签；选择者那侧、只能看那侧与「展示列表」同一个组件，
 * 三处一起生效），以及角色卡面（DEV-216，真人 2026-12-17：工坊角色实时预览与等待室「你的角色」那张角色卡——
 * DEV-74 那条「只有卡片」由这一波推翻；作品明细与随从明细里嵌的那两份照旧不给，明细上方有一排标签胶囊）。
 * 手牌「紧凑」档那份缩略卡面不显示（注音与风味文本仍不进弹窗，比标签窄一档，口径见 `nameRuby` / `flavorText`），
 * 场地事件「混乱」那张占位卡面按暗牌处理、同样不显示。
 * 紧凑行落点（DEV-216，横排、与卡名同一行、顶右边）：通用选择作品窗口（WorkPicker 三种模式的行）
 * 与房间构筑行——胶囊与「+N」上限照旧这一份，排布覆盖在 styles.css 的 `.work-picker-row-tags` /
 * `.deck-card-tags` 那两条里。
 *
 * 排版：手牌、工坊预览与卡片选择弹窗那几处卡图是左边一条 44–75px 宽的竖条，所以标签在那里是一颗一行、
 * 长了截断；首页那张卡图有 300px 宽，那一列改成横排换行（见 minimal.css 的 `.card-face-tags`）。
 * 超过 `CARD_FACE_TAG_LIMIT` 颗的收成一颗「+N」，鼠标停在「+N」上看得见没排下的那几颗。
 */
export const CARD_FACE_TAG_LIMIT = 4;

export function CardTags({ tags, className }: { tags?: string[]; className?: string }) {
  const list = (tags ?? []).map(tag => tag.trim()).filter(Boolean);
  if (!list.length) return null;
  const shown = list.slice(0, CARD_FACE_TAG_LIMIT);
  const rest = list.slice(CARD_FACE_TAG_LIMIT);
  // 胶囊样式沿用作品库列表与明细那一份（styles.css 里 FB-019 的 `.tag-chips`），只是排布按卡面这侧另写。
  // 不写 aria-hidden：这几处是给人看完整卡面的，读屏也该读到标签（没排下的那几颗在「+N」的提示里）。
  return <span className={`tag-chips card-face-tags ${className ?? ''}`.trim()}>
    {shown.map(tag => <em key={tag} style={tagChipStyle(tag)}>#{tag}</em>)}
    {!!rest.length && <em className="card-face-tags-more" title={t('room.ui.card_face_tags_more', { count: rest.length, tags: rest.map(tag => `#${tag}`).join(' ') })}>+{rest.length}</em>}
  </span>;
}
