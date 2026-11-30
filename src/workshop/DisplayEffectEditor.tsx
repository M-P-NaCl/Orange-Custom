import { t, tp } from '../shared/text';
import { DISPLAY_MOTION_LABELS, DISPLAY_STYLE_LABELS } from '../shared/labels';
import { displayCarrierOf, displayCodePoints } from '../shared/displayEffects';
import type { WorkDisplay, WorkDisplayCarrier, WorkDisplayMotion } from '../shared/types';

/** 展示文本的码点上限（与 `shared/content.ts` 那条校验同一把尺；输入框的 maxLength 给到 48 个
 *  UTF-16 单元，因为一个 emoji 占两个单元，卡到 24 反而写不进 24 个字）。 */
const DISPLAY_TEXT_LIMIT = 24, DISPLAY_TEXT_INPUT_LIMIT = 48;

/**
 * FB-120（真人 2026-11-30，`DEV-136`；第二轮拆层 `DEV-137`）：作品「**持有期间的展示**」那一节控件。
 *
 * 只有两类作品显示它：储备效果（独立储备与卡片／角色名下的卡内储备）与卡片类型＝GIFT——
 * 判定在调用处（`Workshop.tsx` 两处），这份编辑器自己不看种类，所以两处控件一字不差是同一份。
 *
 * 真人 14:0x 把形态拆成**载体 × 动作**两层，所以这一节现在是两个下拉（效果数是乘出来的，
 * 以后加一个动作只多一条 keyframes 与一条减动效豁免，不必再往一个枚举里穷举）：
 * ① 下拉「展示形态」＝不显示（默认）／角标／光环／星点／**环绕**／**飘落**，候选与顺序就是
 *    `labels.ts` 的 `DISPLAY_STYLE_LABELS`。后两档是按真人那句「把图标本身作为粒子特效使用」做的：
 *    粒子就是作品图／那行短文本／作品名首字，不是旁边加几颗小点；环绕那一档中央不放小徽。
 * ② 下拉「附加动作」＝静止（默认）／上下漂浮／左右摇摆／呼吸缩放／明暗闪烁／高频颤动／擦除高光／自身旋转，
 *    顺序就是 `DISPLAY_MOTION_LABELS`；「静止」＝**不写 `motion` 字段**，所以旧作品一字不动也照旧。
 *    文本档照样能用自转等动作（真人 14:1x：不用替它考虑可读性），这里不做特化退化。
 * ③ 单选「内容来源」＝作品图像／自定义文本，**二选一不许混**：切到图像会把那行文本一起清掉；
 * ④ 文本框「展示文本」，最多 {DISPLAY_TEXT_LIMIT} 个字（按码点算，一个 emoji 算一个字）；
 *    选了文本档却留空 → 不报错，当场按作品图像显示（退让口径在 `shared/displayEffects.ts` 的 `resolveDisplayContent`）；
 * ⑤ 「恢复默认」＝清掉整条。所以这一族数据里没有「不显示」也没有「静止」这两个取值。
 *
 * 存量兼容：第一轮把「漂浮」当成一种形态（`style:'float'`）。回显与写入都走 `displayCarrierOf`，
 * 旧值一律读成「角标＋上下漂浮」，**不迁移、不回写**存量数据；作者在这儿动一次下拉，才自然落成两层形状。
 *
 * 只读作品（FB-040 原作者保护）三处一律禁编辑，与 `MusicEditor`／`TagEditor` 同一条口径。
 * 这一节**只写作品数据**：棋盘上那颗徽标与玩家面板里那枚小徽都是显示层现算的，不碰引擎、也不碰四个版本号。
 */
export function DisplayEffectEditor({ display, owner, imageOwner, readonly, change }: {
  display?: WorkDisplay;
  /** 单选按钮的 name 作用域（一件作品一个）：卡片属性页与卡内储备那一页会同时在 DOM 里，共用一个 name 会串台。 */
  owner: string;
  /**
   * 只有**卡内储备**那一页会传（真人 2026-11-30 16:2x：「作品内储备没有单独图片，在这个功能内让作品内储备
   * 套用主作品的图片」）。传进来就把「作品图像」那档改叫「主作品的图像」并写明来源，免得作者在这一页找一个
   * 根本不存在的上传入口；对局里那张图也是这么现算的（`shared/displayEffects.ts` 的 `withDisplayOwnerImage`），两边同源。
   */
  imageOwner?: { name: string; hasImage: boolean };
  readonly?: boolean;
  change: (next: WorkDisplay | undefined) => void;
}) {
  const points = display?.text ? displayCodePoints(display.text) : [];
  // 旧值 `float` 在这一处归一成「角标＋上下漂浮」，所以下拉永远不会出现一个已经不属于载体的选项。
  const layers = display ? displayCarrierOf(display) : undefined;
  return <section className="display-effect-editor">
    <div className="section-heading"><h3>{t('workshop.display.section')}</h3></div>
    <label>{t('workshop.display.style')}
      <select value={layers?.carrier ?? ''} disabled={readonly} onChange={event => {
        const next = event.target.value as WorkDisplayCarrier | '';
        if (!next) { change(undefined); return; }
        // 换载体不动内容与动作：作者已经挑好的来源、那行文本和附加动作都留着。
        change({ style: next, ...(layers?.motion ? { motion: layers.motion } : {}), source: display?.source ?? 'image', ...(display?.source === 'text' && display.text ? { text: display.text } : {}) });
      }}>
      <option value="">{t('workshop.display.style_off')}</option>
      {(Object.entries(DISPLAY_STYLE_LABELS) as [WorkDisplayCarrier, string][]).map(([id, label]) => <option key={id} value={id}>{label}</option>)}
    </select></label>
    {display && <label>{t('workshop.display.motion')}
      <select value={layers?.motion ?? ''} disabled={readonly} onChange={event => {
        const next = event.target.value as WorkDisplayMotion | '';
        // 「静止」就是不写这个字段（旧作品没有它也是静止），所以不把 'still' 这种值塞进数据里。
        change(next ? { ...display, motion: next } : { ...display, motion: undefined });
      }}>
      <option value="">{t('workshop.display.motion_off')}</option>
      {(Object.entries(DISPLAY_MOTION_LABELS) as [WorkDisplayMotion, string][]).map(([id, label]) => <option key={id} value={id}>{label}</option>)}
    </select></label>}
    {display && <div className="display-source-choice" role="radiogroup" aria-label={t('workshop.display.source')}>
      <span className="display-source-caption">{t('workshop.display.source')}</span>
      <label className="radio-label"><input type="radio" name={`display-source-${owner}`} checked={display.source === 'image'} disabled={readonly}
        onChange={() => change({ ...display, source: 'image', text: undefined })} />{imageOwner ? t('workshop.display.source_image_inline') : t('workshop.display.source_image')}</label>
      <label className="radio-label"><input type="radio" name={`display-source-${owner}`} checked={display.source === 'text'} disabled={readonly}
        onChange={() => change({ ...display, source: 'text' })} />{t('workshop.display.source_text')}</label>
    </div>}
    {/* 卡内储备那一页专门的一句（真人 16:2x）：这一层没有「导入图片」的入口，图像档套的是主作品那张图；
        主作品自己也没图时才退到「储备效果名第一个字」那条退让——把话说在前面，作者不会以为漏配了图。 */}
    {display?.source === 'image' && imageOwner && <small className="subtle">{imageOwner.hasImage
      ? t('workshop.display.inline_image_hint', { p0: imageOwner.name })
      : t('workshop.display.inline_image_missing', { p0: imageOwner.name })}</small>}
    {display?.source === 'text' && <>
      <label>{t('workshop.display.text')}<input value={display.text ?? ''} maxLength={DISPLAY_TEXT_INPUT_LIMIT} disabled={readonly}
        placeholder={t('workshop.display.text_placeholder')} onChange={event => change({ ...display, text: event.target.value || undefined })} /></label>
      <small className="subtle">{t('workshop.display.text_hint', { p0: tp(points.length), p1: tp(DISPLAY_TEXT_LIMIT) })}</small>
    </>}
    {display && display.source === 'text' && !display.text && <small className="subtle">{t('workshop.display.text_empty')}</small>}
    <small className="subtle">{t('workshop.display.motion_hint')}</small>
    <small className="subtle">{t('workshop.display.hint')}</small>
    <button type="button" className="text-button display-effect-reset" disabled={readonly || !display} onClick={() => change(undefined)}>{t('workshop.display.reset')}</button>
  </section>;
}
